import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class PortfolioProject {
  PortfolioProject({
    required this.projectName,
    required this.openIssues,
    required this.openNcrs,
    required this.openWorkOrders,
    required this.overdueWorkOrders,
    required this.warrantyExpiring,
  });
  final String projectName;
  final int openIssues;
  final int openNcrs;
  final int openWorkOrders;
  final int overdueWorkOrders;
  final int warrantyExpiring;

  static int _i(Map<String, dynamic> j, String k) => (j[k] as num?)?.toInt() ?? 0;
  factory PortfolioProject.fromJson(Map<String, dynamic> j) => PortfolioProject(
        projectName: (j['projectName'] ?? j['project_name'] ?? '') as String,
        openIssues: _i(j, 'openIssues'),
        openNcrs: _i(j, 'openNcrs'),
        openWorkOrders: _i(j, 'openWorkOrders'),
        overdueWorkOrders: _i(j, 'overdueWorkOrders'),
        warrantyExpiring: _i(j, 'warrantyExpiring'),
      );
}

class PortfolioOverview {
  PortfolioOverview({required this.totals, required this.byProject, required this.horizonDays});
  final Map<String, dynamic> totals;
  final List<PortfolioProject> byProject;
  final int horizonDays;

  int total(String k) => (totals[k] as num?)?.toInt() ?? 0;

  factory PortfolioOverview.fromJson(Map<String, dynamic> j) => PortfolioOverview(
        totals: (j['totals'] ?? const {}) as Map<String, dynamic>,
        horizonDays: (j['horizonDays'] as num?)?.toInt() ?? 30,
        byProject: ((j['byProject'] ?? const []) as List)
            .cast<Map<String, dynamic>>()
            .map(PortfolioProject.fromJson)
            .toList(),
      );
}

class PortfolioRepository {
  PortfolioRepository(this._ref);
  final Ref _ref;

  Future<PortfolioOverview> overview() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/portfolio/overview');
    return PortfolioOverview.fromJson(res.data!['data'] as Map<String, dynamic>);
  }
}

final portfolioRepositoryProvider = Provider((ref) => PortfolioRepository(ref));

final portfolioOverviewProvider =
    FutureProvider<PortfolioOverview>((ref) async => ref.read(portfolioRepositoryProvider).overview());
