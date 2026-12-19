import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class ReportSnapshot {
  ReportSnapshot({required this.id, required this.source, required this.generatedAt, required this.payload});
  final String id;
  final String source;
  final String generatedAt;
  final Map<String, dynamic> payload;
  factory ReportSnapshot.fromJson(Map<String, dynamic> j) => ReportSnapshot(
        id: j['id'] as String,
        source: (j['source'] ?? '') as String,
        generatedAt: (j['generated_at'] ?? '') as String,
        payload: ((j['payload'] ?? const {}) as Map).cast<String, dynamic>(),
      );
}

class ReportsRepository {
  ReportsRepository(this._ref);
  final Ref _ref;

  Future<List<ReportSnapshot>> list() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/reports');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(ReportSnapshot.fromJson).toList();
  }

  Future<ReportSnapshot> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/reports/$id');
    return ReportSnapshot.fromJson(res.data!['data'] as Map<String, dynamic>);
  }
}

final reportsRepositoryProvider = Provider((ref) => ReportsRepository(ref));
final reportsProvider = FutureProvider<List<ReportSnapshot>>((ref) async => ref.read(reportsRepositoryProvider).list());
final reportDetailProvider =
    FutureProvider.family<ReportSnapshot, String>((ref, id) async => ref.read(reportsRepositoryProvider).get(id));
