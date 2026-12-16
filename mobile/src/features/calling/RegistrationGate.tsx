import { useEffect, useState, type PropsWithChildren } from 'react';
import * as SecureStore from 'expo-secure-store';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import {
  getDeviceId,
  getRegisteredPhoneNumber,
  lookupDeviceByPhone,
  normalizeE164,
  registerDeviceInstallation,
} from '../../services/deviceRegistration';

type RegistrationState = 'checking' | 'required' | 'ready' | 'unavailable';

export function RegistrationGate({ children }: PropsWithChildren) {
  const [state, setState] = useState<RegistrationState>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(() => {
      request.abort();
      setState('unavailable');
    }, 10_000);

    async function checkRegistration() {
      const phoneNumber = await getRegisteredPhoneNumber();
      if (request.signal.aborted) return;
      if (!phoneNumber) {
        setState('required');
        return;
      }

      const deviceId = await getDeviceId();
      const result = await lookupDeviceByPhone(phoneNumber, undefined, request.signal);
      if (!request.signal.aborted) {
        setState(result.found && result.deviceId === deviceId ? 'ready' : 'required');
      }
    }

    void checkRegistration()
      .catch(() => {
        if (!request.signal.aborted) setState('unavailable');
      })
      .finally(() => clearTimeout(timeout));

    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [attempt]);

  if (state === 'ready') return <>{children}</>;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.page}>
        {state === 'required' ? (
          <RegistrationForm onComplete={() => setState('ready')} />
        ) : (
          <View style={styles.center}>
            {state === 'checking' ? (
              <ActivityIndicator accessibilityLabel="Checking registration" color="#075BFF" />
            ) : (
              <>
                <Text>Unable to check registration. Check your connection and try again.</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.button}
                  onPress={() => {
                    setState('checking');
                    setAttempt((previous) => previous + 1);
                  }}
                >
                  <Text style={styles.buttonText}>Try again</Text>
                </Pressable>
              </>
            )}
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function RegistrationForm({ onComplete }: { onComplete: () => void }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    const first = firstName.trim();
    const last = lastName.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const phoneNumber = normalizeE164(phone);
    if (!first || !last || !phoneNumber || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Enter your first and last name, a valid phone number, and a valid email.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      // SpeakTele routes calls by phone and retains contact details on the device.
      await SecureStore.setItemAsync('speaktele.registration_profile', JSON.stringify({
        firstName: first,
        lastName: last,
        email: normalizedEmail,
      }));
      await registerDeviceInstallation(phoneNumber);
      onComplete();
    } catch {
      setError('Unable to save registration. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.page}>
      <ScrollView contentContainerStyle={styles.center} keyboardShouldPersistTaps="handled">
        <View style={styles.form}>
          <Text accessibilityRole="header" style={styles.title}>Register for SpeakTele</Text>
          <TextInput accessibilityLabel="First name" autoCapitalize="words" maxLength={100} onChangeText={setFirstName} placeholder="First name" style={styles.input} value={firstName} />
          <TextInput accessibilityLabel="Last name" autoCapitalize="words" maxLength={100} onChangeText={setLastName} placeholder="Last name" style={styles.input} value={lastName} />
          <TextInput accessibilityLabel="Phone" keyboardType="phone-pad" onChangeText={setPhone} placeholder="Phone with country code" style={styles.input} value={phone} />
          <TextInput accessibilityLabel="Email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={254} onChangeText={setEmail} placeholder="Email" style={styles.input} value={email} />
          {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void submit()} style={styles.button}>
            <Text style={styles.buttonText}>{busy ? 'Saving…' : 'Continue'}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: '#FFFFFF', flex: 1 },
  center: { alignItems: 'center', flexGrow: 1, gap: 12, justifyContent: 'center', padding: 24 },
  form: { gap: 12, maxWidth: 420, width: '100%' },
  title: { color: '#101828', fontSize: 22, fontWeight: '700', marginBottom: 8 },
  input: { borderColor: '#D0D5DD', borderRadius: 12, borderWidth: 1, color: '#101828', minHeight: 48, paddingHorizontal: 12 },
  button: { alignItems: 'center', backgroundColor: '#075BFF', borderRadius: 12, justifyContent: 'center', minHeight: 48, paddingHorizontal: 16 },
  buttonText: { color: '#FFFFFF', fontWeight: '600' },
  error: { color: '#B42318' },
});
