// Edit this file when creating a phone from the template.
module.exports = {
  name: 'Helux',
  slug: 'helux',
  appId: 'helux',
  bundleId: 'ai.reign.helux',
  androidPackage: 'ai.reign.helux',
  expo: { owner: 'reignai', projectId: '' },
  artwork: { icon: './assets/H_Blue.png', adaptiveForeground: './assets/H_Blue_Adaptive.png', navy: '#070E21' },
  colors: { background: '#FFFFFF', text: '#151515', accent: '#A31B2B' },
  apiBaseUrl: process.env.EXPO_PUBLIC_PHONE_API_URL || '',
  supabaseUrl: process.env.EXPO_PUBLIC_PHONE_SUPABASE_URL || '',
  supabasePublishableKey: process.env.EXPO_PUBLIC_PHONE_SUPABASE_PUBLISHABLE_KEY || '',
  androidGoogleServicesFile: process.env.PHONE_ANDROID_GOOGLE_SERVICES_FILE || '',
};
