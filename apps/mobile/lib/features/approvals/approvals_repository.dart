import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

/// A pending approval waiting on the current user (maker-checker inbox).
class ApprovalItem {
  ApprovalItem({
    required this.id,
    required this.workflowKey,
    required this.resourceType,
    required this.resourceId,
    required this.amount,
    required this.version,
  });
  final String id;
  final String workflowKey;
  final String resourceType;
  final String resourceId;
  final String? amount;
  final int version;

  factory ApprovalItem.fromJson(Map<String, dynamic> j) {
    final req = (j['request'] ?? j) as Map<String, dynamic>;
    return ApprovalItem(
      id: req['id'] as String,
      workflowKey: (req['workflow_key'] ?? '') as String,
      resourceType: (req['resource_type'] ?? '') as String,
      resourceId: (req['resource_id'] ?? '') as String,
      amount: req['amount'] as String?,
      version: (req['version'] as num?)?.toInt() ?? 1,
    );
  }
}

class ApprovalsRepository {
  ApprovalsRepository(this._ref);
  final Ref _ref;

  Future<List<ApprovalItem>> inbox() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/approvals/inbox');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(ApprovalItem.fromJson).toList();
  }

  /// action: approve | reject | revise.
  Future<void> act(String id, String action, {String? comment}) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/approvals/requests/$id/act', body: {
      'action': action,
      if (comment != null && comment.isNotEmpty) 'comment': comment,
    });
  }
}

final approvalsRepositoryProvider = Provider((ref) => ApprovalsRepository(ref));

final approvalsInboxProvider = FutureProvider<List<ApprovalItem>>((ref) async {
  return ref.read(approvalsRepositoryProvider).inbox();
});
