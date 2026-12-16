# Phone Starter

1. Select **Use this template** in GitHub and create a private repo.
2. Edit `phone.config.js` with the app name, app ID, iOS bundle ID, Android package, Expo owner/project UUID and colors. Register the same app ID with the shared phone backend when it becomes available.
3. Copy `.env.example` to `.env` and add the approved shared API URL and Supabase public config. For Android ringing, add the Firebase client config for this exact Android package, set `PHONE_ANDROID_GOOGLE_SERVICES_FILE` and provision matching server FCM credentials. Configure APNs/Expo push for iOS notifications. Keep all server credentials outside the app.
4. Run `npm ci` then `npm run android` or `npm run ios` for a development build. The placeholder opens without backend values. Phone registration and device calls require an enrolled app and a live tenant-aware backend.
5. Edit **`src/ui/`** for the app’s screens. The entry point and `App.tsx` wire the engine. The vendored tarball supplies `@reign/phone-engine`. Upgrade it from a reviewed engine release and commit the matching npm lockfile.

`native/` contains the Android OS incoming-call presentation. Enable incoming push on a physical device and allow the Android full-screen permission if prompted. For the backend contract and rollout plan see [Phone Engine](https://github.com/reignsystemsai/interpreter-mobile/tree/helux/phone-engine/phone-engine).
