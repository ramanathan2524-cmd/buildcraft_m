import 'package:file_selector/file_selector.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show FileOptions;
import '../../core/api_client.dart';
import '../../core/supabase_client.dart';

const _mime = {
  'jpg': 'image/jpeg',
  'jpeg': 'image/jpeg',
  'png': 'image/png',
  'webp': 'image/webp',
  'heic': 'image/heic',
  'pdf': 'application/pdf'
};

String checkedFileType(String filename, int length) {
  final type = _mime[filename.split('.').last.toLowerCase()];
  if (type == null || !filename.contains('.')) {
    throw const FormatException('Choose a JPEG, PNG, WebP, HEIC or PDF.');
  }
  final limit = type == 'application/pdf' ? 25 : 15;
  if (length <= 0 || length > limit * 1024 * 1024) {
    throw FormatException('Choose a nonempty file up to $limit MB.');
  }
  if (filename.length > 255) {
    throw const FormatException(
        'Shorten the file name to 255 characters or fewer.');
  }
  return type;
}

final projectUploadProvider =
    Provider((ref) => ProjectUpload(ref.watch(apiClientProvider)));

class ProjectUpload {
  ProjectUpload(this.api);
  final ApiClient api;
  Future<String> upload(String project, XFile file) async {
    final length = await file.length();
    final mime = checkedFileType(file.name, length);
    final bytes = await file.readAsBytes();
    if (bytes.length != length) {
      throw const FormatException('This file changed. Select it again.');
    }
    final reservation =
        await api.post<Map<String, dynamic>>('/media/reserve', body: {
      'projectId': project,
      'kind': mime == 'application/pdf' ? 'document' : 'image',
      'contentType': mime,
      'byteSize': length,
      'filename': file.name
    });
    final payload = reservation.data!['data'];
    final upload = payload['upload'];
    final token = Uri.parse(upload['url'] as String).queryParameters['token'];
    if (token == null || token.isEmpty) {
      throw StateError('Upload authorization unavailable');
    }
    // Use the configured Supabase origin exclusively. Never forward the API client's headers.
    await supabase.storage
        .from(upload['bucket'] as String)
        .uploadBinaryToSignedUrl(upload['path'] as String, token, bytes,
            FileOptions(contentType: mime));
    final id = payload['asset']['id'] as String;
    final result = await api
        .post<Map<String, dynamic>>('/media/$id/finalize', body: const {});
    return result.data!['data']['status'] as String;
  }
}
