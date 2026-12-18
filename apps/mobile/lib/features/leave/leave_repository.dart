import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class LeaveType {
  LeaveType({required this.id, required this.code, required this.name, required this.paid});
  final String id;
  final String code;
  final String name;
  final bool paid;
  factory LeaveType.fromJson(Map<String, dynamic> j) => LeaveType(
        id: j['id'] as String,
        code: (j['code'] ?? '') as String,
        name: (j['name'] ?? '') as String,
        paid: (j['paid'] ?? false) as bool,
      );
}

class LeaveRequest {
  LeaveRequest({
    required this.id,
    required this.startDate,
    required this.endDate,
    required this.workingDays,
    required this.halfDay,
    required this.status,
    required this.reason,
    required this.version,
  });
  final String id;
  final String startDate;
  final String endDate;
  final String workingDays;
  final bool halfDay;
  final String status;
  final String? reason;
  final int version;
  factory LeaveRequest.fromJson(Map<String, dynamic> j) => LeaveRequest(
        id: j['id'] as String,
        startDate: (j['start_date'] ?? '') as String,
        endDate: (j['end_date'] ?? '') as String,
        workingDays: '${j['working_days'] ?? ''}',
        halfDay: (j['half_day'] ?? false) as bool,
        status: (j['status'] ?? 'pending') as String,
        reason: j['reason'] as String?,
        version: (j['version'] as num?)?.toInt() ?? 1,
      );
}

class LeaveBalance {
  LeaveBalance({required this.name, required this.quota, required this.used, required this.remaining});
  final String name;
  final num quota;
  final num used;
  final num remaining;
  factory LeaveBalance.fromJson(Map<String, dynamic> j) => LeaveBalance(
        name: (j['name'] ?? '') as String,
        quota: (j['quota'] ?? 0) as num,
        used: (j['used'] ?? 0) as num,
        remaining: (j['remaining'] ?? 0) as num,
      );
}

class LeaveRepository {
  LeaveRepository(this._ref);
  final Ref _ref;

  Future<List<LeaveType>> types() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/leave/types');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(LeaveType.fromJson).toList();
  }

  Future<List<LeaveRequest>> mine() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/leave/requests/mine');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(LeaveRequest.fromJson).toList();
  }

  Future<List<LeaveBalance>> balance() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/leave/balance/mine');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(LeaveBalance.fromJson).toList();
  }

  Future<void> request({
    required String leaveTypeId,
    required String startDate,
    required String endDate,
    bool halfDay = false,
    String? reason,
  }) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/leave/requests', body: {
      'leaveTypeId': leaveTypeId,
      'startDate': startDate,
      'endDate': endDate,
      'halfDay': halfDay,
      if (reason != null && reason.isNotEmpty) 'reason': reason,
    });
  }

  Future<void> cancel(LeaveRequest r) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/leave/requests/${r.id}/cancel',
        body: const {}, headers: {'if-match': '${r.version}'});
  }
}

final leaveRepositoryProvider = Provider((ref) => LeaveRepository(ref));

final leaveTypesProvider = FutureProvider<List<LeaveType>>((ref) => ref.read(leaveRepositoryProvider).types());
final myLeaveProvider = FutureProvider<List<LeaveRequest>>((ref) => ref.read(leaveRepositoryProvider).mine());
final leaveBalanceProvider = FutureProvider<List<LeaveBalance>>((ref) => ref.read(leaveRepositoryProvider).balance());
