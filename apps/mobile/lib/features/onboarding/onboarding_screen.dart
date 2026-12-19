import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../org/org_providers.dart';
import '../auth/auth_providers.dart';
import '../../core/api_client.dart';

/// Shown to a signed-in user with no active membership: accept an invitation token.
class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});
  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  final _token = TextEditingController();
  bool _create = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _token.dispose();
    super.dispose();
  }

  Future<void> _accept() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final value = _token.text.trim();
      if (value.length < 2) {
        throw const FormatException('Enter a name or invitation token.');
      }
      if (_create) {
        await ref.read(apiClientProvider).post<Map<String, dynamic>>(
            '/onboarding/organizations',
            body: {'name': value});
        if (mounted) ref.invalidate(onboardingProvider);
      } else {
        await acceptInvitation(ref, value);
      }
      // onboardingProvider invalidated → router redirect sends the user home.
    } catch (e) {
      if (mounted) {
        setState(() => _error = e is FormatException
            ? e.message
            : _create
                ? 'Could not create the firm. Check its name and try again.'
                : 'Check your invitation token and signed-in email.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final onboarding = ref.watch(onboardingProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Workspace', title: Text('Welcome')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const SizedBox(height: 8),
          const Center(child: FittedBox(fit: BoxFit.scaleDown, child: BrandLogo(size: 52))),
          const SizedBox(height: 24),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(_create ? 'Create your firm' : 'Join your organization',
                      style: const TextStyle(
                          fontSize: 18, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 6),
                  Text(
                      _create
                          ? "Start on the free plan as the organization owner."
                          : "You're signed in but not yet part of an organization. Enter the invitation token your admin sent you.",
                      style: const TextStyle(color: BrandColors.textMuted)),
                  const SizedBox(height: 14),
                  if (!_create)
                    onboarding.when(
                      data: (s) => InlineBanner(
                        message: s.invitations.isEmpty
                            ? 'No pending invitations found for your email yet.'
                            : '${s.invitations.length} pending invitation(s) for your email.',
                        kind: s.invitations.isEmpty
                            ? BannerKind.info
                            : BannerKind.success,
                      ),
                      loading: () => const LinearProgressIndicator(),
                      error: (e, _) =>
                          InlineBanner(message: '$e', kind: BannerKind.error),
                    ),
                  const SizedBox(height: 16),
                  TextField(
                      controller: _token,
                      maxLength: _create ? 120 : null,
                      decoration: InputDecoration(
                          labelText: _create ? 'Firm name' : 'Invitation token',
                          prefixIcon: Icon(_create
                              ? Icons.business
                              : Icons.vpn_key_outlined))),
                  if (_error != null)
                    Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: InlineBanner(
                            message: _error!, kind: BannerKind.error)),
                  const SizedBox(height: 18),
                  FilledButton(
                      onPressed: _busy ? null : _accept,
                      child: Text(_busy
                          ? 'Please wait…'
                          : _create
                              ? 'Create firm'
                              : 'Accept invitation')),
                  TextButton(
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                                _create = !_create;
                                _token.clear();
                                _error = null;
                              }),
                      child: Text(
                          _create ? 'Use an invitation' : 'Start a new firm')),
                  TextButton(
                      onPressed: _busy
                          ? null
                          : () => ref.read(authControllerProvider).signOut(),
                      child: const Text('Sign out')),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
