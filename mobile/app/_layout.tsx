import 'react-native-reanimated';

import { registerGlobals } from '@livekit/react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { initializeAndroidCallNotifications } from '../src/features/calling/AndroidCallNotifications';
import { CallOverlay } from '../src/features/calling/CallOverlay';
import { CallingSetup } from '../src/features/calling/CallingSetup';
import { isCallableIdentityRegistered } from '../src/features/calling/CallableIdentity';
import { ContactsProvider } from '../src/features/contacts/ContactsProvider';
import { LanguagePreferencesProvider } from '../src/features/languages/LanguagePreferencesProvider';
import { ApplyAvailableUpdate } from '../src/components/ApplyAvailableUpdate';

registerGlobals({ autoConfigureAudioSession: false });

export default function RootLayout() {
  const [registration, setRegistration] = useState<'checking' | 'required' | 'ready' | 'unavailable'>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    void initializeAndroidCallNotifications();
  }, []);

  useEffect(() => {
    let active = true;
    const request = new AbortController();
    const timeout = setTimeout(() => {
      if (active) setRegistration('unavailable');
      request.abort();
    }, 10_000);

    void isCallableIdentityRegistered(request.signal)
      .then((registered) => {
        if (active && !request.signal.aborted) setRegistration(registered ? 'ready' : 'required');
      })
      .catch(() => {
        if (active) setRegistration('unavailable');
      })
      .finally(() => clearTimeout(timeout));

    return () => {
      active = false;
      clearTimeout(timeout);
      request.abort();
    };
  }, [attempt]);

  return (
    <View style={styles.root}>
      <ApplyAvailableUpdate />
      <StatusBar backgroundColor="#FFFFFF" style="dark" />
      {registration === 'checking' && (
        <View style={styles.center}>
          <ActivityIndicator accessibilityLabel="Checking registration" color="#075BFF" />
        </View>
      )}
      {registration === 'unavailable' && (
        <View style={styles.center}>
          <Text>Unable to check registration. Check your connection and try again.</Text>
          <Pressable accessibilityRole="button" style={styles.retry} onPress={() => {
            setRegistration('checking');
            setAttempt((previous) => previous + 1);
          }}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      )}
      {registration === 'required' && (
        <CallingSetup onComplete={() => setRegistration('ready')} required visible />
      )}
      {registration === 'ready' && (
        <LanguagePreferencesProvider>
          <ContactsProvider>
            <Stack
              screenOptions={{
                animation: 'none',
                contentStyle: { backgroundColor: '#FFFFFF' },
                headerShown: false,
              }}
            />
            <CallOverlay />
          </ContactsProvider>
        </LanguagePreferencesProvider>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: '#FFFFFF', flex: 1 },
  center: { alignItems: 'center', flex: 1, gap: 12, justifyContent: 'center', padding: 24 },
  retry: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 16 },
  retryText: { color: '#075BFF', fontWeight: '600' },
});
