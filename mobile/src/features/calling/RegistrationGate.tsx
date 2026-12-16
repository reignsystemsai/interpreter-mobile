import { useEffect, useState, type PropsWithChildren } from 'react';
import { getLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import { isSupportedCountry, type CountryCode } from 'libphonenumber-js/max';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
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
  DeviceRegistrationConflict,
  getDeviceId,
  getRegisteredPhoneNumber,
  lookupDeviceByPhone,
  registerDeviceInstallation,
} from '../../services/deviceRegistration';
import { phoneCountries, validateNationalPhone } from './phoneCountries';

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
      const result = await lookupDeviceByPhone(phoneNumber, undefined, request.signal, deviceId);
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

export function RegistrationForm({ currentPhone, onComplete, onCancel }: {
  currentPhone?: string | null;
  onComplete: () => void;
  onCancel?: () => void;
}) {
  const editingPhone = Boolean(onCancel);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [country, setCountry] = useState<CountryCode>(() => {
    const region = getLocales()[0]?.regionCode;
    return region && isSupportedCountry(region) ? region : 'US';
  });
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selectedCountry = phoneCountries.find(({ code }) => code === country)!;
  const phoneNumber = validateNationalPhone(phone, country);
  const phoneError = phoneNumber ? '' : phone
    ? `Enter a valid phone number for ${selectedCountry.name}.`
    : 'Enter your national number, including the area code if applicable.';
  const continueDisabled = busy || !phoneNumber;

  async function submit() {
    const first = firstName.trim();
    const last = lastName.trim();
    const normalizedEmail = email.trim().toLowerCase();
    if (continueDisabled) return;
    if (!editingPhone && (!first || !last || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail))) {
      setError('Enter your first and last name, a valid phone number, and a valid email.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      // SpeakTele routes calls by phone and retains contact details on the device.
      if (!editingPhone) {
        await SecureStore.setItemAsync('speaktele.registration_profile', JSON.stringify({
          firstName: first,
          lastName: last,
          email: normalizedEmail,
        }));
      }
      await registerDeviceInstallation(phoneNumber, country);
      onComplete();
    } catch (saveError) {
      setError(saveError instanceof DeviceRegistrationConflict ? saveError.message : 'Unable to save registration. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.page}>
      <ScrollView contentContainerStyle={styles.center} keyboardShouldPersistTaps="handled">
        <View style={styles.form}>
          <Text accessibilityRole="header" style={styles.title}>{editingPhone ? 'Change registered phone' : 'Register for SpeakTele'}</Text>
          {currentPhone ? <Text style={styles.hint}>Current number {currentPhone}</Text> : null}
          {!editingPhone ? (
            <>
              <TextInput accessibilityLabel="First name" autoCapitalize="words" maxLength={100} onChangeText={setFirstName} placeholder="First name" style={styles.input} value={firstName} />
              <TextInput accessibilityLabel="Last name" autoCapitalize="words" maxLength={100} onChangeText={setLastName} placeholder="Last name" style={styles.input} value={lastName} />
            </>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel={`Country or region: ${selectedCountry.name}, +${selectedCountry.dialCode}`} disabled={busy} onPress={() => setCountryPickerOpen(true)} style={styles.countryButton}>
            <Text style={styles.countryLabel}>{selectedCountry.flag} {selectedCountry.name}</Text>
            <Text style={styles.countryLabel}>+{selectedCountry.dialCode} ▾</Text>
          </Pressable>
          <TextInput accessibilityLabel="National phone number" keyboardType="number-pad" maxLength={24} onChangeText={(value) => {
            setPhone(value.replace(/[^0-9]/g, ''));
            setError('');
          }} placeholder="National phone number" style={styles.input} value={phone} />
          {phoneError ? <Text accessibilityLiveRegion="polite" style={phone ? styles.error : styles.hint}>{phoneError}</Text> : null}
          {!editingPhone ? <TextInput accessibilityLabel="Email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={254} onChangeText={setEmail} placeholder="Email" style={styles.input} value={email} /> : null}
          {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: continueDisabled }} disabled={continueDisabled} onPress={() => void submit()} style={[styles.button, continueDisabled && styles.disabledButton]}>
            <Text style={styles.buttonText}>{busy ? 'Saving…' : editingPhone ? 'Save phone number' : 'Continue'}</Text>
          </Pressable>
          {onCancel ? (
            <Pressable accessibilityRole="button" disabled={busy} onPress={onCancel} style={styles.cancel}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
      {countryPickerOpen ? (
        <CountryPicker country={country} onClose={() => setCountryPickerOpen(false)} onSelect={(code) => {
          setCountry(code);
          setError('');
          setCountryPickerOpen(false);
        }} />
      ) : null}
    </KeyboardAvoidingView>
  );
}

function CountryPicker({ country, onClose, onSelect }: { country: CountryCode; onClose: () => void; onSelect: (code: CountryCode) => void }) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const dialQuery = /^\+\d+$/.test(query) ? query.slice(1) : query;
  const countries = phoneCountries.filter(({ code, name, dialCode }) => (
    name.toLowerCase().includes(query) || code.toLowerCase() === query || dialCode.startsWith(dialQuery)
  ));

  return (
    <Modal animationType="slide" onRequestClose={onClose} visible>
      <SafeAreaView style={styles.picker}>
        <View style={styles.pickerHeader}>
          <Text accessibilityRole="header" style={styles.title}>Country or region</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.cancel}>
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
        <TextInput accessibilityLabel="Search countries and dial codes" autoCapitalize="none" autoCorrect={false} onChangeText={setSearch} placeholder="Search countries or dial codes" style={styles.input} value={search} />
        <FlatList
          data={countries}
          keyboardShouldPersistTaps="handled"
          keyExtractor={({ code }) => code}
          ListEmptyComponent={<Text style={styles.hint}>No countries match your search.</Text>}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" accessibilityState={{ selected: item.code === country }} accessibilityLabel={`${item.name}, +${item.dialCode}`} onPress={() => onSelect(item.code)} style={[styles.countryButton, item.code === country && styles.selectedCountry]}>
              <Text style={styles.countryLabel}>{item.flag} {item.name}</Text>
              <Text style={styles.countryLabel}>+{item.dialCode}</Text>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </Modal>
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
  disabledButton: { backgroundColor: '#475467' },
  countryButton: { alignItems: 'center', borderBottomColor: '#D0D5DD', borderBottomWidth: 1, flexDirection: 'row', gap: 12, justifyContent: 'space-between', minHeight: 48, paddingHorizontal: 12 },
  countryLabel: { color: '#101828', flexShrink: 1 },
  picker: { backgroundColor: '#FFFFFF', flex: 1, gap: 12, paddingHorizontal: 20 },
  pickerHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  cancel: { justifyContent: 'center', minHeight: 48, paddingHorizontal: 12 },
  cancelText: { color: '#075BFF', fontWeight: '600' },
  selectedCountry: { backgroundColor: '#EDF4FF' },
  hint: { color: '#475467' },
  error: { color: '#B42318' },
});
