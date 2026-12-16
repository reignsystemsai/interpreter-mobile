const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config }) => {
  const { googleServicesFile: defaultGoogleServicesFile, ...android } = config.android;
  const localConfig = defaultGoogleServicesFile && fs.existsSync(path.resolve(__dirname, defaultGoogleServicesFile));
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (localConfig ? defaultGoogleServicesFile : undefined);

  return {
    ...config,
    android: {
      ...android,
      runtimeVersion: `${config.version}-android-call-service`,
      ...(googleServicesFile ? { googleServicesFile } : {
        permissions: android.permissions.filter((permission) => permission !== 'android.permission.USE_FULL_SCREEN_INTENT'),
      }),
    },
    extra: {
      ...config.extra,
      livekitUrl: process.env.LIVEKIT_URL || '',
    },
  };
};
