// Edit this file when creating a phone from the template.
module.exports = {
  name: 'Phone Starter',
  slug: 'phone-starter',
  appId: 'phone-starter',
  bundleId: 'ai.reign.phonestarter',
  androidPackage: 'ai.reign.phonestarter',
  expo: { owner: 'reignai', projectId: '' },
  colors: { background: '#FFFFFF', text: '#151515', accent: '#A31B2B' },
  apiBaseUrl: process.env.EXPO_PUBLIC_PHONE_API_URL || '',
  supabaseUrl: process.env.EXPO_PUBLIC_PHONE_SUPABASE_URL || '',
  supabasePublishableKey: process.env.EXPO_PUBLIC_PHONE_SUPABASE_PUBLISHABLE_KEY || '',
  androidGoogleServicesFile: process.env.PHONE_ANDROID_GOOGLE_SERVICES_FILE || '',
};
