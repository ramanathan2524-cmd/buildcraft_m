import 'package:dio/dio.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show FileOptions;
import '../../core/api_client.dart';
import '../../core/supabase_client.dart';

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

/// Someone who can be tagged.
class ChatPerson {
  const ChatPerson({required this.id, required this.name});
  final String id;
  final String name;
}

class ChatFile {
  const ChatFile({required this.id, required this.kind, required this.name, required this.size, this.durationMs});
  final String id, kind, name;
  final int size;
  final int? durationMs;
  factory ChatFile.fromJson(Map<String, dynamic> j) => ChatFile(
        id: j['id'] as String,
        kind: j['kind'] as String,
        name: (j['filename'] ?? 'File') as String,
        size: num.tryParse('${j['size_bytes']}')?.toInt() ?? 0,
        durationMs: (j['duration_ms'] as num?)?.toInt(),
      );
}

class Message {
  Message({
    required this.id,
    required this.senderId,
    required this.body,
    required this.createdAt,
    this.senderName = '',
    this.tagged = const [],
    this.mentionAll = false,
    this.files = const [],
  });
  final String id;
  final String? senderId;
  final String senderName;
  final String body;
  final String createdAt;
  final List<ChatPerson> tagged;
  final bool mentionAll;
  final List<ChatFile> files;
  factory Message.fromJson(Map<String, dynamic> j) => Message(
        id: j['id'] as String,
        senderId: j['sender_id'] as String?,
        senderName: (j['sender_name'] ?? '') as String,
        body: (j['body'] ?? '') as String,
        createdAt: (j['created_at'] ?? '') as String,
        mentionAll: j['mention_all'] == true,
        tagged: [
          for (final m in (j['mentions'] as List? ?? const [])) ChatPerson(id: m['id'] as String, name: m['name'] as String)
        ],
        files: [
          for (final f in (j['attachments'] as List? ?? const [])) ChatFile.fromJson((f as Map).cast<String, dynamic>())
        ],
      );
}

/// File types chat accepts. The API makes the final decision.
const chatFileTypes = {
  'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp', 'gif': 'image/gif', 'heic': 'image/heic',
  'mp4': 'video/mp4', 'mov': 'video/quicktime', 'webm': 'video/webm',
  'm4a': 'audio/mp4', 'aac': 'audio/aac', 'mp3': 'audio/mpeg', 'ogg': 'audio/ogg', 'wav': 'audio/wav',
  'pdf': 'application/pdf', 'doc': 'application/msword',
  'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'xls': 'application/vnd.ms-excel',
  'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'ppt': 'application/vnd.ms-powerpoint',
  'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'txt': 'text/plain', 'csv': 'text/csv', 'dwg': 'image/vnd.dwg', 'dxf': 'image/vnd.dxf',
};

String checkedChatType(String filename, int length) {
  final type = filename.contains('.') ? chatFileTypes[filename.split('.').last.toLowerCase()] : null;
  if (type == null) throw FormatException('$filename: this file type cannot be sent.');
  final limit = switch (type) {
    'image/vnd.dwg' || 'image/vnd.dxf' => 25,
    _ when type.startsWith('image/') => 15,
    _ when type.startsWith('video/') => 50,
    _ when type.startsWith('audio/') => 20,
    _ => 25,
  };
  if (length <= 0) throw FormatException('$filename is empty.');
  if (length > limit * 1024 * 1024) throw FormatException('$filename is larger than $limit MB.');
  return type;
}

/// Prefer the reason the API gave over a generic message.
String? apiReason(Object error) {
  if (error is FormatException) return error.message;
  final data = error is DioException ? error.response?.data : null;
  final reason = data is Map ? data['detail'] : null;
  return reason is String && reason.isNotEmpty ? reason : null;
}

class ChatRepository {
  ChatRepository(this._api);
  final ApiClient _api;

  Future<List<Map<String, dynamic>>> _list(String path, [Map<String, dynamic>? query]) async =>
      ((await _api.get<Map<String, dynamic>>(path, query: query)).data!['data'] as List).cast<Map<String, dynamic>>();

  Future<List<Channel>> listChannels() async => (await _list('/chat/channels')).map(Channel.fromJson).toList();

  Future<String> createChannel(String name, List<String> memberIds) async {
    final res = await _api.post<Map<String, dynamic>>('/chat/channels', body: {'name': name, 'memberIds': memberIds});
    return res.data!['data']['id'] as String;
  }

  Future<List<ChatPerson>> people() async => [
        for (final p in await _list('/chat/people')) ChatPerson(id: p['id'] as String, name: p['name'] as String)
      ];

  Future<Set<String>> memberIds(String channelId) async {
    final res = await _api.get<Map<String, dynamic>>('/chat/channels/$channelId');
    return {for (final m in res.data!['data']['members'] as List) m['user_id'] as String};
  }

  /// Newest first. [before] is the oldest message already shown.
  Future<List<Message>> messages(String channelId, {String? before}) async =>
      (await _list('/chat/channels/$channelId/messages', before == null ? null : {'before': before}))
          .map(Message.fromJson)
          .toList();

  /// Returns the ids of tagged people who could not be added to the channel.
  Future<List<String>> post(String channelId, String body,
      {List<String> mentions = const [], bool mentionAll = false, List<String> fileIds = const []}) async {
    final res = await _api.post<Map<String, dynamic>>('/chat/channels/$channelId/messages', body: {
      'body': body,
      'mentions': mentions,
      'mentionAll': mentionAll,
      'addMentioned': true,
      'attachmentIds': fileIds,
    });
    return (res.data!['data']['notTagged'] as List? ?? const []).cast<String>();
  }

  Future<void> markRead(String channelId) async {
    await _api.post<Map<String, dynamic>>('/chat/channels/$channelId/read', body: const {});
  }

  Future<ChatFile> upload(String channelId, XFile file, {String? contentType, int? durationMs, String? filename}) async {
    final name = filename ?? file.name;
    final length = await file.length();
    final type = contentType ?? checkedChatType(name, length);
    final bytes = await file.readAsBytes();
    final res = await _api.post<Map<String, dynamic>>('/chat/channels/$channelId/attachments', body: {
      'filename': name.length > 255 ? name.substring(name.length - 255) : name,
      'contentType': type,
      'byteSize': bytes.length,
      if (durationMs != null) 'durationMs': durationMs,
    });
    final data = res.data!['data'] as Map<String, dynamic>;
    final id = data['id'] as String;
    try {
      final upload = data['upload'] as Map<String, dynamic>;
      final token = Uri.parse(upload['url'] as String).queryParameters['token'];
      if (token == null || token.isEmpty) throw StateError('Upload authorization unavailable');
      // Use the configured Supabase origin exclusively. Never forward the API client's headers.
      await supabase.storage.from(upload['bucket'] as String).uploadBinaryToSignedUrl(
          upload['path'] as String, token, bytes, FileOptions(contentType: data['contentType'] as String));
      await _api.post<Map<String, dynamic>>('/chat/attachments/$id/finalize', body: const {});
    } catch (_) {
      await discard(id).catchError((_) {});
      rethrow;
    }
    return ChatFile(id: id, kind: data['kind'] as String, name: name, size: bytes.length, durationMs: durationMs);
  }

  Future<void> discard(String id) async {
    await _api.delete<Map<String, dynamic>>('/chat/attachments/$id');
  }

  /// A short-lived link. Ask again each time the file is opened.
  Future<String> fileUrl(String id) async =>
      (await _api.get<Map<String, dynamic>>('/chat/attachments/$id/url')).data!['data']['url'] as String;
}

final chatRepositoryProvider = Provider((ref) => ChatRepository(ref.watch(apiClientProvider)));

final channelsProvider = FutureProvider.autoDispose<List<Channel>>((ref) => ref.read(chatRepositoryProvider).listChannels());
final chatPeopleProvider = FutureProvider.autoDispose<List<ChatPerson>>((ref) => ref.read(chatRepositoryProvider).people());
