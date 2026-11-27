import 'package:flutter_riverpod/flutter_riverpod.dart';

/// The currently selected organization id (set after onboarding resolves the
/// user's memberships). Kept dependency-free so the ApiClient can read it
/// without creating an import cycle.
final activeOrgIdProvider = StateProvider<String?>((ref) => null);

class Membership {
  Membership({required this.orgId, required this.primaryRole});
  final String orgId;
  final String primaryRole;

  factory Membership.fromJson(Map<String, dynamic> j) =>
      Membership(orgId: j['org_id'] as String, primaryRole: (j['primary_role'] ?? 'member') as String);
}
