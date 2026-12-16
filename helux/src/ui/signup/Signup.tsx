import { useMemo, useState } from 'react';
import { useFonts } from 'expo-font';
import { getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js';
import { Alert, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { normalizePhone, type CallingProfile } from '@reign/phone-engine';

import { SignupScreen, signupFonts } from './SignupScreen';
import { enableVoiceCommands, useVoiceCommands } from '../folder2/VoiceCommands';
import { HeluxOrb } from '../orb/HeluxOrb';
import { useHeluxTheme } from '../theme';

type Props = {
  busy: boolean;
  error: string;
  onRegister: (details: Pick<CallingProfile, 'firstName' | 'lastName' | 'email'> & { phone: string }) => void;
};

export function Signup({ busy, error, onRegister }: Props) {
  const theme = useHeluxTheme();
  const [loaded] = useFonts(signupFonts);
  const [country, setCountry] = useState<CountryCode>('US');
  const [phone, setPhone] = useState('');
  const [normalized, setNormalized] = useState('');
  const [firstName, setFirst] = useState('');
  const [lastName, setLast] = useState('');
  const [email, setEmail] = useState('');
  const [countryPicker, setCountryPicker] = useState(false);
  const [details, setDetails] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [listening, setListening] = useState(false);
  const nameLevel = useVoiceCommands(listening ? 'name' : null, command => {
    if (typeof command !== 'object' || !('name' in command)) return;
    const [first, ...rest] = command.name.trim().split(/\s+/);
    setFirst(first ?? '');
    setLast(rest.join(' '));
    setListening(false);
    setDetails(true);
  }, () => setListening(false));

  const speakName = async () => {
    if (listening) { setListening(false); return; }
    try {
      await enableVoiceCommands();
      setListening(true);
    } catch {
      Alert.alert('Voice name is unavailable', 'You can enter your name using the keyboard.');
    }
  };


  const countries = useMemo(() => {
    const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : undefined;
    return getCountries().map(code => ({ code, name: names?.of(code) ?? code, dial: `+${getCountryCallingCode(code)}` }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, []);
  const dialCode = `+${getCountryCallingCode(country)}`;
  const filter = countryQuery.trim().toLowerCase();

  const proceed = () => {
    try {
      setNormalized(normalizePhone(phone.trim().startsWith('+') ? phone.trim() : dialCode + phone.trim()));
      Keyboard.dismiss();
    } catch (problem) {
      setPhoneError(problem instanceof Error ? problem.message : 'Enter a valid phone number.');
    }
  };

  if (!loaded) return <View style={styles.background} />;

  return <>
    {normalized ? <SignupScreen stage="name" listening={listening} level={nameLevel} onSpeakName={() => { void speakName(); }}
      onEnterName={() => { setListening(false); setDetails(true); }} /> : <SignupScreen
      stage="phone" phone={phone} countryCode={country} dialCode={dialCode}
      onPhoneChange={value => { setPhone(value); setPhoneError(''); }}
      onSelectCountry={() => { Keyboard.dismiss(); setCountryPicker(true); }}
      onContinue={proceed} error={phoneError}
    />}
    <Modal visible={countryPicker} animationType="slide" onRequestClose={() => setCountryPicker(false)}>
      <SafeAreaView style={styles.sheet}>
        <HeluxOrb orb={false} color={theme.accent} />
        <Text style={styles.title}>Country code</Text>
        <TextInput accessibilityLabel="Search countries" placeholder="Search countries" placeholderTextColor="#9AA3B8"
          value={countryQuery} onChangeText={setCountryQuery} style={styles.field} />
        <FlatList keyboardShouldPersistTaps="handled" data={countries.filter(item =>
          item.name.toLowerCase().includes(filter) || item.code.toLowerCase().includes(filter) || item.dial.includes(filter)
        )} keyExtractor={item => item.code} renderItem={({ item }) => <Pressable
          accessibilityRole="button" style={styles.countryRow} onPress={() => {
            setCountry(item.code);
            setCountryPicker(false);
            setCountryQuery('');
          }}><Text style={styles.text}>{item.name} ({item.code})</Text><Text style={styles.text}>{item.dial}</Text></Pressable>} />
        <Pressable accessibilityRole="button" onPress={() => setCountryPicker(false)} style={styles.secondary}>
          <Text style={styles.text}>Cancel</Text>
        </Pressable>
      </SafeAreaView>
    </Modal>
    <Modal visible={details} animationType="slide" onRequestClose={() => setDetails(false)}>
      <SafeAreaView style={styles.sheet}>
        <HeluxOrb orb={false} color={theme.accent} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.form}>
          <Text style={styles.title}>What’s your name?</Text>
          <TextInput accessibilityLabel="First name" placeholder="First name" placeholderTextColor="#9AA3B8"
            autoComplete="given-name" value={firstName} onChangeText={setFirst} style={styles.field} />
          <TextInput accessibilityLabel="Last name" placeholder="Last name" placeholderTextColor="#9AA3B8"
            autoComplete="family-name" value={lastName} onChangeText={setLast} style={styles.field} />
          <TextInput accessibilityLabel="Email" placeholder="Email" placeholderTextColor="#9AA3B8"
            autoComplete="email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} style={styles.field} />
          {error ? <Text accessibilityRole="alert" style={styles.text}>{error}</Text> : null}
          <Pressable accessibilityRole="button" disabled={busy}
            onPress={() => onRegister({ firstName, lastName, email, phone: normalized })} style={[styles.primary, { backgroundColor: theme.accent }]}>
            <Text style={styles.text}>{busy ? 'Registering…' : 'Register for Helux'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => { setDetails(false); setNormalized(''); }} style={styles.secondary}>
            <Text style={styles.text}>Change phone number</Text>
          </Pressable>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  background: { flex: 1, backgroundColor: '#000' },
  sheet: { flex: 1, backgroundColor: '#080A12', paddingHorizontal: 28, paddingTop: 20, gap: 16 },
  form: { gap: 16 },
  title: { fontFamily: 'SpaceGroteskSemibold', fontSize: 26, color: '#FFF' },
  field: { minHeight: 54, backgroundColor: '#151926', borderRadius: 18, paddingHorizontal: 16, color: '#FFF', fontFamily: 'InterMedium' },
  countryRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  text: { color: '#FFF', fontFamily: 'InterSemibold', fontSize: 16 },
  primary: { minHeight: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
