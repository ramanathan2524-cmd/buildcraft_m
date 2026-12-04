import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

/// A piece of plant / machinery in the organization's fleet. Org-scoped (not
/// project-scoped): it moves between projects through the state machine
/// available → assigned → maintenance → retired.
class Equipment {
  Equipment({
    required this.id,
    required this.code,
    required this.name,
    required this.category,
    required this.ownership,
    required this.dailyRate,
    required this.status,
    required this.currentProjectId,
    required this.notes,
    required this.version,
  });
  final String id;
  final String code;
  final String name;
  final String category;
  final String ownership;
  final String dailyRate;
  final String status;
  final String? currentProjectId;
  final String? notes;
  final int version;

  factory Equipment.fromJson(Map<String, dynamic> j) => Equipment(
        id: j['id'] as String,
        code: j['code'] as String,
        name: j['name'] as String,
        category: j['category'] as String,
        ownership: j['ownership'] as String,
        dailyRate: '${j['daily_rate']}',
        status: j['status'] as String,
        currentProjectId: j['current_project_id'] as String?,
        notes: j['notes'] as String?,
        version: (j['version'] as num).toInt(),
      );
}

class EquipmentLog {
  EquipmentLog({
    required this.id,
    required this.logType,
    required this.logDate,
    required this.hours,
    required this.cost,
    required this.note,
  });
  final String id;
  final String logType;
  final String logDate;
  final String hours;
  final String cost;
  final String? note;

  factory EquipmentLog.fromJson(Map<String, dynamic> j) => EquipmentLog(
        id: j['id'] as String,
        logType: j['log_type'] as String,
        logDate: '${j['log_date']}',
        hours: '${j['hours']}',
        cost: '${j['cost']}',
        note: j['note'] as String?,
      );
}

class EquipmentDetail {
  EquipmentDetail({required this.equipment, required this.logs});
  final Equipment equipment;
  final List<EquipmentLog> logs;
}

class EquipmentRepository {
  EquipmentRepository(this._ref);
  final Ref _ref;

  Future<List<Equipment>> list({String? status}) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>(
      '/equipment',
      query: {if (status != null) 'status': status},
    );
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Equipment.fromJson).toList();
  }

  Future<EquipmentDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/equipment/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return EquipmentDetail(
      equipment: Equipment.fromJson(data['equipment'] as Map<String, dynamic>),
      logs: (data['logs'] as List).cast<Map<String, dynamic>>().map(EquipmentLog.fromJson).toList(),
    );
  }

  Future<Equipment> create({
    required String name,
    String? category,
    String? ownership,
    double? dailyRate,
    String? notes,
  }) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.post<Map<String, dynamic>>('/equipment', body: {
      'name': name,
      if (category != null) 'category': category,
      if (ownership != null) 'ownership': ownership,
      if (dailyRate != null) 'dailyRate': dailyRate,
      if (notes != null && notes.isNotEmpty) 'notes': notes,
    });
    return Equipment.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<void> assign(Equipment e, String projectId) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/equipment/${e.id}/assign',
        body: {'projectId': projectId}, headers: {'if-match': '${e.version}'});
  }

  /// One of: release, maintenance, return, retire — all take no body, If-Match guarded.
  Future<void> transition(Equipment e, String action) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/equipment/${e.id}/$action', headers: {'if-match': '${e.version}'});
  }

  Future<void> addLog(
    String equipmentId, {
    required String logType,
    double? hours,
    double? cost,
    String? note,
  }) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/equipment/$equipmentId/logs', body: {
      'logType': logType,
      if (hours != null) 'hours': hours,
      if (cost != null) 'cost': cost,
      if (note != null && note.isNotEmpty) 'note': note,
    });
  }
}

final equipmentRepositoryProvider = Provider((ref) => EquipmentRepository(ref));

/// Optional status filter for the fleet list ('' = all).
final equipmentStatusFilterProvider = StateProvider<String>((ref) => '');

final equipmentListProvider = FutureProvider<List<Equipment>>((ref) async {
  final status = ref.watch(equipmentStatusFilterProvider);
  return ref.read(equipmentRepositoryProvider).list(status: status.isEmpty ? null : status);
});

final equipmentDetailProvider = FutureProvider.family<EquipmentDetail, String>(
  (ref, id) => ref.read(equipmentRepositoryProvider).get(id),
);
