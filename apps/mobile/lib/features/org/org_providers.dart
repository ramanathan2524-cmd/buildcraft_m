import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import 'active_org.dart';
import '../../core/env.dart';

class OnboardingStatus {
  OnboardingStatus(
      {required this.needsOnboarding,
      required this.memberships,
      required this.invitations});
  final bool needsOnboarding;
  final List<Membership> memberships;
  final List<Map<String, dynamic>> invitations;
}

/// Calls GET /onboarding to learn the signed-in user's memberships + pending
/// invitations. Also seeds the active org with the first membership.
final onboardingProvider = FutureProvider<OnboardingStatus>((ref) async {
  final api = ref.read(apiClientProvider);
  final res = await api.get<Map<String, dynamic>>('/onboarding');
  final data = res.data!['data'] as Map<String, dynamic>;
  final memberships =
      ((data['memberships'] as List).cast<Map<String, dynamic>>())
          .map(Membership.fromJson)
          .toList();
  if (memberships.isNotEmpty && ref.read(activeOrgIdProvider) == null) {
    ref.read(activeOrgIdProvider.notifier).state = memberships.first.orgId;
  }
  return OnboardingStatus(
    needsOnboarding: data['needsOnboarding'] as bool,
    memberships: memberships,
    invitations: ((data['invitations'] as List?) ?? const [])
        .cast<Map<String, dynamic>>(),
  );
});

/// The caller's role in the active org (drives adaptive navigation).
final activeRoleProvider = Provider<String?>((ref) {
  final orgId = ref.watch(activeOrgIdProvider);
  final onboarding = ref.watch(onboardingProvider).valueOrNull;
  if (orgId == null || onboarding == null) return null;
  for (final m in onboarding.memberships) {
    if (m.orgId == orgId) return m.primaryRole;
  }
  return null;
});

Future<void> acceptInvitation(WidgetRef ref, String token) async {
  final api = ref.read(apiClientProvider);
  await api
      .post<Map<String, dynamic>>('/onboarding/accept', body: {'token': token});
  if (ref.context.mounted) ref.invalidate(onboardingProvider);
}

/// The API checks access again on each request, including temporary grants.
final permissionsProvider = FutureProvider<Set<String>>((ref) async {
  if (ref.watch(activeOrgIdProvider) == null) return {};
  final result = await ref
      .read(apiClientProvider)
      .get<Map<String, dynamic>>('/organizations/active/permissions');
  return (result.data!['data'] as List).cast<String>().toSet();
});

bool canUse(WidgetRef ref, String permission) =>
    Env.preview ||
    (ref.watch(permissionsProvider).valueOrNull?.contains(permission) ?? false);
