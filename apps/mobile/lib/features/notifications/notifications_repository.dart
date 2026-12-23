import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../org/active_org.dart';
import '../permits/permits_repository.dart' show permitAlertText;

class AppNotification {
  AppNotification({required this.id, required this.type, required this.payload, required this.readAt, required this.createdAt});
  final String id;
  final String type;
  final Map<String, dynamic> payload;
  final String? readAt;
  final String createdAt;

  bool get isRead => readAt != null;

  /// A best-effort human title drawn from the payload, falling back to the type.
  String get title {
    if (type == 'chat.mention') {
      final preview = payload['preview'];
      return '${payload['senderName'] ?? 'Someone'} tagged you in ${payload['channelName'] ?? 'chat'}'
          '${preview is String && preview.isNotEmpty ? ': $preview' : ''}';
    }
    if (type.startsWith('permit.')) {
      final when = permitAlertText(type.substring(7), (payload['days'] as num? ?? 0).toInt());
      return '${payload['title'] ?? 'Permit'}: $when (${payload['projectName'] ?? 'project'})';
    }
    for (final k in ['title', 'subject', 'message', 'summary']) {
      final v = payload[k];
      if (v is String && v.isNotEmpty) return v;
    }
    return type.replaceAll('_', ' ').replaceAll('.', ' · ');
  }

  factory AppNotification.fromJson(Map<String, dynamic> j) => AppNotification(
        id: j['id'] as String,
        type: (j['type'] ?? '') as String,
        payload: ((j['payload'] ?? const {}) as Map).cast<String, dynamic>(),
        readAt: j['read_at'] as String?,
        createdAt: (j['created_at'] ?? '') as String,
      );
}

class NotificationsRepository {
  NotificationsRepository(this._ref);
  final Ref _ref;

  Future<List<AppNotification>> list() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/notifications');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(AppNotification.fromJson).toList();
  }

  Future<void> markRead(String id) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/notifications/$id/read', body: const {});
  }

  Future<void> markAllRead() async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/notifications/read-all', body: const {});
  }
}

final notificationsRepositoryProvider = Provider((ref) => NotificationsRepository(ref));

final notificationsProvider =
    FutureProvider<List<AppNotification>>((ref) async {
  if (ref.watch(activeOrgIdProvider) == null) return [];
  return ref.read(notificationsRepositoryProvider).list();
});
