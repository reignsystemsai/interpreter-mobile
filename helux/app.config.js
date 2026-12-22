const phone = require('./phone.config');

if (process.env.EAS_BUILD_PLATFORM === 'android'
  && ['production', 'android-apk', 'android-apk-helux'].includes(process.env.EAS_BUILD_PROFILE)
  && !phone.androidGoogleServicesFile) {
  throw new Error('Set the Helux GOOGLE_SERVICES_JSON file in the EAS production environment.');
}

module.exports = {
  name: phone.name,
  slug: phone.slug,
  owner: phone.expo.owner || undefined,
  scheme: phone.appId,
  version: '1.0.0',
  // Fixed runtime names per phone so free updates always match the installed build.
  runtimeVersion: process.env.HELUX_IOS_REVIEW_RUNTIME || process.env.HELUX_ANDROID_RUNTIME || { policy: 'fingerprint' },
  // Over-the-air updates on for iPhone and Android: small fixes reach both phones without a paid build.
  updates: { url: `https://u.expo.dev/${phone.expo.projectId}` },
  icon: phone.artwork.icon,
  ios: {
    bundleIdentifier: phone.bundleId,
    infoPlist: {
      NSMicrophoneUsageDescription: 'Allow microphone access during calls.',
      NSCameraUsageDescription: 'Allow camera access during video calls.',
      UIBackgroundModes: ['audio', 'remote-notification'],
      LSApplicationQueriesSchemes: ['googlegmail'],
    },
  },
  android: {
    package: phone.androidPackage,
    adaptiveIcon: { foregroundImage: phone.artwork.adaptiveForeground, backgroundColor: phone.artwork.navy },
    googleServicesFile: phone.androidGoogleServicesFile || undefined,
    permissions: ['android.permission.RECORD_AUDIO', 'android.permission.CAMERA',
      'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.POST_NOTIFICATIONS',
      'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.VIBRATE'],
    blockedPermissions: ['android.permission.WRITE_CONTACTS'],
  },
  plugins: [
    'expo-dev-client',
    ['expo-splash-screen', { image: phone.artwork.icon, imageWidth: 220, resizeMode: 'contain', backgroundColor: phone.artwork.navy }],
    'expo-secure-store',
    'expo-audio',
    'expo-asset',
    ['expo-image-picker', {
      photosPermission: 'Allow Helux to choose photos for your profile and contacts.',
      // Never set these to false: on Android that REMOVES the microphone and camera from the whole app.
      cameraPermission: 'Allow camera access during video calls.', microphonePermission: 'Allow the microphone for Helux voice commands and calls.' }],
    ['expo-speech-recognition', {
      microphonePermission: 'Allow the microphone for Helux voice commands.',
      speechRecognitionPermission: 'Allow Helux to recognize voice commands on this device.',
    }],
    ['expo-local-authentication', { faceIDPermission: 'Helux uses Face ID to unlock your contacts.' }],
    ['expo-calendar', { calendarPermission: 'Helux adds dates from your calls to your calendar when you tap Add.' }],
    ['expo-location', { locationWhenInUsePermission: 'Helux uses your location to show the weather on the home screen.' }],
    ['expo-contacts', { contactsPermission: 'Allow access to contacts so you can call them from this app.' }],
    ['expo-notifications', { color: phone.colors.accent }],
    ['@livekit/react-native-expo-plugin', { android: { audioType: 'communication' } }],
    '@config-plugins/react-native-webrtc',
    './native/withIncomingCalls',
    ['./native/withCrashReporter', { app: 'helux' }], // keep in every Android build
  ],
  extra: { ...(phone.expo.projectId ? { eas: { projectId: phone.expo.projectId } } : {}) },
};
