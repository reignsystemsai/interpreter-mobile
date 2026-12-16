# Helux

Helux is the first phone app created from the Phone Starter and integrates `@reign/phone-engine`.

Edit **`src/ui/`** for Helux screens. The placeholder entry is `src/ui/PhoneScreen.tsx`. `App.tsx` and `index.ts` initialize the engine. `native/` supplies Android's system incoming-call presentation.

Run `npm ci`, then `npm run android` or `npm run ios` for a local development build. `phone.config.js` defines Helux's app ID (`helux`), package IDs (`ai.reign.helux`), Expo project and colors. Its Expo project ID and backend settings are intentionally empty until Helux is enrolled. Use `.env.example` to configure the approved tenant backend and Android Firebase client file.

The official Helux icon and its Android foreground derivative are in `assets/`. Expo uses the original artwork for the iOS icon and splash, with a dark navy Android adaptive icon background.

Use the existing engine provider and hooks when replacing the screens. The package tarball is a snapshot of the reviewed engine code. Update it alongside the lockfile when pulling in a later engine version.
