import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/theme.dart';
import 'router/app_router.dart';

class BuildCraftApp extends ConsumerWidget {
  const BuildCraftApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(goRouterProvider);
    return MaterialApp.router(
      title: 'BuildCraft',
      debugShowCheckedModeBanner: false,
      theme: buildCraftTheme(),
      routerConfig: router,
    );
  }
}
