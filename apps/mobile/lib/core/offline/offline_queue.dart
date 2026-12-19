import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../api_client.dart';
import '../supabase_client.dart';
import '../env.dart';
import '../../features/org/active_org.dart';
import 'queued_op.dart';

/// Thrown by a [QueueSender] when a replay got no HTTP response at all (the
/// device is offline / the request never reached the server). The controller
/// treats it as "still offline — stop and keep the op for later", distinct from
/// a server response that rejects the op permanently.
class TransportException implements Exception {
  TransportException(this.message);
  final String message;
  @override
  String toString() => 'TransportException: $message';
}

/// A UUID v4, so each queued op has a stable idempotency key. Uses a secure RNG;
/// avoids adding a `uuid` dependency for one call site.
String newClientOpId() {
  final r = Random.secure();
  final b = List<int>.generate(16, (_) => r.nextInt(256));
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant 10
  String h(int i) => b[i].toRadixString(16).padLeft(2, '0');
  final s = List.generate(16, h).join();
  return '${s.substring(0, 8)}-${s.substring(8, 12)}-${s.substring(12, 16)}-${s.substring(16, 20)}-${s.substring(20)}';
}

// --------------------------------------------------------------------------
// Persistence
// --------------------------------------------------------------------------

abstract class OfflineQueueStore {
  Future<List<QueuedOp>> load();
  Future<void> save(List<QueuedOp> ops);
}

/// Persists the queue as a JSON blob in the platform secure store. Reuses the
/// dependency the app already ships (flutter_secure_storage) rather than adding
/// sqflite/shared_preferences; the queue is small (pending field writes) and
/// drains on reconnect, so a single key is sufficient.
class SecureOfflineQueueStore implements OfflineQueueStore {
  SecureOfflineQueueStore(String scope)
      : _s = const FlutterSecureStorage(), _key = 'buildcraft.offline_queue.v2.$scope';
  final String _key;
  final FlutterSecureStorage _s;

  @override
  Future<List<QueuedOp>> load() async {
    final raw = await _s.read(key: _key);
    if (raw == null || raw.isEmpty) return [];
    final list = (jsonDecode(raw) as List).cast<Map<String, dynamic>>();
    return list.map(QueuedOp.fromJson).toList();
  }

  @override
  Future<void> save(List<QueuedOp> ops) =>
      _s.write(key: _key, value: jsonEncode(ops.map((o) => o.toJson()).toList()));
}

/// Test double — keeps the queue in memory.
class InMemoryOfflineQueueStore implements OfflineQueueStore {
  List<QueuedOp> _ops = [];
  @override
  Future<List<QueuedOp>> load() async => List.of(_ops);
  @override
  Future<void> save(List<QueuedOp> ops) async => _ops = List.of(ops);
}

// --------------------------------------------------------------------------
// Network
// --------------------------------------------------------------------------

class OpResponse {
  OpResponse(this.statusCode, this.body);
  final int statusCode;
  final Map<String, dynamic>? body;
  String? get resourceId => (body?['data'] as Map?)?['id'] as String?;
}

class ReconcileEntry {
  ReconcileEntry({required this.clientOpId, required this.known, this.status, this.resourceType, this.resourceId});
  final String clientOpId;
  final bool known;
  final String? status; // applied | rejected | conflict | pending
  final String? resourceType;
  final String? resourceId;
  factory ReconcileEntry.fromJson(Map<String, dynamic> j) => ReconcileEntry(
        clientOpId: j['clientOpId'] as String,
        known: j['known'] as bool,
        status: j['status'] as String?,
        resourceType: j['resourceType'] as String?,
        resourceId: j['resourceId'] as String?,
      );
}

abstract class QueueSender {
  /// Replay one op. Returns the HTTP response (2xx or 4xx/5xx). Throws
  /// [TransportException] when there was no response at all (offline).
  Future<OpResponse> send(QueuedOp op);

  /// Ask the server which of these client op-ids already landed.
  Future<List<ReconcileEntry>> reconcile(List<String> clientOpIds);
}

/// The production sender, backed by the shared [ApiClient].
class ApiQueueSender implements QueueSender {
  ApiQueueSender(this._api);
  final ApiClient _api;

  @override
  Future<OpResponse> send(QueuedOp op) async {
    final headers = {...?op.headers, 'idempotency-key': op.clientOpId};
    try {
      final Response<Map<String, dynamic>> res;
      switch (op.method) {
        case 'POST':
          res = await _api.post<Map<String, dynamic>>(op.path, body: op.body, headers: headers);
        case 'PATCH':
          res = await _api.patch<Map<String, dynamic>>(op.path, body: op.body, headers: headers);
        case 'DELETE':
          res = await _api.delete<Map<String, dynamic>>(op.path, headers: headers);
        default:
          throw TransportException('unsupported method ${op.method}');
      }
      return OpResponse(res.statusCode ?? 0, res.data);
    } on DioException catch (e) {
      // A server response (even an error) is a real outcome; no response means
      // the request never completed — treat that as still-offline.
      if (e.response != null) {
        return OpResponse(e.response!.statusCode ?? 0, _asMap(e.response!.data));
      }
      throw TransportException(e.message ?? 'no response');
    }
  }

  @override
  Future<List<ReconcileEntry>> reconcile(List<String> clientOpIds) async {
    final res = await _api.post<Map<String, dynamic>>('/sync/reconcile', body: {'clientOpIds': clientOpIds});
    final results = ((res.data?['data'] as Map?)?['results'] as List? ?? const [])
        .cast<Map<String, dynamic>>();
    return results.map(ReconcileEntry.fromJson).toList();
  }

  Map<String, dynamic>? _asMap(dynamic data) => data is Map<String, dynamic> ? data : null;
}

// --------------------------------------------------------------------------
// Controller
// --------------------------------------------------------------------------

class OfflineQueueState {
  const OfflineQueueState({this.ops = const [], this.flushing = false, this.hydrated = false});
  final List<QueuedOp> ops;
  final bool flushing;
  final bool hydrated;

  List<QueuedOp> get pending => ops.where((o) => o.state == OpState.pending).toList();
  List<QueuedOp> get rejected => ops.where((o) => o.state == OpState.rejected).toList();
  int get pendingCount => pending.length;

  OfflineQueueState copyWith({List<QueuedOp>? ops, bool? flushing, bool? hydrated}) =>
      OfflineQueueState(ops: ops ?? this.ops, flushing: flushing ?? this.flushing, hydrated: hydrated ?? this.hydrated);
}

/// A persistent, idempotent outbox for field mutations. The user's action is
/// accepted immediately and enqueued; [flush] replays pending ops in order with
/// their idempotency key, then calls [QueueSender.reconcile] to confirm any op
/// whose response was lost actually landed. 4xx (other than 408/429) is a
/// permanent rejection the user must see; 5xx / timeouts / offline stop the
/// flush and keep the ops for the next attempt.
class OfflineQueue extends StateNotifier<OfflineQueueState> {
  OfflineQueue(this._store, this._sender) : super(const OfflineQueueState());

  final OfflineQueueStore _store;
  final QueueSender _sender;

  Future<void> hydrate() async {
    final ops = await _store.load();
    if (!mounted) return;
    state = state.copyWith(ops: ops, hydrated: true);
    if (ops.any((o) => o.state == OpState.pending)) {
      await flush();
    }
  }

  /// Accept a mutation. Returns the client op-id assigned to it. Triggers a
  /// flush but does not wait on it — the caller gets an immediate, optimistic ack.
  Future<String> enqueue({
    required String method,
    required String path,
    required String resourceType,
    Map<String, dynamic>? body,
    Map<String, String>? headers,
    String? label,
  }) async {
    final op = QueuedOp(
      clientOpId: newClientOpId(),
      method: method,
      path: path,
      resourceType: resourceType,
      createdAt: DateTime.now().toUtc(),
      body: body,
      headers: headers,
      label: label,
    );
    final next = [...state.ops, op];
    state = state.copyWith(ops: next);
    await _store.save(next);
    unawaited(flush());
    return op.clientOpId;
  }

  /// Replay pending ops, then reconcile. Safe to call repeatedly; re-entrant
  /// calls are ignored while a flush is in flight.
  Future<void> flush() async {
    if (!mounted || state.flushing) return;
    if (state.pending.isEmpty) return;
    state = state.copyWith(flushing: true);
    try {
      // Snapshot pending in submission order.
      final pending = [...state.pending]..sort((a, b) => a.createdAt.compareTo(b.createdAt));
      for (final op in pending) {
        try {
          final res = await _sender.send(op);
          if (!mounted) return;
          if (res.statusCode >= 200 && res.statusCode < 300) {
            _resolve(op.clientOpId, OpState.applied, resourceId: res.resourceId);
          } else if (_isTransient(res.statusCode)) {
            _bump(op.clientOpId, 'server ${res.statusCode}');
            break; // stop; retry later
          } else {
            // Permanent rejection (validation / permission / conflict).
            final msg = (res.body?['message'] ?? 'rejected (${res.statusCode})').toString();
            _resolve(op.clientOpId, OpState.rejected, error: msg);
          }
        } on TransportException catch (e) {
          if (!mounted) return;
          _bump(op.clientOpId, e.message);
          break; // still offline — stop
        }
      }
      await _reconcilePending();
      if (!mounted) return;
      await _store.save(state.ops);
    } finally {
      if (mounted) state = state.copyWith(flushing: false);
    }
  }

  /// Confirm, via the server, any op still pending after the send loop — covering
  /// the case where a replay actually succeeded but its response was lost.
  Future<void> _reconcilePending() async {
    final ids = state.pending.map((o) => o.clientOpId).toList();
    if (ids.isEmpty) return;
    try {
      final entries = await _sender.reconcile(ids);
      if (!mounted) return;
      for (final e in entries) {
        if (!e.known) continue; // server never saw it — keep for replay
        if (e.status == 'applied') {
          _resolve(e.clientOpId, OpState.applied, resourceId: e.resourceId);
        } else if (e.status == 'rejected' || e.status == 'conflict') {
          _resolve(e.clientOpId, OpState.rejected, error: 'server reported ${e.status}');
        }
      }
    } on TransportException {
      // Offline again — leave pending ops as they are.
    } catch (_) {
      // Reconcile is best-effort; a failure here must not lose the queue.
    }
  }

  /// Drop a permanently-rejected op the user has acknowledged.
  Future<void> discard(String clientOpId) async {
    final next = state.ops.where((o) => o.clientOpId != clientOpId).toList();
    state = state.copyWith(ops: next);
    await _store.save(next);
  }

  /// Remove applied ops that we are keeping around purely for UI feedback.
  Future<void> clearApplied() async {
    final next = state.ops.where((o) => o.state != OpState.applied).toList();
    state = state.copyWith(ops: next);
    await _store.save(next);
  }

  bool _isTransient(int code) => code == 408 || code == 429 || code >= 500;

  void _resolve(String id, OpState newState, {String? resourceId, String? error}) {
    state = state.copyWith(
      ops: [
        for (final o in state.ops)
          if (o.clientOpId == id)
            o.copyWith(state: newState, resourceId: resourceId, lastError: error, attempts: o.attempts + 1)
          else
            o,
      ],
    );
  }

  void _bump(String id, String error) {
    state = state.copyWith(
      ops: [
        for (final o in state.ops)
          if (o.clientOpId == id) o.copyWith(attempts: o.attempts + 1, lastError: error) else o,
      ],
    );
  }
}

// --------------------------------------------------------------------------
// Providers
// --------------------------------------------------------------------------

final offlineQueueStoreProvider = Provider<OfflineQueueStore>((ref) {
  final org = ref.watch(activeOrgIdProvider);
  final user = Env.configured ? supabase.auth.currentUser?.id : null;
  if (user == null || org == null) return InMemoryOfflineQueueStore();
  return SecureOfflineQueueStore('$user.$org');
});

final queueSenderProvider = Provider<QueueSender>((ref) => ApiQueueSender(ref.read(apiClientProvider)));

final offlineQueueProvider = StateNotifierProvider<OfflineQueue, OfflineQueueState>((ref) {
  final q = OfflineQueue(ref.watch(offlineQueueStoreProvider), ref.read(queueSenderProvider));
  // Fire-and-forget hydration; the UI reacts to state as ops load and drain.
  unawaited(q.hydrate());
  return q;
});
