import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: ListView(
          children: [
            const Text('You are signed in but not yet part of an organization.'),
            const SizedBox(height: 8),
            onboarding.when(
              data: (s) => Text('${s.invitations.length} pending invitation(s) for your email.',
                  style: const TextStyle(color: Colors.black54)),
              loading: () => const LinearProgressIndicator(),
              error: (e, _) => Text('$e', style: const TextStyle(color: Colors.red)),
            ),
            const SizedBox(height: 20),
            TextField(controller: _token, decoration: const InputDecoration(labelText: 'Invitation token')),
            if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: const TextStyle(color: Colors.red))),
            const SizedBox(height: 16),
            FilledButton(onPressed: _busy ? null : _accept, child: Text(_busy ? 'Accepting…' : 'Accept invitation')),
          ],
        ),
      ),
    );
  }
}
