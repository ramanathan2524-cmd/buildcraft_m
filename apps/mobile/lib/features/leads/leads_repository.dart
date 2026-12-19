import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class Lead {
  Lead({
    required this.id,
    required this.number,
    required this.title,
    required this.company,
    required this.stage,
    required this.estimatedValue,
    required this.currency,
    required this.version,
  });
  final String id;
  final String? number;
  final String title;
  final String? company;
  final String stage;
  final String? estimatedValue;
  final String? currency;
  final int version;
  factory Lead.fromJson(Map<String, dynamic> j) => Lead(
        id: j['id'] as String,
        number: j['number']?.toString(),
        title: (j['title'] ?? '') as String,
        company: j['company'] as String?,
        stage: (j['stage'] ?? 'new') as String,
        estimatedValue: j['estimated_value']?.toString(),
        currency: j['currency'] as String?,
        version: (j['version'] as num?)?.toInt() ?? 1,
      );
}

const leadStages = ['new', 'qualified', 'proposal', 'won', 'lost'];

class LeadsRepository {
  LeadsRepository(this._ref);
  final Ref _ref;

  Future<List<Lead>> list() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/leads');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Lead.fromJson).toList();
  }

  Future<void> create({required String title, String? company, String? contactName, num? estimatedValue}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/leads', body: {
      'title': title,
      if (company != null && company.isNotEmpty) 'company': company,
      if (contactName != null && contactName.isNotEmpty) 'contactName': contactName,
      if (estimatedValue != null) 'estimatedValue': estimatedValue,
    });
  }

  Future<void> setStage(Lead lead, String stage) async {
    final api = _ref.read(apiClientProvider);
    await api.patch<Map<String, dynamic>>('/leads/${lead.id}',
        body: {'stage': stage}, headers: {'if-match': '${lead.version}'});
  }
}

final leadsRepositoryProvider = Provider((ref) => LeadsRepository(ref));
final leadsProvider = FutureProvider<List<Lead>>((ref) async => ref.read(leadsRepositoryProvider).list());
