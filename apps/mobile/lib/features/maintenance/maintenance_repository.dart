import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class WorkOrder {
  WorkOrder({
    required this.id,
    required this.code,
    required this.title,
    required this.dueDate,
    required this.status,
    required this.version,
  });
  final String id;
  final String? code;
  final String title;
  final String? dueDate;
  final String status;
  final int version;
  factory WorkOrder.fromJson(Map<String, dynamic> j) => WorkOrder(
        id: j['id'] as String,
        code: j['code'] as String?,
        title: (j['title'] ?? '') as String,
        dueDate: j['due_date'] as String?,
        status: (j['status'] ?? 'open') as String,
        version: (j['version'] as num?)?.toInt() ?? 1,
      );
}

class MaintenanceRepository {
  MaintenanceRepository(this._ref);
  final Ref _ref;

  Future<List<WorkOrder>> workOrders({String? status}) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/maintenance/work-orders',
        query: {if (status != null) 'status': status});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(WorkOrder.fromJson).toList();
  }

  Future<void> complete(WorkOrder wo, String notes) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/maintenance/work-orders/${wo.id}/complete', body: {'notes': notes});
  }
}

final maintenanceRepositoryProvider = Provider((ref) => MaintenanceRepository(ref));

final workOrdersProvider =
    FutureProvider<List<WorkOrder>>((ref) async => ref.read(maintenanceRepositoryProvider).workOrders());
