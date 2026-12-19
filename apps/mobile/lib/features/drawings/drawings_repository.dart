import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class Drawing {
  Drawing(
      {required this.id,
      required this.number,
      required this.projectId,
      required this.title,
      required this.discipline,
      required this.status,
      this.currentRevisionId});
  final String id;
  final String projectId;
  final String number;
  final String title;
  final String discipline;
  final String status;
  final String? currentRevisionId;
  factory Drawing.fromJson(Map<String, dynamic> j) => Drawing(
        id: j['id'] as String,
        projectId: j['project_id'] as String,
        number: j['number'] as String,
        title: j['title'] as String,
        discipline: (j['discipline'] ?? 'other') as String,
        status: j['status'] as String,
        currentRevisionId: j['current_revision_id'] as String?,
      );
}

class DrawingRevision {
  DrawingRevision(
      {required this.id,
      required this.revision,
      required this.status,
      required this.mediaAssetId,
      required this.notes});
  final String id;
  final String revision;
  final String status; // draft | submitted | approved | superseded
  final String? mediaAssetId;
  final String? notes;
  factory DrawingRevision.fromJson(Map<String, dynamic> j) => DrawingRevision(
        id: j['id'] as String,
        revision: j['revision'] as String,
        status: j['status'] as String,
        mediaAssetId: j['media_asset_id'] as String?,
        notes: j['notes'] as String?,
      );
}

class DrawingDetail {
  DrawingDetail({required this.drawing, required this.revisions});
  final Drawing drawing;
  final List<DrawingRevision> revisions;
}

/// A short-lived signed download for a verified media asset, with its content
/// type so the viewer can decide how to render it.
class SignedFile {
  SignedFile({required this.url, required this.contentType, required this.filename});
  final String url;
  final String contentType;
  final String? filename;
  bool get isImage => contentType.startsWith('image/');
  factory SignedFile.fromJson(Map<String, dynamic> j) => SignedFile(
        url: j['url'] as String,
        contentType: (j['contentType'] ?? 'application/octet-stream') as String,
        filename: j['filename'] as String?,
      );
}

class DrawingsRepository {
  DrawingsRepository(this._ref);
  final Ref _ref;

  Future<Map<String, String>> files(String projectId) async {
    final response =
        await _ref.read(apiClientProvider).get<Map<String, dynamic>>('/media', query: {'projectId': projectId});
    final rows = (response.data!['data'] as List).cast<Map<String, dynamic>>();
    return {
      for (final row in rows)
        if (row['kind'] != 'video') row['id'] as String: row['filename'] as String? ?? 'Project document'
    };
  }

  Future<void> revise(String id, String revision, String notes, String? fileId) async {
    await _ref.read(apiClientProvider).post<Map<String, dynamic>>('/drawings/$id/revisions', body: {
      'revision': revision,
      if (notes.isNotEmpty) 'notes': notes,
      if (fileId != null) 'mediaAssetId': fileId,
    });
  }

  Future<void> approve(String id, String revisionId) async {
    await _ref
        .read(apiClientProvider)
        .post<Map<String, dynamic>>('/drawings/$id/revisions/$revisionId/approve', body: const {});
  }

  Future<List<Drawing>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/drawings', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Drawing.fromJson).toList();
  }

  Future<DrawingDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/drawings/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return DrawingDetail(
      drawing: Drawing.fromJson(data['drawing'] as Map<String, dynamic>),
      revisions: (data['revisions'] as List).cast<Map<String, dynamic>>().map(DrawingRevision.fromJson).toList(),
    );
  }

  /// Fetch a fresh signed URL for a revision's file (expires in ~2 min).
  Future<SignedFile> fileFor(String mediaAssetId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/media/$mediaAssetId/download');
    return SignedFile.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<void> create(
      {required String projectId, required String number, required String title, String? discipline}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/drawings', body: {
      'projectId': projectId,
      'number': number,
      'title': title,
      if (discipline != null) 'discipline': discipline,
    });
  }
}

final drawingsRepositoryProvider = Provider((ref) => DrawingsRepository(ref));

final drawingsProvider = FutureProvider<List<Drawing>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Drawing>[];
  return ref.read(drawingsRepositoryProvider).list(projectId);
});

final drawingDetailProvider = FutureProvider.family<DrawingDetail, String>(
  (ref, id) => ref.read(drawingsRepositoryProvider).get(id),
);

final drawingFileProvider = FutureProvider.family<SignedFile, String>(
  (ref, mediaAssetId) => ref.read(drawingsRepositoryProvider).fileFor(mediaAssetId),
);

final drawingLibraryProvider = FutureProvider.autoDispose.family<Map<String, String>, String>(
    (ref, projectId) => ref.watch(drawingsRepositoryProvider).files(projectId));
