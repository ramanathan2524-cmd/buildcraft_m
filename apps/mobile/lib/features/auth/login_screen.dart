import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/env.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'auth_providers.dart';
import '../../core/ui/studio_art.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});
  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  bool _obscure = true;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!Env.configured || _busy) return;
    if (!_email.text.contains('@') || _password.text.isEmpty) {
      setState(() => _error = 'Enter your email address and password.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(authControllerProvider)
          .signIn(_email.text.trim(), _password.text);
      // Router redirect handles navigation on auth state change.
    } catch (e) {
      if (mounted) {
        setState(() => _error =
            'Unable to sign in. Check your email, password and connection.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Container(
        color: BrandColors.primary,
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 440),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // Branded hero.
                    const BrandLogo(size: 44, onDark: true),
                    const SizedBox(height: 18),
                    const Row(children: [
                      Expanded(
                          child: Text('From studio\nto site.',
                              style: TextStyle(
                                  fontSize: 31,
                                  height: 1.14,
                                  letterSpacing: -1,
                                  color: Colors.white,
                                  fontWeight: FontWeight.w800))),
                      SizedBox(
                          width: 119,
                          height: 116,
                          child: CustomPaint(painter: StudioArt())),
                    ]),
                    // Sign-in card.
                    Container(
                      padding: const EdgeInsets.all(24),
                      decoration: BoxDecoration(
                        color: BrandColors.surface,
                        borderRadius: BorderRadius.circular(24),
                        boxShadow: [
                          BoxShadow(
                              color: Colors.black.withValues(alpha: 0.18),
                              blurRadius: 30,
                              offset: const Offset(0, 12))
                        ],
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Text('Welcome back',
                              style: TextStyle(
                                  fontSize: 22,
                                  fontWeight: FontWeight.w800,
                                  color: BrandColors.textPrimary)),
                          const SizedBox(height: 4),
                          const Text('Sign in to your site workspace',
                              style: TextStyle(color: BrandColors.textMuted)),
                          const SizedBox(height: 24),
                          if (!Env.configured)
                            Container(
                              margin: const EdgeInsets.only(bottom: 16),
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color:
                                    BrandColors.warning.withValues(alpha: 0.10),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: const Row(
                                children: [
                                  Icon(Icons.info_outline,
                                      size: 18, color: BrandColors.warning),
                                  SizedBox(width: 10),
                                  Expanded(
                                    child: Text(
                                        'This build is offline. Ask your administrator for a connected build.',
                                        style: TextStyle(
                                            color: BrandColors.warning,
                                            fontSize: 12,
                                            fontWeight: FontWeight.w600)),
                                  ),
                                ],
                              ),
                            ),
                          TextField(
                            controller: _email,
                            autofillHints: const [AutofillHints.username],
                            keyboardType: TextInputType.emailAddress,
                            textInputAction: TextInputAction.next,
                            decoration: const InputDecoration(
                                labelText: 'Email',
                                prefixIcon: Icon(Icons.mail_outline)),
                          ),
                          const SizedBox(height: 14),
                          TextField(
                            controller: _password,
                            autofillHints: const [AutofillHints.password],
                            obscureText: _obscure,
                            textInputAction: TextInputAction.done,
                            onSubmitted: (_) => _busy ? null : _submit(),
                            decoration: InputDecoration(
                              labelText: 'Password',
                              prefixIcon: const Icon(Icons.lock_outline),
                              suffixIcon: IconButton(
                                icon: Icon(_obscure
                                    ? Icons.visibility_outlined
                                    : Icons.visibility_off_outlined),
                                onPressed: () =>
                                    setState(() => _obscure = !_obscure),
                              ),
                            ),
                          ),
                          if (_error != null)
                            Padding(
                              padding: const EdgeInsets.only(top: 14),
                              child: Row(
                                children: [
                                  const Icon(Icons.error_outline,
                                      size: 18, color: BrandColors.danger),
                                  const SizedBox(width: 8),
                                  Expanded(
                                      child: Text(_error!,
                                          style: const TextStyle(
                                              color: BrandColors.danger,
                                              fontWeight: FontWeight.w600))),
                                ],
                              ),
                            ),
                          const SizedBox(height: 22),
                          FilledButton(
                            onPressed:
                                _busy || !Env.configured ? null : _submit,
                            child: _busy
                                ? const SizedBox(
                                    width: 22,
                                    height: 22,
                                    child: CircularProgressIndicator(
                                        strokeWidth: 2.5, color: Colors.white))
                                : const Text('Sign in'),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Center(
                      child: Text(
                          'Use the email linked to your firm or invitation.',
                          style: TextStyle(
                              color: Colors.white60,
                              fontSize: 12,
                              fontWeight: FontWeight.w500)),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
