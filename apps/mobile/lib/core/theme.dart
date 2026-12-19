import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// BuildCraft brand tokens (mirrors packages/design-tokens/tokens.json).
///
/// The six original names (primary/secondary/accent/bgLight/textPrimary/danger)
/// are preserved; the rest extend the palette so the whole app can share one
/// visual language — surfaces, borders, muted text and semantic status colours.
class BrandColors {
  static const primary = Color(0xFF122D28); // Deep Forest
  static const primaryDark = Color(0xFF0C201C); // header gradient end
  static const secondary = Color(0xFF238674); // Modern Teal
  static const secondaryDark = Color(0xFF1B6E5F);
  static const accent = Color(0xFFF4B65D); // Construction Amber

  static const bgLight = Color(0xFFF4F6F6);
  static const surface = Colors.white;
  static const surfaceMuted = Color(0xFFEDF1F1); // subtle fills (chips, avatars)
  static const border = Color(0xFFE2E8E7);

  static const textPrimary = Color(0xFF17212B);
  static const textMuted = Color(0xFF64726F);

  // Semantic status colours (used by StatusPill and feature screens).
  static const danger = Color(0xFFC0392B);
  static const warning = Color(0xFFB8791B);
  static const success = Color(0xFF1F7A4D);
  static const info = Color(0xFF1F5FA8);
}

/// The signature deep-forest → teal gradient used on the login hero and the
/// home header. One source of truth so branded surfaces stay in step.
const brandGradient = LinearGradient(
  begin: Alignment.topLeft,
  end: Alignment.bottomRight,
  colors: [BrandColors.primary, BrandColors.secondaryDark],
);

ThemeData buildCraftTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: BrandColors.secondary,
    primary: BrandColors.primary,
    secondary: BrandColors.secondary,
    surface: BrandColors.surface,
  ).copyWith(
    onSurface: BrandColors.textPrimary,
    onSurfaceVariant: BrandColors.textMuted,
    error: BrandColors.danger,
    outlineVariant: BrandColors.border,
  );

  final base = ThemeData(useMaterial3: true, colorScheme: scheme);

  // Plus Jakarta Sans — a modern geometric sans — across the app. google_fonts
  // fetches + caches at runtime and falls back to the system font if offline.
  final fontTheme = GoogleFonts.plusJakartaSansTextTheme(base.textTheme)
      .apply(bodyColor: BrandColors.textPrimary, displayColor: BrandColors.textPrimary);

  return base.copyWith(
    scaffoldBackgroundColor: BrandColors.bgLight,
    textTheme: fontTheme.copyWith(
      displaySmall: fontTheme.displaySmall?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.5),
      headlineMedium: fontTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.4),
      headlineSmall: fontTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.3),
      titleLarge: fontTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.2),
      titleMedium: fontTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
      labelLarge: fontTheme.labelLarge?.copyWith(fontWeight: FontWeight.w700, letterSpacing: 0.2),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: BrandColors.primary,
      foregroundColor: Colors.white,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: GoogleFonts.plusJakartaSans(
        color: Colors.white,
        fontSize: 20,
        fontWeight: FontWeight.w800,
        letterSpacing: -0.2,
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: BrandColors.secondary,
        foregroundColor: Colors.white,
        minimumSize: const Size.fromHeight(52), // large touch target
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: BrandColors.primary,
        minimumSize: const Size.fromHeight(50),
        side: const BorderSide(color: BrandColors.border),
        textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: BrandColors.secondary, textStyle: const TextStyle(fontWeight: FontWeight.w700)),
    ),
    cardTheme: CardThemeData(
      color: BrandColors.surface,
      elevation: 6,
      margin: EdgeInsets.zero,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: const BorderSide(color: BrandColors.border),
      ),
      shadowColor: BrandColors.primary.withValues(alpha: 0.12),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: BrandColors.surfaceMuted,
      side: BorderSide.none,
      labelStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: BrandColors.textPrimary),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
    ),
    listTileTheme: const ListTileThemeData(
      iconColor: BrandColors.secondary,
      titleTextStyle: TextStyle(color: BrandColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w700),
      subtitleTextStyle: TextStyle(color: BrandColors.textMuted, fontSize: 13),
    ),
    dividerTheme: const DividerThemeData(color: BrandColors.border, thickness: 1, space: 1),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: BrandColors.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      labelStyle: const TextStyle(color: BrandColors.textMuted),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: BrandColors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: BrandColors.secondary, width: 2),
      ),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: BrandColors.textPrimary,
      contentTextStyle: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: BrandColors.secondary,
      foregroundColor: Colors.white,
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: BrandColors.secondary),
  );
}
