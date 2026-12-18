import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class Asset {
  Asset({
    required this.id,
    required this.tag,
    required this.name,
    required this.category,
    required this.status,
    required this.location,
    required this.warrantyEnd,
    required this.withinWarrantyNow,
    required this.warrantyDaysLeft,
  });
  final String id;
  final String? tag;
  final String name;
  final String category;
  final String status;
  final String? location;
  final String? warrantyEnd;
  final bool? withinWarrantyNow;
  final int? warrantyDaysLeft;

  factory Asset.fromJson(Map<String, dynamic> j) => Asset(
        id: j['id'] as String,
        tag: j['tag'] as String?,
        name: (j['name'] ?? '') as String,
        category: (j['category'] ?? 'other') as String,
        status: (j['status'] ?? 'active') as String,
        location: j['location'] as String?,
        warrantyEnd: j['warranty_end'] as String?,
        withinWarrantyNow: j['within_warranty_now'] as bool?,
        warrantyDaysLeft: (j['warranty_days_left'] as num?)?.toInt(),
      );
}

class AssetDefect {
  AssetDefect({required this.id, required this.title, required this.severity, required this.status, required this.withinWarranty});
  final String id;
  final String title;
  final String severity;
  final String status;
  final bool withinWarranty;
  factory AssetDefect.fromJson(Map<String, dynamic> j) => AssetDefect(
        id: j['id'] as String,
        title: (j['title'] ?? '') as String,
        severity: (j['severity'] ?? 'medium') as String,
        status: (j['status'] ?? 'open') as String,
        withinWarranty: (j['within_warranty'] ?? false) as bool,
      );
}

class AssetDetail {
  AssetDetail({required this.asset, required this.defects});
  final Asset asset;
  final List<AssetDefect> defects;
}

class AssetsRepository {
  AssetsRepository(this._ref);
  final Ref _ref;

  Future<List<Asset>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/assets', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Asset.fromJson).toList();
  }

  Future<AssetDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/assets/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    // The API returns coverage flags in a sibling object; merge them so the
    // detail header can show live warranty state on the asset itself.
    final assetJson = Map<String, dynamic>.from(data['asset'] as Map<String, dynamic>);
    final coverage = (data['coverage'] ?? const {}) as Map<String, dynamic>;
    assetJson.addAll({
      'within_warranty_now': coverage['within_warranty_now'],
      'warranty_days_left': coverage['warranty_days_left'],
    });
    return AssetDetail(
      asset: Asset.fromJson(assetJson),
      defects: (data['defects'] as List).cast<Map<String, dynamic>>().map(AssetDefect.fromJson).toList(),
    );
  }

  Future<void> raiseDefect(String assetId, {required String title, String? description, String? severity}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/assets/$assetId/defects', body: {
      'title': title,
      if (description != null && description.isNotEmpty) 'description': description,
      if (severity != null) 'severity': severity,
    });
  }
}

final assetsRepositoryProvider = Provider((ref) => AssetsRepository(ref));

final assetsProvider = FutureProvider<List<Asset>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Asset>[];
  return ref.read(assetsRepositoryProvider).list(projectId);
});

final assetDetailProvider =
    FutureProvider.family<AssetDetail, String>((ref, id) async => ref.read(assetsRepositoryProvider).get(id));
