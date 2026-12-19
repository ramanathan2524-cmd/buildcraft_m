import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class ScheduleActivity {
  ScheduleActivity({
    required this.id,
    required this.name,
    required this.wbsCode,
    required this.durationDays,
    required this.isMilestone,
    required this.critical,
    required this.totalFloat,
    required this.startDate,
    required this.finishDate,
  });
  final String id;
  final String name;
  final String? wbsCode;
  final int durationDays;
  final bool isMilestone;
  final bool critical;
  final int totalFloat;
  final String? startDate;
  final String? finishDate;
  factory ScheduleActivity.fromJson(Map<String, dynamic> j) => ScheduleActivity(
        id: j['id'] as String,
        name: (j['name'] ?? '') as String,
        wbsCode: j['wbs_code'] as String?,
        durationDays: (j['duration_days'] as num?)?.toInt() ?? 0,
        isMilestone: (j['is_milestone'] ?? false) as bool,
        critical: (j['critical'] ?? false) as bool,
        totalFloat: (j['totalFloat'] as num?)?.toInt() ?? 0,
        startDate: j['startDate'] as String?,
        finishDate: j['finishDate'] as String?,
      );
}

class Schedule {
  Schedule({
    required this.projectDurationDays,
    required this.startDate,
    required this.finishDate,
    required this.hasCycle,
    required this.percentComplete,
    required this.criticalPath,
    required this.activities,
  });
  final int projectDurationDays;
  final String? startDate;
  final String? finishDate;
  final bool hasCycle;
  final String percentComplete;
  final List<String> criticalPath;
  final List<ScheduleActivity> activities;

  factory Schedule.fromJson(Map<String, dynamic> j) => Schedule(
        projectDurationDays: (j['projectDurationDays'] as num?)?.toInt() ?? 0,
        startDate: j['startDate'] as String?,
        finishDate: j['finishDate'] as String?,
        hasCycle: (j['hasCycle'] ?? false) as bool,
        percentComplete: j['percentComplete']?.toString() ?? '0',
        criticalPath: ((j['criticalPath'] ?? const []) as List).map((e) => e.toString()).toList(),
        activities: ((j['activities'] ?? const []) as List)
            .cast<Map<String, dynamic>>()
            .map(ScheduleActivity.fromJson)
            .toList(),
      );
}

class PlanningRepository {
  PlanningRepository(this._ref);
  final Ref _ref;

  Future<Schedule> schedule(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/planning/projects/$projectId/schedule');
    return Schedule.fromJson(res.data!['data'] as Map<String, dynamic>);
  }
}

final planningRepositoryProvider = Provider((ref) => PlanningRepository(ref));

final scheduleProvider = FutureProvider<Schedule?>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return null;
  return ref.read(planningRepositoryProvider).schedule(projectId);
});
