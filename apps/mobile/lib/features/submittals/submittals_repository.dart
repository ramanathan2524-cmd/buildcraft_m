import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class Submittal {
  Submittal({required this.id, required this.number, required this.title, required this.status, required this.submittalType});
  final String id;
  final String number;
  final String title;
  final String status;
  final String submittalType;
  factory Submittal.fromJson(Map<String, dynamic> j) => Submittal(
        id: j['id'] as String,
        number: j['number'] as String,
        title: j['title'] as String,
        status: j['status'] as String,
        submittalType: (j['submittal_type'] ?? 'other') as String,
      );
}

class SubmittalRevision {
  SubmittalRevision({required this.id, required this.revision, required this.status, required this.disposition, required this.version});
  final String id;
  final String revision;
  final String status;
  final String? disposition;
  final int version;
  factory SubmittalRevision.fromJson(Map<String, dynamic> j) => SubmittalRevision(
        id: j['id'] as String,
        revision: j['revision'] as String,
        status: j['status'] as String,
        disposition: j['disposition'] as String?,
        version: (j['version'] as num).toInt(),
      );
}

class SubmittalDetail {
  SubmittalDetail({required this.submittal, required this.revisions});
  final Submittal submittal;
  final List<SubmittalRevision> revisions;
}

class SubmittalsRepository {
  SubmittalsRepository(this._ref);
  final Ref _ref;

  Future<List<Submittal>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/submittals', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Submittal.fromJson).toList();
  }

  Future<SubmittalDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/submittals/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return SubmittalDetail(
      submittal: Submittal.fromJson(data['submittal'] as Map<String, dynamic>),
      revisions: (data['revisions'] as List).cast<Map<String, dynamic>>().map(SubmittalRevision.fromJson).toList(),
    );
  }

  Future<void> create({required String projectId, required String title, String? specSection, String? submittalType}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/submittals', body: {
      'projectId': projectId,
      'title': title,
      if (specSection != null) 'specSection': specSection,
      if (submittalType != null) 'submittalType': submittalType,
    });
  }

  Future<void> addRevision(String submittalId, {String? notes}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/submittals/$submittalId/revisions', body: {if (notes != null) 'notes': notes});
  }

  Future<void> submitRevision(SubmittalRevision r) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/submittals/revisions/${r.id}/submit', headers: {'if-match': '${r.version}'});
  }

  Future<void> reviewRevision(SubmittalRevision r, String disposition) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/submittals/revisions/${r.id}/review', body: {'disposition': disposition}, headers: {'if-match': '${r.version}'});
  }
}

final submittalsRepositoryProvider = Provider((ref) => SubmittalsRepository(ref));

final submittalsProvider = FutureProvider<List<Submittal>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Submittal>[];
  return ref.read(submittalsRepositoryProvider).list(projectId);
});

final submittalDetailProvider = FutureProvider.family<SubmittalDetail, String>(
  (ref, id) => ref.read(submittalsRepositoryProvider).get(id),
);
