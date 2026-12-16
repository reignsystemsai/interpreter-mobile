module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON || config.android.googleServicesFile,
  },
  extra: {
      ...config.extra,
      livekitUrl: process.env.LIVEKIT_URL || '',
  },
});
