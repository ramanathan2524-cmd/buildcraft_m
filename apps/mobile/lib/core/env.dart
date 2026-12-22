/// Build-time configuration, provided via --dart-define (never hardcode secrets).
/// Example:
///   flutter run \
///     --dart-define=SUPABASE_URL=http://localhost:54321 \
///     --dart-define=SUPABASE_ANON_KEY=<publishable key> \
///     --dart-define=API_BASE_URL=http://localhost:3000
class Env {
  static const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
  static const apiBaseUrl =
      String.fromEnvironment('API_BASE_URL', defaultValue: 'http://localhost:3000');

  /// Background map (MapLibre style URL). OpenFreeMap is free and needs no key.
  static const mapStyleUrl = String.fromEnvironment('MAP_STYLE_URL',
      defaultValue: 'https://tiles.openfreemap.org/styles/liberty');

  static bool get configured => supabaseUrl.isNotEmpty && supabaseAnonKey.isNotEmpty;

  /// Dev-only UI preview: bypasses the auth gate so the screens can be walked
  /// through without a Supabase backend. Pass --dart-define=PREVIEW=true. Off
  /// by default, so a normal build is unaffected. No data loads (there is no
  /// session/API) — screens render their empty/error states.
  static const preview = bool.fromEnvironment('PREVIEW');
}
