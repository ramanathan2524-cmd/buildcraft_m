import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../core/env.dart';
import '../core/supabase_client.dart';
import '../features/auth/login_screen.dart';
import '../features/onboarding/onboarding_screen.dart';
import '../features/home/home_screen.dart';
import '../features/attendance/attendance_screen.dart';
import '../features/tasks/tasks_screen.dart';
import '../features/safety/safety_screen.dart';
import '../features/org/org_providers.dart';

/// Re-runs GoRouter redirects whenever the auth state changes.
class _AuthRefresh extends ChangeNotifier {
  _AuthRefresh() {
    if (Env.configured) {
      _sub = supabase.auth.onAuthStateChange.listen((_) => notifyListeners());
    }
  }
  StreamSubscription<dynamic>? _sub;
  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }
}

final goRouterProvider = Provider<GoRouter>((ref) {
  final refresh = _AuthRefresh();
  ref.onDispose(refresh.dispose);

  return GoRouter(
    initialLocation: '/',
    refreshListenable: refresh,
    redirect: (context, state) {
      final loc = state.matchedLocation;
      final signedIn = Env.configured && supabase.auth.currentSession != null;
      if (!signedIn) return loc == '/login' ? null : '/login';

      final onboarding = ref.read(onboardingProvider).valueOrNull;
      final needsOnboarding = onboarding?.needsOnboarding ?? false;
      if (needsOnboarding) return loc == '/onboarding' ? null : '/onboarding';
      if (loc == '/login' || loc == '/onboarding') return '/';
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
      GoRoute(path: '/onboarding', builder: (_, __) => const OnboardingScreen()),
      GoRoute(path: '/', builder: (_, __) => const HomeScreen()),
      GoRoute(path: '/attendance', builder: (_, __) => const AttendanceScreen()),
      GoRoute(path: '/tasks', builder: (_, __) => const TasksScreen()),
      GoRoute(path: '/safety', builder: (_, __) => const SafetyScreen()),
    ],
  );
});
