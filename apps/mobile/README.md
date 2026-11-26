# apps/mobile — BuildCraft Flutter app (reserved)

**Status: not started (directory reserved).** Phase 1 will scaffold the Flutter
foundation here: single adaptive, role-based app.

Planned stack (ADR-0001): Flutter + Dart, Riverpod, GoRouter, Dio, Freezed,
Drift + SQLite (encrypted) for offline, platform secure storage, FCM/APNs,
camera/location/biometrics, ARB localization. Feature-first layering
(presentation / domain / data); repositories as the single data source (no API
calls from widgets).

Do not add fake screens here — every screen ships with real backend, permission
checks, states, and tests (spec §23).
