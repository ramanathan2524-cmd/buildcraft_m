import 'package:flutter/material.dart';

/// BuildCraft brand tokens (mirrors packages/design-tokens/tokens.json).
class BrandColors {
  static const primary = Color(0xFF122D28); // Deep Forest
  static const secondary = Color(0xFF238674); // Modern Teal
  static const accent = Color(0xFFF4B65D); // Construction Amber
  static const bgLight = Color(0xFFF5F7F8);
  static const textPrimary = Color(0xFF17212B);
  static const danger = Color(0xFFC0392B);
}

ThemeData buildCraftTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: BrandColors.secondary,
    primary: BrandColors.primary,
    secondary: BrandColors.secondary,
    surface: Colors.white,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: BrandColors.bgLight,
    // Manrope/Inter would be bundled as fonts in a later pass; system font for now.
    appBarTheme: const AppBarTheme(
      backgroundColor: BrandColors.primary,
      foregroundColor: Colors.white,
      elevation: 0,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: BrandColors.secondary,
        minimumSize: const Size.fromHeight(52), // large touch target
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 1,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
      filled: true,
      fillColor: Colors.white,
    ),
  );
}
