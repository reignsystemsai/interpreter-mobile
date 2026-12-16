import { configurePhoneEngine, ContactsProvider } from '@reign/phone-engine';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PhoneScreen } from './src/ui/PhoneScreen';
import phone from './phone.config';

configurePhoneEngine({
  appId: phone.appId,
  apiBaseUrl: phone.apiBaseUrl,
  supabaseUrl: phone.supabaseUrl,
  supabasePublishableKey: phone.supabasePublishableKey,
  expoProjectId: phone.expo.projectId,
});

export default function App() {
  return <SafeAreaProvider><ContactsProvider><PhoneScreen /></ContactsProvider></SafeAreaProvider>;
}
