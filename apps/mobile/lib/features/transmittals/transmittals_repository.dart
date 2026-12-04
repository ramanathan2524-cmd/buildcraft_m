import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

/// A transmittal header — a formal record that documents were issued to a
/// recipient. Draft → issued → acknowledged.
class Transmittal {
  Transmittal({
    required this.id,
    required this.number,
    required this.subject,
    required this.toParty,
    required this.purpose,
    required this.method,
    required this.status,
    required this.version,
  });
  final String id;
  final String number;
  final String subject;
  final String toParty;
  final String purpose;
  final String method;
  final String status;
  final int version;

  factory Transmittal.fromJson(Map<String, dynamic> j) => Transmittal(
        id: j['id'] as String,
        number: j['number'] as String,
        subject: j['subject'] as String,
        toParty: j['to_party'] as String,
        purpose: j['purpose'] as String,
        method: j['method'] as String,
        status: j['status'] as String,
        version: (j['version'] as num).toInt(),
      );
}

class TransmittalItem {
  TransmittalItem({required this.id, required this.itemType, required this.description, required this.copies});
  final String id;
  final String itemType;
  final String? description;
  final int copies;

  factory TransmittalItem.fromJson(Map<String, dynamic> j) => TransmittalItem(
        id: j['id'] as String,
        itemType: j['item_type'] as String,
        description: j['description'] as String?,
        copies: (j['copies'] as num).toInt(),
      );
}

class TransmittalDetail {
  TransmittalDetail({required this.transmittal, required this.items});
  final Transmittal transmittal;
  final List<TransmittalItem> items;
}

class TransmittalsRepository {
  TransmittalsRepository(this._ref);
  final Ref _ref;

  Future<List<Transmittal>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/transmittals', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Transmittal.fromJson).toList();
  }

  Future<TransmittalDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/transmittals/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return TransmittalDetail(
      transmittal: Transmittal.fromJson(data['transmittal'] as Map<String, dynamic>),
      items: (data['items'] as List).cast<Map<String, dynamic>>().map(TransmittalItem.fromJson).toList(),
    );
  }

  Future<Transmittal> create({
    required String projectId,
    required String subject,
    required String toParty,
    String? purpose,
    String? method,
  }) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.post<Map<String, dynamic>>('/transmittals', body: {
      'projectId': projectId,
      'subject': subject,
      'toParty': toParty,
      if (purpose != null) 'purpose': purpose,
      if (method != null) 'method': method,
    });
    return Transmittal.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<void> addItem(String transmittalId, {required String itemType, String? itemId, String? description, int? copies}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/transmittals/$transmittalId/items', body: {
      'itemType': itemType,
      if (itemId != null) 'itemId': itemId,
      if (description != null) 'description': description,
      if (copies != null) 'copies': copies,
    });
  }

  Future<void> removeItem(String itemId) async {
    final api = _ref.read(apiClientProvider);
    await api.delete<Map<String, dynamic>>('/transmittals/items/$itemId');
  }

  Future<void> issue(Transmittal t) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/transmittals/${t.id}/issue', headers: {'if-match': '${t.version}'});
  }

  Future<void> acknowledge(Transmittal t) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/transmittals/${t.id}/acknowledge', headers: {'if-match': '${t.version}'});
  }
}

final transmittalsRepositoryProvider = Provider((ref) => TransmittalsRepository(ref));

/// The project whose transmittals are being viewed.
final selectedTransmittalProjectProvider = StateProvider<String?>((ref) => null);

final transmittalsProvider = FutureProvider<List<Transmittal>>((ref) async {
  final projectId = ref.watch(selectedTransmittalProjectProvider);
  if (projectId == null) return <Transmittal>[];
  return ref.read(transmittalsRepositoryProvider).list(projectId);
});

final transmittalDetailProvider = FutureProvider.family<TransmittalDetail, String>(
  (ref, id) => ref.read(transmittalsRepositoryProvider).get(id),
);
