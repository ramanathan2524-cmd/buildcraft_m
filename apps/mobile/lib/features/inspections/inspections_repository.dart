import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class Inspection {
  Inspection({required this.id, required this.title, required this.status, required this.version});
  final String id;
  final String title;
  final String status;
  final int version;
  factory Inspection.fromJson(Map<String, dynamic> j) => Inspection(
        id: j['id'] as String,
        title: (j['title'] ?? '') as String,
        status: j['status'] as String,
        version: (j['version'] as num).toInt(),
      );
}

class InspectionItem {
  InspectionItem({required this.id, required this.text, required this.response, required this.comment});
  final String id;
  final String text;
  final String response; // pending | pass | fail | na
  final String? comment;
  factory InspectionItem.fromJson(Map<String, dynamic> j) => InspectionItem(
        id: j['id'] as String,
        text: j['text'] as String,
        response: j['response'] as String,
        comment: j['comment'] as String?,
      );
}

class InspectionDetail {
  InspectionDetail({required this.inspection, required this.items});
  final Inspection inspection;
  final List<InspectionItem> items;
}

class InspectionTemplate {
  InspectionTemplate({required this.id, required this.name});
  final String id;
  final String name;
  factory InspectionTemplate.fromJson(Map<String, dynamic> j) =>
      InspectionTemplate(id: j['id'] as String, name: j['name'] as String);
}

class InspectionsRepository {
  InspectionsRepository(this._ref);
  final Ref _ref;

  Future<List<Inspection>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/inspections', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Inspection.fromJson).toList();
  }

  Future<List<InspectionTemplate>> templates() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/inspections/templates');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(InspectionTemplate.fromJson).toList();
  }

  Future<InspectionDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/inspections/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return InspectionDetail(
      inspection: Inspection.fromJson(data['inspection'] as Map<String, dynamic>),
      items: (data['items'] as List).cast<Map<String, dynamic>>().map(InspectionItem.fromJson).toList(),
    );
  }

  Future<Inspection> create({required String projectId, required String templateId, String? title}) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.post<Map<String, dynamic>>('/inspections', body: {
      'projectId': projectId,
      'templateId': templateId,
      if (title != null) 'title': title,
    });
    return Inspection.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<void> respond(String inspectionId, String itemId, String response, {String? comment}) async {
    final api = _ref.read(apiClientProvider);
    await api.patch<Map<String, dynamic>>('/inspections/$inspectionId/items/$itemId',
        body: {'response': response, if (comment != null) 'comment': comment});
  }

  Future<void> submit(Inspection insp) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/inspections/${insp.id}/submit', headers: {'if-match': '${insp.version}'});
  }

  Future<void> approve(Inspection insp, String result, String signature) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/inspections/${insp.id}/approve',
        body: {'result': result, 'signature': signature}, headers: {'if-match': '${insp.version}'});
  }

  Future<void> reinspect(Inspection insp) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/inspections/${insp.id}/reinspect');
  }
}

final inspectionsRepositoryProvider = Provider((ref) => InspectionsRepository(ref));

final inspectionsProvider = FutureProvider<List<Inspection>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Inspection>[];
  return ref.read(inspectionsRepositoryProvider).list(projectId);
});

final inspectionTemplatesProvider = FutureProvider<List<InspectionTemplate>>(
  (ref) => ref.read(inspectionsRepositoryProvider).templates(),
);

final inspectionDetailProvider = FutureProvider.family<InspectionDetail, String>(
  (ref, id) => ref.read(inspectionsRepositoryProvider).get(id),
);
