import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../../core/env.dart';
import '../../core/supabase_client.dart';

/// Streams Supabase auth state so the router can react to sign-in/out.
final authStateProvider = StreamProvider<AuthState>((ref) {
  if (!Env.configured) return const Stream.empty();
  return supabase.auth.onAuthStateChange;
});

/// Whether a user session currently exists (used by the router redirect).
final isSignedInProvider = Provider<bool>((ref) {
  ref.watch(authStateProvider); // rebuild on changes
  return Env.configured && supabase.auth.currentSession != null;
});

class AuthController {
  AuthController(this._ref);
  final Ref _ref;

  Future<void> signIn(String email, String password) async {
    await supabase.auth.signInWithPassword(email: email, password: password);
    _ref.invalidate(authStateProvider);
  }

  Future<void> signOut() async {
    if (!Env.configured) return; // preview / unconfigured: nothing to sign out of
    await supabase.auth.signOut();
  }
}

final authControllerProvider = Provider<AuthController>((ref) => AuthController(ref));
