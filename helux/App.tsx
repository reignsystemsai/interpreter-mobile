import { configurePhoneEngine, ContactsProvider } from '@reign/phone-engine';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HeluxApp } from './src/ui/HeluxApp';
import phone from './phone.config';

configurePhoneEngine({
  appId: phone.appId,
  apiBaseUrl: phone.apiBaseUrl,
  supabaseUrl: phone.supabaseUrl,
  supabasePublishableKey: phone.supabasePublishableKey,
  expoProjectId: phone.expo.projectId,
});

export default function App() {
  return <SafeAreaProvider><ContactsProvider><HeluxApp /></ContactsProvider></SafeAreaProvider>;
}
