import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class HandoverPackage {
  HandoverPackage({
    required this.id,
    required this.code,
    required this.title,
    required this.description,
    required this.status,
    required this.version,
  });
  final String id;
  final String? code;
  final String title;
  final String? description;
  final String status;
  final int version;
  factory HandoverPackage.fromJson(Map<String, dynamic> j) => HandoverPackage(
        id: j['id'] as String,
        code: j['code'] as String?,
        title: (j['title'] ?? '') as String,
        description: j['description'] as String?,
        status: (j['status'] ?? 'draft') as String,
        version: (j['version'] as num?)?.toInt() ?? 1,
      );
}

class HandoverItem {
  HandoverItem({required this.id, required this.itemType, required this.title, required this.notes});
  final String id;
  final String itemType;
  final String title;
  final String? notes;
  factory HandoverItem.fromJson(Map<String, dynamic> j) => HandoverItem(
        id: j['id'] as String,
        itemType: (j['item_type'] ?? '') as String,
        title: (j['title'] ?? '') as String,
        notes: j['notes'] as String?,
      );
}

class HandoverDetail {
  HandoverDetail({required this.package, required this.items});
  final HandoverPackage package;
  final List<HandoverItem> items;
}

class HandoverRepository {
  HandoverRepository(this._ref);
  final Ref _ref;

  Future<List<HandoverPackage>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/handover', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(HandoverPackage.fromJson).toList();
  }

  Future<HandoverDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/handover/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return HandoverDetail(
      package: HandoverPackage.fromJson(data['package'] as Map<String, dynamic>),
      items: (data['items'] as List).cast<Map<String, dynamic>>().map(HandoverItem.fromJson).toList(),
    );
  }

  Future<void> accept(HandoverPackage p) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/handover/${p.id}/accept', body: const {}, headers: {'if-match': '${p.version}'});
  }

  Future<void> reject(HandoverPackage p, String reason) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/handover/${p.id}/reject',
        body: {'reason': reason}, headers: {'if-match': '${p.version}'});
  }
}

final handoverRepositoryProvider = Provider((ref) => HandoverRepository(ref));

final handoverProvider = FutureProvider<List<HandoverPackage>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <HandoverPackage>[];
  return ref.read(handoverRepositoryProvider).list(projectId);
});

final handoverDetailProvider =
    FutureProvider.family<HandoverDetail, String>((ref, id) async => ref.read(handoverRepositoryProvider).get(id));
