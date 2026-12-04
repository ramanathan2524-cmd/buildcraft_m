import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/core/offline/offline_queue.dart';
import 'package:buildcraft_mobile/core/offline/queued_op.dart';

/// A programmable sender: tests set [onSend] / [onReconcile] and can simulate
/// being offline on either call, without any Dio or network plugin.
class FakeSender implements QueueSender {
  OpResponse Function(QueuedOp op)? onSend;
  List<ReconcileEntry> Function(List<String> ids)? onReconcile;
  bool sendTransportError = false;
  bool reconcileTransportError = false;
  final List<String> sent = [];
  final List<List<String>> reconciled = [];

  @override
  Future<OpResponse> send(QueuedOp op) async {
    sent.add(op.clientOpId);
    if (sendTransportError) throw TransportException('offline');
    return onSend!(op);
  }

  @override
  Future<List<ReconcileEntry>> reconcile(List<String> ids) async {
    reconciled.add(List.of(ids));
    if (reconcileTransportError) throw TransportException('offline');
    return onReconcile?.call(ids) ?? const [];
  }
}

OpResponse ok(String id) => OpResponse(201, {'data': {'id': id}});

void main() {
  group('OfflineQueue', () {
    test('a committed op drains as applied with its server id, and persists', () async {
      final store = InMemoryOfflineQueueStore();
      final sender = FakeSender()..onSend = (op) => ok('srv-${op.label}');
      final q = OfflineQueue(store, sender);

      await q.enqueue(method: 'POST', path: '/issues', resourceType: 'issue', label: 'Crack', body: {'title': 'Crack'});
      await pumpEventQueue(); // let the fire-and-forget flush run

      expect(q.state.pending, isEmpty);
      expect(q.state.ops.single.state, OpState.applied);
      expect(q.state.ops.single.resourceId, 'srv-Crack');
      expect((await store.load()).single.resourceId, 'srv-Crack'); // durable
      expect(sender.reconciled, isEmpty); // nothing left pending → no reconcile
    });

    test('offline enqueue stays pending and survives a restart, then drains on reconnect', () async {
      final store = InMemoryOfflineQueueStore();
      final sender = FakeSender()..sendTransportError = true;
      final q = OfflineQueue(store, sender);

      await q.enqueue(method: 'POST', path: '/safety/incidents', resourceType: 'safety', label: 'Gas leak');
      await pumpEventQueue();
      expect(q.state.pendingCount, 1);

      // "Restart": a fresh queue hydrated from the same store still has the op.
      final q2 = OfflineQueue(store, sender);
      await q2.hydrate();
      await pumpEventQueue();
      expect(q2.state.pendingCount, 1);

      // Reconnect and flush.
      sender
        ..sendTransportError = false
        ..onSend = (op) => ok('srv1');
      await q2.flush();
      expect(q2.state.pendingCount, 0);
      expect(q2.state.ops.single.resourceId, 'srv1');
    });

    test('a 4xx rejection is surfaced for attention and does not block later ops', () async {
      final store = InMemoryOfflineQueueStore();
      final sender = FakeSender()..sendTransportError = true;
      final q = OfflineQueue(store, sender);

      await q.enqueue(method: 'POST', path: '/issues', resourceType: 'issue', label: 'bad', body: {'title': ''});
      await pumpEventQueue();
      await q.enqueue(method: 'POST', path: '/issues', resourceType: 'issue', label: 'good', body: {'title': 'Real'});
      await pumpEventQueue();
      expect(q.state.pendingCount, 2);

      sender
        ..sendTransportError = false
        ..onSend = (op) => op.label == 'bad'
            ? OpResponse(422, {'message': 'title is too short'})
            : ok('good-1');
      await q.flush();

      expect(q.state.pendingCount, 0);
      expect(q.state.rejected.single.label, 'bad');
      expect(q.state.rejected.single.lastError, 'title is too short');
      final good = q.state.ops.firstWhere((o) => o.label == 'good');
      expect(good.state, OpState.applied); // the rejection did not block it
    });

    test('reconcile recovers an op whose response was lost (idempotent confirm)', () async {
      final store = InMemoryOfflineQueueStore();
      // The send never returns a response (lost ack), but the server did record it.
      final sender = FakeSender()
        ..sendTransportError = true
        ..onReconcile = (ids) => [
              for (final id in ids) ReconcileEntry(clientOpId: id, known: true, status: 'applied', resourceId: 'recon-$id'),
            ];
      final q = OfflineQueue(store, sender);

      await q.enqueue(method: 'POST', path: '/issues', resourceType: 'issue', label: 'Lost ack');
      await pumpEventQueue();

      // send failed (transport), but reconcile confirmed it landed → applied.
      expect(q.state.pendingCount, 0);
      final op = q.state.ops.single;
      expect(op.state, OpState.applied);
      expect(op.resourceId, startsWith('recon-'));
      expect(sender.reconciled, isNotEmpty);
    });

    test('an unknown op from reconcile stays pending for the next replay', () async {
      final store = InMemoryOfflineQueueStore();
      final sender = FakeSender()
        ..sendTransportError = true
        ..onReconcile = (ids) => [for (final id in ids) ReconcileEntry(clientOpId: id, known: false)];
      final q = OfflineQueue(store, sender);

      await q.enqueue(method: 'POST', path: '/issues', resourceType: 'issue', label: 'Never sent');
      await pumpEventQueue();

      expect(q.state.pendingCount, 1); // server never saw it → keep it
      expect(q.state.ops.single.state, OpState.pending);
    });

    test('discard removes a rejected op from the outbox and store', () async {
      final store = InMemoryOfflineQueueStore();
      final sender = FakeSender()
        ..onSend = (op) => OpResponse(403, {'message': 'forbidden'});
      final q = OfflineQueue(store, sender);

      await q.enqueue(method: 'POST', path: '/issues', resourceType: 'issue', label: 'nope');
      await pumpEventQueue();
      expect(q.state.rejected, hasLength(1));

      await q.discard(q.state.rejected.single.clientOpId);
      expect(q.state.ops, isEmpty);
      expect(await store.load(), isEmpty);
    });

    test('newClientOpId produces distinct v4 uuids', () {
      final a = newClientOpId();
      final b = newClientOpId();
      expect(a, isNot(b));
      expect(a, matches(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')));
    });
  });
}
