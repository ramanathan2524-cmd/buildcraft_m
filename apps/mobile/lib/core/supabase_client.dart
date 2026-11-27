import 'package:supabase_flutter/supabase_flutter.dart';
import 'env.dart';

/// Initializes Supabase Auth. Tokens are persisted by supabase_flutter using the
/// platform secure store; we never store privileged keys in the app.
Future<void> initSupabase() async {
  if (!Env.configured) return; // allow the app to boot and show a config notice
  await Supabase.initialize(
    url: Env.supabaseUrl,
    publishableKey: Env.supabaseAnonKey,
  );
}

SupabaseClient get supabase => Supabase.instance.client;
