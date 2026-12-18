import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class Ticket {
  Ticket({
    required this.id,
    required this.number,
    required this.subject,
    required this.priority,
    required this.status,
    required this.body,
  });
  final String id;
  final String? number;
  final String subject;
  final String priority;
  final String status;
  final String? body;
  factory Ticket.fromJson(Map<String, dynamic> j) => Ticket(
        id: j['id'] as String,
        number: j['number']?.toString(),
        subject: (j['subject'] ?? '') as String,
        priority: (j['priority'] ?? 'medium') as String,
        status: (j['status'] ?? 'open') as String,
        body: j['body'] as String?,
      );
}

class TicketComment {
  TicketComment({required this.id, required this.body, required this.internal, required this.createdAt});
  final String id;
  final String body;
  final bool internal;
  final String createdAt;
  factory TicketComment.fromJson(Map<String, dynamic> j) => TicketComment(
        id: j['id'] as String,
        body: (j['body'] ?? '') as String,
        internal: (j['internal'] ?? false) as bool,
        createdAt: (j['created_at'] ?? '') as String,
      );
}

class TicketDetail {
  TicketDetail({required this.ticket, required this.comments});
  final Ticket ticket;
  final List<TicketComment> comments;
}

class SupportRepository {
  SupportRepository(this._ref);
  final Ref _ref;

  Future<List<Ticket>> list() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/support-tickets');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Ticket.fromJson).toList();
  }

  Future<TicketDetail> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/support-tickets/$id');
    final data = res.data!['data'] as Map<String, dynamic>;
    return TicketDetail(
      ticket: Ticket.fromJson(data['ticket'] as Map<String, dynamic>),
      comments: (data['comments'] as List).cast<Map<String, dynamic>>().map(TicketComment.fromJson).toList(),
    );
  }

  Future<void> create({required String subject, required String body, String? priority}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/support-tickets', body: {
      'subject': subject,
      'body': body,
      if (priority != null) 'priority': priority,
    });
  }

  Future<void> comment(String id, String body) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/support-tickets/$id/comments', body: {'body': body});
  }
}

final supportRepositoryProvider = Provider((ref) => SupportRepository(ref));

final ticketsProvider = FutureProvider<List<Ticket>>((ref) async => ref.read(supportRepositoryProvider).list());
final ticketDetailProvider =
    FutureProvider.family<TicketDetail, String>((ref, id) async => ref.read(supportRepositoryProvider).get(id));
