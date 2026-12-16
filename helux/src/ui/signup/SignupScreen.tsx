import { useRef } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

type PhoneStage = {
  stage: 'phone';
  phone: string;
  countryCode: string;
  dialCode: string;
  onPhoneChange: (phone: string) => void;
  onSelectCountry: () => void;
  onContinue: () => void;
  sendsCode: boolean;
  error?: string;
};

type CodeStage = {
  stage: 'code';
  destination: string;
  code: string;
  onCodeChange: (code: string) => void;
  resendIn: number;
  onResend: () => void;
  onChangeNumber: () => void;
};

type NameStage = { stage: 'name'; onEnterName: () => void };

type SignupScreenProps = PhoneStage | CodeStage | NameStage;

export const signupFonts = {
  InterRegular: require('./assets/Inter-Regular.ttf'),
  InterMedium: require('./assets/Inter-Medium.ttf'),
  InterSemibold: require('./assets/Inter-Semibold.ttf'),
  SpaceGroteskSemibold: require('./assets/SpaceGrotesk-Semibold.ttf'),
};

export function SignupScreen(props: SignupScreenProps) {
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 390, height / 844);
  const codeField = useRef<TextInput>(null);
  const speaking = props.stage === 'name';
  const position = speaking ? height / 2 : height * (240 / 844);
  const orbDiameter = Math.min(width * (speaking ? 0.95 : 0.60), height * (speaking ? 0.7 : 0.36));
  const orb = <Image
    source={speaking ? require('./assets/orb-name.webp') : require('./assets/orb-top.webp')}
    resizeMode="contain"
    accessible={false}
    style={{ width: orbDiameter * 1.24, height: orbDiameter * 1.24 }}
  />;

  return <View style={styles.screen}>
    <Image
      source={require('./assets/galaxy.webp')}
      accessible={false}
      importantForAccessibility="no"
      resizeMode="cover"
      style={StyleSheet.absoluteFill}
    />
    <View style={[styles.orbPosition, { top: position - orbDiameter * 0.62 }]}>
      {props.stage === 'name'
        ? <Pressable accessibilityRole="button" accessibilityLabel="What’s your name? Enter your name" onPress={props.onEnterName}>{orb}</Pressable>
        : orb}
    </View>
    {props.stage !== 'name' && <View style={[styles.controls, {
      top: height * (492 / 844),
      left: 28 * scale,
      right: 28 * scale,
      gap: 18 * scale,
    }]}>
      {props.stage === 'phone' ? <>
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
          style={[styles.primary, { height: 54 * scale, borderRadius: 18 * scale }]}>
          <Text style={[styles.interSemibold, { fontSize: 16 * scale }]}>Continue</Text>
        </Pressable>
        <Text style={[styles.note, { fontSize: 12.5 * scale, lineHeight: 18.75 * scale }]}>
          {props.error || (props.sendsCode ? 'We’ll text you a 6-digit code. You only do this once.' : 'Use your phone number to get started.')}
        </Text>
      </> : <>
        <Text accessibilityRole="header" style={[styles.heading, { fontSize: 26 * scale, lineHeight: 31.2 * scale }]}>
          Enter your code
        </Text>
        <Text style={[styles.description, { fontSize: 15 * scale, lineHeight: 22.5 * scale }]}>Sent to {props.destination}</Text>
        <View style={[styles.codeRow, { gap: 8 * scale, marginTop: 6 * scale }]}>
          {Array.from({ length: 6 }, (_, index) => <Pressable key={index} accessible={false} onPress={() => codeField.current?.focus()}
            style={[styles.glass, styles.codeCell, {
              width: 46 * scale,
              height: 58 * scale,
              borderRadius: 18 * scale,
              borderColor: props.code.length === index ? '#7FA6FF' : 'transparent',
            }]}>
            <Text style={[styles.codeDigit, { fontSize: 24 * scale }]}>{props.code[index]}</Text>
          </Pressable>)}
          <TextInput
            ref={codeField}
            accessibilityLabel="6-digit code"
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            keyboardType="number-pad"
            maxLength={6}
            value={props.code}
            onChangeText={value => props.onCodeChange(value.replace(/\D/g, ''))}
            style={styles.codeInput}
          />
        </View>
        <Text style={[styles.description, { fontSize: 15 * scale, lineHeight: 22.5 * scale }]}>
          The code fills in by itself when the text arrives.
        </Text>
        <Text style={[styles.note, { fontSize: 14 * scale }]}>
          {props.resendIn > 0
            ? `Resend code in ${Math.floor(props.resendIn / 60)}:${String(props.resendIn % 60).padStart(2, '0')}`
            : <Text onPress={props.onResend} style={styles.link}>Resend code</Text>}
          {' · '}
          <Text onPress={props.onChangeNumber} style={styles.link}>Wrong number?</Text>
        </Text>
      </>}
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  orbPosition: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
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
  primary: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#2F6BFF', boxShadow: '0 0 24px #2F6BFF8C' },
  heading: { fontFamily: 'SpaceGroteskSemibold', color: '#FFF', textAlign: 'center' },
  description: { fontFamily: 'InterRegular', color: '#9AA3B8', textAlign: 'center' },
  note: { fontFamily: 'InterRegular', color: '#6F7890', textAlign: 'center' },
  codeRow: { flexDirection: 'row', justifyContent: 'center' },
  codeCell: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  codeDigit: { fontFamily: 'SpaceGroteskSemibold', color: '#FFF' },
  codeInput: { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.01, color: 'transparent' },
  link: { color: '#C9CFDC' },
});
