# apps/mobile — BuildCraft Flutter app

**Status: scaffolded and verified (static + build).** Against Flutter 3.47.5:
`flutter pub get`, `flutter analyze` (**0 issues**), `flutter test` (passing), and a
**`flutter build web --release` that compiles successfully**. Native platform
folders (`android/`, `ios/`, `web/`) are generated. **Not yet run on a device/
simulator with a live Supabase/API** — that's the remaining verification step.

## What's here

A single, adaptive, role-based app (spec §3) wired to the proven `/api/v1`:

- **Stack:** Flutter + Riverpod (state/DI), GoRouter (guarded nav), Dio
  (networking), `supabase_flutter` (auth), `flutter_secure_storage`.
- **Core:** `lib/core/` — env (`--dart-define`), theme (brand tokens), Supabase
  init, `ApiClient` (attaches the Supabase token + `X-Org-Id` to every request).
- **Auth + onboarding:** email/password sign-in; a no-membership user lands on
  onboarding to accept an invitation token (hits `/onboarding` + `/onboarding/accept`).
- **Role-adaptive home:** workers get a simplified 3-action layout; other roles
  get the fuller list.
- **Feature slices** (presentation + repository):
  - Attendance — check-in / check-out (`/attendance/*`), no-GPS exception path.
  - My Tasks — assigned tasks + status transitions (`/tasks/me`, `PATCH /tasks/:id`).
  - Safety — report incident/near-miss/hazard + emergency contacts (`/safety/*`).

Repositories are the single data source; UI widgets never call the API directly.

## Run (on a machine with Flutter)

```bash
cd apps/mobile
flutter pub get
flutter analyze        # ✅ 0 issues
flutter test           # ✅ passing
flutter build web --release   # ✅ compiles (platform folders already generated)
flutter run \
  --dart-define=SUPABASE_URL=http://localhost:54321 \
  --dart-define=SUPABASE_ANON_KEY=<publishable key> \
  --dart-define=API_BASE_URL=http://localhost:3000
```

## Not yet (next passes)

Run-on-device verification (after `flutter create .`), GPS capture (geolocator),
camera/photo upload via the media reserve→finalize pipeline, offline Drift queue +
sync, FCM/APNs push, ARB localization, biometrics, and the remaining role
dashboards. See `docs/phases/`.

> No secrets live in this app. Public client keys are not authorization controls —
> the API + RLS enforce access.
