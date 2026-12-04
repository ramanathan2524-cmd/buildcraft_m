import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

/// A request-for-quotation header. draft → sent → awarded (or cancelled).
class Rfq {
  Rfq({
    required this.id,
    required this.number,
    required this.title,
    required this.status,
    required this.awardedQuoteId,
    required this.version,
  });
  final String id;
  final String number;
  final String title;
  final String status;
  final String? awardedQuoteId;
  final int version;

  factory Rfq.fromJson(Map<String, dynamic> j) => Rfq(
        id: j['id'] as String,
        number: j['number'] as String,
        title: j['title'] as String,
        status: j['status'] as String,
        awardedQuoteId: j['awarded_quote_id'] as String?,
        version: (j['version'] as num).toInt(),
      );
}

class RfqItem {
  RfqItem({required this.id, required this.description, required this.quantity, required this.unit});
  final String id;
  final String description;
  final String quantity;
  final String unit;
  factory RfqItem.fromJson(Map<String, dynamic> j) => RfqItem(
        id: j['id'] as String,
        description: j['description'] as String,
        quantity: '${j['quantity']}',
        unit: j['unit'] as String,
      );
}

class RfqVendor {
  RfqVendor({required this.id, required this.vendorId, required this.vendorName, required this.status});
  final String id;
  final String vendorId;
  final String vendorName;
  final String status;
  factory RfqVendor.fromJson(Map<String, dynamic> j) => RfqVendor(
        id: j['id'] as String,
        vendorId: j['vendor_id'] as String,
        vendorName: j['vendor_name'] as String,
        status: j['status'] as String,
      );
}

class Quotation {
  Quotation({
    required this.id,
    required this.vendorId,
    required this.vendorName,
    required this.status,
    required this.total,
    required this.leadTimeDays,
  });
  final String id;
  final String vendorId;
  final String vendorName;
  final String status;
  final String total;
  final int? leadTimeDays;
  factory Quotation.fromJson(Map<String, dynamic> j) => Quotation(
        id: j['id'] as String,
        vendorId: j['vendor_id'] as String,
        vendorName: j['vendor_name'] as String,
        status: j['status'] as String,
        total: '${j['total']}',
        leadTimeDays: j['lead_time_days'] == null ? null : (j['lead_time_days'] as num).toInt(),
      );
}

class QuotationLine {
  QuotationLine({required this.quotationId, required this.rfqItemId, required this.unitPrice, required this.amount});
  final String quotationId;
  final String rfqItemId;
  final String unitPrice;
  final String amount;
  factory QuotationLine.fromJson(Map<String, dynamic> j) => QuotationLine(
        quotationId: j['quotation_id'] as String,
        rfqItemId: j['rfq_item_id'] as String,
        unitPrice: '${j['unit_price']}',
        amount: '${j['amount']}',
      );
}

class RfqDetail {
  RfqDetail({required this.rfq, required this.items, required this.vendors, required this.quotations, required this.lines});
  final Rfq rfq;
  final List<RfqItem> items;
  final List<RfqVendor> vendors;
  final List<Quotation> quotations;
  final List<QuotationLine> lines;

  /// The unit price a given quotation offered for a given RFQ line, or null.
  String? priceFor(String quotationId, String rfqItemId) {
    for (final l in lines) {
      if (l.quotationId == quotationId && l.rfqItemId == rfqItemId) return l.unitPrice;
    }
    return null;
  }
}

class RfqsRepository {
  RfqsRepository(this._ref);
  final Ref _ref;

  Future<List<Rfq>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/rfqs', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Rfq.fromJson).toList();
  }

  Future<RfqDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/rfqs/$id');
    final d = res.data!['data'] as Map<String, dynamic>;
    return RfqDetail(
      rfq: Rfq.fromJson(d['rfq'] as Map<String, dynamic>),
      items: (d['items'] as List).cast<Map<String, dynamic>>().map(RfqItem.fromJson).toList(),
      vendors: (d['vendors'] as List).cast<Map<String, dynamic>>().map(RfqVendor.fromJson).toList(),
      quotations: (d['quotations'] as List).cast<Map<String, dynamic>>().map(Quotation.fromJson).toList(),
      lines: (d['lines'] as List).cast<Map<String, dynamic>>().map(QuotationLine.fromJson).toList(),
    );
  }

  Future<Rfq> create({
    required String projectId,
    required String title,
    required List<({String description, double quantity, String? unit})> items,
    required List<String> vendorIds,
  }) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.post<Map<String, dynamic>>('/rfqs', body: {
      'projectId': projectId,
      'title': title,
      'items': [
        for (final it in items)
          {'description': it.description, 'quantity': it.quantity, if (it.unit != null) 'unit': it.unit},
      ],
      if (vendorIds.isNotEmpty) 'vendorIds': vendorIds,
    });
    return Rfq.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<void> send(Rfq r) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/rfqs/${r.id}/send', headers: {'if-match': '${r.version}'});
  }

  Future<void> cancel(Rfq r) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/rfqs/${r.id}/cancel', headers: {'if-match': '${r.version}'});
  }

  Future<void> award(Rfq r, String quotationId) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/rfqs/${r.id}/award', body: {'quotationId': quotationId}, headers: {'if-match': '${r.version}'});
  }

  Future<void> recordQuotation(
    String rfqId, {
    required String vendorId,
    required List<({String rfqItemId, double unitPrice})> lines,
    int? leadTimeDays,
  }) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/rfqs/$rfqId/quotations', body: {
      'vendorId': vendorId,
      if (leadTimeDays != null) 'leadTimeDays': leadTimeDays,
      'lines': [for (final l in lines) {'rfqItemId': l.rfqItemId, 'unitPrice': l.unitPrice}],
    });
  }

  Future<void> withdrawQuotation(String quotationId) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/rfqs/quotations/$quotationId/withdraw');
  }
}

final rfqsRepositoryProvider = Provider((ref) => RfqsRepository(ref));

/// The project whose RFQs are being viewed.
final selectedRfqProjectProvider = StateProvider<String?>((ref) => null);

final rfqsProvider = FutureProvider<List<Rfq>>((ref) async {
  final projectId = ref.watch(selectedRfqProjectProvider);
  if (projectId == null) return <Rfq>[];
  return ref.read(rfqsRepositoryProvider).list(projectId);
});

final rfqDetailProvider = FutureProvider.family<RfqDetail, String>(
  (ref, id) => ref.read(rfqsRepositoryProvider).get(id),
);
