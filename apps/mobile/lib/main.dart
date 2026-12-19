import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'app.dart';
import 'core/supabase_client.dart';
import 'core/env.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initSupabase();
  if (!Env.configured || Env.preview) {
    runApp(const ProviderScope(child: BuildCraftApp()));
    return;
  }
  // Discard all cached project data when the signed-in account changes.
  runApp(StreamBuilder<String?>(
    initialData: supabase.auth.currentUser?.id,
    stream: supabase.auth.onAuthStateChange.map((e) => e.session?.user.id).distinct(),
    builder: (_, snapshot) => ProviderScope(
      key: ValueKey(snapshot.data), child: const BuildCraftApp(),
    ),
  ));
}
