# BuildCraft mobile

See [Users and roles](../../docs/USERS_AND_ROLES.md) for mobile previews, onboarding, project invitations and the access matrix.

## Run locally

Use Flutter 3.47.5 and a configured API. Set SUPABASE_URL, SUPABASE_ANON_KEY and API_BASE_URL in your shell using the public client settings from [Setup](../../SETUP.md). Use a server address reachable by the phone. The client adds /api/v1 to API_BASE_URL.

```bash
cd apps/mobile
flutter pub get
flutter analyze
flutter test
flutter run \
  --dart-define=SUPABASE_URL="${SUPABASE_URL:?Set the Supabase project URL}" \
  --dart-define=SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:?Set the public client key}" \
  --dart-define=API_BASE_URL="${API_BASE_URL:?Set the API origin}"
```

For a UI-only walkthrough use `flutter run --dart-define=PREVIEW=true`. This bypasses sign-in and lists the available tools. Records still require a server. Never distribute preview builds to production users.

## Upgrade and test

1. Sync queued actions in the old build before upgrading. Older queue records lack an account identifier. New builds keep a separate secure queue per user and firm.
2. Verify client project assignments, apply migration 0081 and deploy the API with GET /organizations/active/permissions before installing the updated app.
3. Sign in with a test account on a real device. Check the role, create or select a project and verify the tool list. Test sign-out and switching accounts on a shared device.
4. Check attendance with location granted, denied and disabled. Verify that an exception records a reason. The app requests a single position on check-in. Site geofence evaluation also needs a site ID, which the project picker does not supply.
5. Use a dedicated signing configuration and production endpoints for release. The Android project currently uses debug signing. Live device and store verification are pending.
