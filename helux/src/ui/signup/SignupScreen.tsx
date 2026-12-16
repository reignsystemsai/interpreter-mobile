import { Alert, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { AI_NOTICE, AI_NOTICE_SHORT } from '../voice/aiNotice';

import { useEffect } from 'react';
import { HeluxOrb } from '../orb/HeluxOrb';
import { playOpening } from '../orb/playOpening';
import { useHeluxTheme } from '../theme';

type PhoneStage = {
  stage: 'phone';
  phone: string;
  countryCode: string;
  dialCode: string;
  onPhoneChange: (phone: string) => void;
  onSelectCountry: () => void;
  onContinue: () => void;
  error?: string;
};

type NameStage = { stage: 'name'; level?: number; onEnterName: () => void; onSpeakName: () => void; listening: boolean };

type SignupScreenProps = PhoneStage | NameStage;

export const signupFonts = {
  InterRegular: require('./assets/Inter-Regular.ttf'),
  InterMedium: require('./assets/Inter-Medium.ttf'),
  InterSemibold: require('./assets/Inter-Semibold.ttf'),
  SpaceGroteskSemibold: require('./assets/SpaceGrotesk-Semibold.ttf'),
};

export function SignupScreen(props: SignupScreenProps) {
  const theme = useHeluxTheme();
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 390, height / 844);
  const phoneStep = props.stage === 'phone';
  useEffect(() => { if (phoneStep) void playOpening(); }, [phoneStep]);

  return <View style={styles.screen}>
    {props.stage === 'phone'
      ? <HeluxOrb big={3.3} mode="top" topPx={240} label="HELUX" fontPx={205} color={theme.accent} intro />
      : <HeluxOrb big={2.1} label="HELUX" fontPx={205} color={theme.accent} talking level={props.level} />}
    {props.stage === 'name' && <View style={styles.nameActions}>
      <Pressable accessibilityRole="button" onPress={props.onSpeakName} style={styles.nameAction}>
        <Text style={styles.interSemibold}>{props.listening ? 'Listening…' : 'Say your name'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={props.onEnterName} style={styles.nameAction}>
        <Text style={styles.interSemibold}>Enter your name</Text>
      </Pressable>
    </View>}
    {props.stage === 'phone' && <View style={[styles.controls, {
      top: height * (492 / 844),
      left: 28 * scale,
      right: 28 * scale,
      gap: 18 * scale,
    }]}>
      <View style={[styles.glass, styles.phoneRow, { height: 58 * scale, borderRadius: 18 * scale }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Country code ${props.countryCode} ${props.dialCode}. Tap to change.`}
          onPress={props.onSelectCountry}
          style={[styles.country, { height: 46 * scale, borderRadius: 13 * scale }]}
        >
          <Text style={[styles.interSemibold, { fontSize: 16 * scale }]}>{props.countryCode} {props.dialCode}</Text>
          <View style={styles.chevron} />
        </Pressable>
        <TextInput
          accessibilityLabel="Your number"
          autoComplete="tel"
          keyboardType="phone-pad"
          value={props.phone}
          onChangeText={props.onPhoneChange}
          onSubmitEditing={props.onContinue}
          placeholder="Enter your number"
          placeholderTextColor="#6F7890"
          style={[styles.phoneInput, { fontSize: 17 * scale }]}
        />
      </View>
      <Pressable accessibilityRole="button" onPress={props.onContinue}
        style={[styles.primary, { height: 54 * scale, borderRadius: 18 * scale, backgroundColor: theme.accent,
          boxShadow: `0 0 24px ${theme.accent}8C` }]}>
        <Text style={[styles.interSemibold, { fontSize: 16 * scale }]}>Continue</Text>
      </Pressable>
      <Text style={[styles.note, { fontSize: 12.5 * scale, lineHeight: 18.75 * scale }]}>
        {props.error || 'Use your phone number to get started.'}
      </Text>
      <Pressable accessibilityRole="button" onPress={() => Alert.alert('Helux AI notice', AI_NOTICE)}>
        <Text style={[styles.note, { fontSize: 11.5 * scale, lineHeight: 16 * scale, opacity: .75, textDecorationLine: 'underline' }]}>{AI_NOTICE_SHORT}</Text>
      </Pressable>

    </View>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  nameActions: { position: 'absolute', top: '67%', left: 18, right: 18, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  nameAction: { paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', minHeight: 48,
    borderRadius: 18, backgroundColor: '#0E10189E' },
  controls: { position: 'absolute' },
  glass: { backgroundColor: '#0E10189E' },
  phoneRow: { paddingLeft: 6, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  country: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, backgroundColor: '#FFFFFF12',
  },
  chevron: {
    width: 5, height: 5, borderBottomWidth: 1.5, borderRightWidth: 1.5,
    borderColor: '#9AA3B8', transform: [{ rotate: '45deg' }], marginHorizontal: 3, marginBottom: 2,
  },
  interSemibold: { fontFamily: 'InterSemibold', color: '#FFF' },
  phoneInput: { flex: 1, minWidth: 0, paddingLeft: 8, paddingVertical: 0, color: '#FFF', fontFamily: 'InterMedium' },
  primary: { alignItems: 'center', justifyContent: 'center' },
  note: { fontFamily: 'InterRegular', color: '#6F7890', textAlign: 'center' },
});
