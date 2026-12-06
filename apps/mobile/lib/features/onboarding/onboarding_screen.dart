import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../org/org_providers.dart';

/// Shown to a signed-in user with no active membership: accept an invitation token.
class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});
  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  final _token = TextEditingController();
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
      await acceptInvitation(ref, _token.text.trim());
      // onboardingProvider invalidated → router redirect sends the user home.
    } catch (e) {
      setState(() => _error = 'Could not accept invitation: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final onboarding = ref.watch(onboardingProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Welcome')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const SizedBox(height: 8),
          const Center(child: BrandLogo(size: 52)),
          const SizedBox(height: 24),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('Join your organization', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 6),
                  const Text("You're signed in but not yet part of an organization. Enter the invitation token your admin sent you.",
                      style: TextStyle(color: BrandColors.textMuted)),
                  const SizedBox(height: 14),
                  onboarding.when(
                    data: (s) => InlineBanner(
                      message: s.invitations.isEmpty
                          ? 'No pending invitations found for your email yet.'
                          : '${s.invitations.length} pending invitation(s) for your email.',
                      kind: s.invitations.isEmpty ? BannerKind.info : BannerKind.success,
                    ),
                    loading: () => const LinearProgressIndicator(),
                    error: (e, _) => InlineBanner(message: '$e', kind: BannerKind.error),
                  ),
                  const SizedBox(height: 16),
                  TextField(controller: _token, decoration: const InputDecoration(labelText: 'Invitation token', prefixIcon: Icon(Icons.vpn_key_outlined))),
                  if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: InlineBanner(message: _error!, kind: BannerKind.error)),
                  const SizedBox(height: 18),
                  FilledButton(onPressed: _busy ? null : _accept, child: Text(_busy ? 'Accepting…' : 'Accept invitation')),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
