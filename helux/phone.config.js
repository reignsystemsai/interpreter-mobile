module.exports = {
  name: 'Helux',
  slug: 'helux',
  appId: 'helux',
  bundleId: 'ai.reign.helux',
  androidPackage: 'ai.reign.helux',
  expo: { owner: 'www.interpreter.ai', projectId: 'a501def7-fb94-491d-85d0-465cbc4434b8' },
  artwork: { icon: './assets/H_Blue.png', adaptiveForeground: './assets/H_Blue_Adaptive.png', navy: '#070E21' },
  colors: { background: '#FFFFFF', text: '#151515', accent: '#A31B2B' },
  apiBaseUrl: process.env.EXPO_PUBLIC_PHONE_API_URL || 'https://interpreter-api-fycw.onrender.com',
  supabaseUrl: process.env.EXPO_PUBLIC_PHONE_SUPABASE_URL || 'https://dgiwbhgxjqisroilttok.supabase.co',
  supabasePublishableKey: process.env.EXPO_PUBLIC_PHONE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_MGU7JDQk3UV3rtjQ9x_Oag_yAS4QJex',
  androidGoogleServicesFile: process.env.GOOGLE_SERVICES_JSON || process.env.PHONE_ANDROID_GOOGLE_SERVICES_FILE || '',
};
