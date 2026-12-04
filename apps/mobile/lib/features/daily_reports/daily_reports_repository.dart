import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class DailyReport {
  DailyReport({
    required this.id,
    required this.reportDate,
    required this.status,
    required this.summary,
    required this.weather,
    required this.metrics,
    required this.version,
  });
  final String id;
  final String reportDate;
  final String status;
  final String? summary;
  final String? weather;
  final Map<String, int> metrics;
  final int version;
  factory DailyReport.fromJson(Map<String, dynamic> j) => DailyReport(
        id: j['id'] as String,
        reportDate: j['report_date'] as String,
        status: j['status'] as String,
        summary: j['summary'] as String?,
        weather: j['weather'] as String?,
        metrics: ((j['metrics'] ?? {}) as Map<String, dynamic>).map((k, v) => MapEntry(k, (v as num).toInt())),
        version: (j['version'] as num).toInt(),
      );
}

class DailyReportsRepository {
  DailyReportsRepository(this._ref);
  final Ref _ref;

  Future<List<DailyReport>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/daily-reports', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(DailyReport.fromJson).toList();
  }

  Future<DailyReport> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/daily-reports/$id');
    return DailyReport.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  /// Create-or-refresh the draft report for a project + date.
  Future<DailyReport> generate(String projectId, String reportDate) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.post<Map<String, dynamic>>('/daily-reports/generate', body: {'projectId': projectId, 'reportDate': reportDate});
    return DailyReport.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<void> update(DailyReport r, {String? summary, String? weather}) async {
    final api = _ref.read(apiClientProvider);
    await api.patch<Map<String, dynamic>>('/daily-reports/${r.id}',
        body: {if (summary != null) 'summary': summary, if (weather != null) 'weather': weather},
        headers: {'if-match': '${r.version}'});
  }

  Future<void> submit(DailyReport r) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/daily-reports/${r.id}/submit', headers: {'if-match': '${r.version}'});
  }
}

final dailyReportsRepositoryProvider = Provider((ref) => DailyReportsRepository(ref));

final dailyReportsProvider = FutureProvider<List<DailyReport>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <DailyReport>[];
  return ref.read(dailyReportsRepositoryProvider).list(projectId);
});

final dailyReportDetailProvider = FutureProvider.family<DailyReport, String>(
  (ref, id) => ref.read(dailyReportsRepositoryProvider).get(id),
);
