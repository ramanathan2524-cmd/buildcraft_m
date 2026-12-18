import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class Channel {
  Channel({required this.id, required this.type, required this.name, required this.unread});
  final String id;
  final String type;
  final String? name;
  final int unread;
  factory Channel.fromJson(Map<String, dynamic> j) => Channel(
        id: j['id'] as String,
        type: (j['type'] ?? 'group') as String,
        name: j['name'] as String?,
        unread: (j['unread'] as num?)?.toInt() ?? 0,
      );
  String get displayName => (name != null && name!.isNotEmpty) ? name! : type;
}

class Message {
  Message({required this.id, required this.senderId, required this.body, required this.createdAt});
  final String id;
  final String? senderId;
  final String body;
  final String createdAt;
  factory Message.fromJson(Map<String, dynamic> j) => Message(
        id: j['id'] as String,
        senderId: j['sender_id'] as String?,
        body: (j['body'] ?? '') as String,
        createdAt: (j['created_at'] ?? '') as String,
      );
}

class ChatRepository {
  ChatRepository(this._ref);
  final Ref _ref;

  Future<List<Channel>> listChannels() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/chat');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Channel.fromJson).toList();
  }

  Future<List<Message>> messages(String channelId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/chat/$channelId/messages');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Message.fromJson).toList();
  }

  Future<void> post(String channelId, String body) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/chat/$channelId/messages', body: {'body': body});
  }

  Future<void> markRead(String channelId) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/chat/$channelId/read', body: const {});
  }
}

final chatRepositoryProvider = Provider((ref) => ChatRepository(ref));

final channelsProvider = FutureProvider<List<Channel>>((ref) async {
  return ref.read(chatRepositoryProvider).listChannels();
});

final messagesProvider =
    FutureProvider.family<List<Message>, String>((ref, channelId) async {
  return ref.read(chatRepositoryProvider).messages(channelId);
});
