# Helux

Helux is the first phone app created from the Phone Starter and integrates `@reign/phone-engine`.

Edit **`src/ui/`** for Helux screens. The placeholder entry is `src/ui/PhoneScreen.tsx`. `App.tsx` and `index.ts` initialize the engine. `native/` supplies Android's system incoming-call presentation.

Run `npm ci`, then `npm run android` or `npm run ios` for a local development build. `phone.config.js` defines Helux's app ID (`helux`), package IDs (`ai.reign.helux`), Expo project and colors. Helux uses its own Expo project under `www.interpreter.ai` and the shared calling backend. Use `.env.example` for local overrides and the Android Firebase client file. The Firebase Android app package must be `ai.reign.helux`.

Build from this directory with `eas build --platform ios --profile production` for TestFlight and `eas build --platform android --profile android-apk` for a sideloadable APK. Both profiles subscribe to Helux's `production` update channel. Android background ringing requires Helux Firebase credentials and push delivery configuration.

The official Helux icon and its Android foreground derivative are in `assets/`. Expo uses the original artwork for the iOS icon and splash, with a dark navy Android adaptive icon background.

Use the existing engine provider and hooks when replacing the screens. The package tarball is a snapshot of the reviewed engine code. Update it alongside the lockfile when pulling in a later engine version.
