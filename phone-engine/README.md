# Phone Engine

`@reign/phone-engine` is the headless Expo/React Native package extracted from Interpreter mobile main at `2b379705b6478a109d488d40d0f42a0b33aa318c`. It incorporates the Android ringing, Contacts refresh and translated-audio isolation from [Interpreter PR #24](https://github.com/reignsystemsai/interpreter-mobile/pull/24) at `11ed88fea66b001e0a6589c18592a593056de80c`. It runs in an Expo development or production build with LiveKit and the native dependencies in its package manifest.

- Call `configurePhoneEngine` once with a unique `appId` and the shared phone backend settings, then call `initializePhoneMedia` at the native entry point.
- Use `requestPhoneRegistrationCode`, `confirmPhoneRegistration` and `getLocalCallableIdentity` for the verified number and calling profile.
- Mount `usePhoneCalls(profile, onError)` once with a stable error callback. It owns incoming subscriptions and binds the in-call translation handoff.
- Use `useKeypad` and `CallService.createCall(number, label, 'audio' | 'video')` for dialing. Call state exposes the local and remote video tracks. `TranslatorCallService` handles translated calls. `ClassicTranslationSwitch` exposes offer, accept, decline and cancel for switching an active classic call to translation.
- Wrap the UI with `ContactsProvider`. `useContacts` reads the permitted device contacts locally. `useCallHistory` returns per-app, per-account local recents.
- `registerIncomingCallPush` registers the authenticated device for incoming calls. Phone Starter supplies the Android native FCM/full-screen adapter. iOS currently uses ordinary Expo/APNs notification actions. OS-level iOS calling requires PushKit and CallKit provisioning.

## Package and sync

Run `npm ci`, `npm run typecheck` and `npm pack`. The starter vendors the resulting tarball so a private GitHub template can install on EAS without a private npm registry or GitHub token.

When the Android ringing, contacts and echo work merges into Interpreter main, compare that revision against the recorded source SHA. Port the relevant service changes into an engine PR and the native Android changes into a starter PR. Keep the verified-user checks, app scope and headless API. Use a new package version, refresh the starter and Helux tarballs and lockfiles in PRs, and record both Interpreter source SHAs. Run the physical-device verification in [BACKEND-PLAN.md](BACKEND-PLAN.md) before treating the port as released.
