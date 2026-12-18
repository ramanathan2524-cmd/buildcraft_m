import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class Meeting {
  Meeting({
    required this.id,
    required this.code,
    required this.title,
    required this.meetingDate,
    required this.location,
    required this.status,
    required this.agenda,
    required this.version,
  });
  final String id;
  final String? code;
  final String title;
  final String? meetingDate;
  final String? location;
  final String status;
  final String? agenda;
  final int version;
  factory Meeting.fromJson(Map<String, dynamic> j) => Meeting(
        id: j['id'] as String,
        code: j['code'] as String?,
        title: (j['title'] ?? '') as String,
        meetingDate: j['meeting_date'] as String?,
        location: j['location'] as String?,
        status: (j['status'] ?? 'draft') as String,
        agenda: j['agenda'] as String?,
        version: (j['version'] as num?)?.toInt() ?? 1,
      );
}

class ActionItem {
  ActionItem({
    required this.id,
    required this.seq,
    required this.description,
    required this.assignee,
    required this.dueDate,
    required this.status,
  });
  final String id;
  final int seq;
  final String description;
  final String? assignee;
  final String? dueDate;
  final String status;
  factory ActionItem.fromJson(Map<String, dynamic> j) => ActionItem(
        id: j['id'] as String,
        seq: (j['seq'] as num?)?.toInt() ?? 0,
        description: (j['description'] ?? '') as String,
        assignee: j['assignee'] as String?,
        dueDate: j['due_date'] as String?,
        status: (j['status'] ?? 'open') as String,
      );
}

class MeetingDetail {
  MeetingDetail({required this.meeting, required this.actionItems});
  final Meeting meeting;
  final List<ActionItem> actionItems;
}

class MeetingsRepository {
  MeetingsRepository(this._ref);
  final Ref _ref;

  Future<List<Meeting>> list(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/meetings', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Meeting.fromJson).toList();
  }

  Future<MeetingDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/meetings/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return MeetingDetail(
      meeting: Meeting.fromJson(data['meeting'] as Map<String, dynamic>),
      actionItems: (data['actionItems'] as List).cast<Map<String, dynamic>>().map(ActionItem.fromJson).toList(),
    );
  }

  Future<void> setActionStatus(String meetingId, String itemId, String status) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/meetings/$meetingId/actions/$itemId/status', body: {'status': status});
  }
}

final meetingsRepositoryProvider = Provider((ref) => MeetingsRepository(ref));

final meetingsProvider = FutureProvider<List<Meeting>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Meeting>[];
  return ref.read(meetingsRepositoryProvider).list(projectId);
});

final meetingDetailProvider =
    FutureProvider.family<MeetingDetail, String>((ref, id) async => ref.read(meetingsRepositoryProvider).get(id));
