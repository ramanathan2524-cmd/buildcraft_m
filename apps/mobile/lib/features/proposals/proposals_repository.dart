import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class Proposal {
  Proposal({
    required this.id,
    required this.number,
    required this.title,
    required this.clientName,
    required this.currency,
    required this.status,
    required this.total,
    required this.validUntil,
    required this.version,
  });
  final String id;
  final String? number;
  final String title;
  final String? clientName;
  final String? currency;
  final String status;
  final String? total;
  final String? validUntil;
  final int version;
  factory Proposal.fromJson(Map<String, dynamic> j) => Proposal(
        id: j['id'] as String,
        number: j['number']?.toString(),
        title: (j['title'] ?? '') as String,
        clientName: j['client_name'] as String?,
        currency: j['currency'] as String?,
        status: (j['status'] ?? 'draft') as String,
        total: j['total']?.toString(),
        validUntil: j['valid_until'] as String?,
        version: (j['version'] as num?)?.toInt() ?? 1,
      );
}

class ProposalItem {
  ProposalItem({required this.description, required this.quantity, required this.rate, required this.amount, required this.unit});
  final String description;
  final String? unit;
  final String quantity;
  final String rate;
  final String amount;
  factory ProposalItem.fromJson(Map<String, dynamic> j) => ProposalItem(
        description: (j['description'] ?? '') as String,
        unit: j['unit'] as String?,
        quantity: j['quantity']?.toString() ?? '',
        rate: j['rate']?.toString() ?? '',
        amount: j['amount']?.toString() ?? '',
      );
}

class ProposalDetail {
  ProposalDetail({required this.proposal, required this.items, required this.isExpired});
  final Proposal proposal;
  final List<ProposalItem> items;
  final bool isExpired;
}

class ProposalsRepository {
  ProposalsRepository(this._ref);
  final Ref _ref;

  Future<List<Proposal>> list() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/proposals');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Proposal.fromJson).toList();
  }

  Future<ProposalDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/proposals/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return ProposalDetail(
      proposal: Proposal.fromJson(data['proposal'] as Map<String, dynamic>),
      items: (data['items'] as List).cast<Map<String, dynamic>>().map(ProposalItem.fromJson).toList(),
      isExpired: (data['isExpired'] ?? false) as bool,
    );
  }

  Future<void> send(Proposal p) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/proposals/${p.id}/send', body: const {}, headers: {'if-match': '${p.version}'});
  }

  /// decision: accept | reject | withdraw.
  Future<void> decide(Proposal p, String decision, {String? note}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/proposals/${p.id}/decide',
        body: {'decision': decision, if (note != null && note.isNotEmpty) 'note': note},
        headers: {'if-match': '${p.version}'});
  }
}

final proposalsRepositoryProvider = Provider((ref) => ProposalsRepository(ref));
final proposalsProvider = FutureProvider<List<Proposal>>((ref) async => ref.read(proposalsRepositoryProvider).list());
final proposalDetailProvider =
    FutureProvider.family<ProposalDetail, String>((ref, id) async => ref.read(proposalsRepositoryProvider).get(id));
