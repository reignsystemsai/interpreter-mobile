import { Image, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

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

type NameStage = { stage: 'name'; onEnterName: () => void };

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
    {theme.accent !== '#2F6BFF' && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#66071636' }]} />}
    <View style={[styles.orbPosition, { top: position - orbDiameter * 0.62 }]}>
      {props.stage === 'name'
        ? <Pressable accessibilityRole="button" accessibilityLabel="What’s your name? Enter your name" onPress={props.onEnterName}>{orb}</Pressable>
        : orb}
      {theme.accent !== '#2F6BFF' && <View pointerEvents="none" style={{ position: 'absolute', top: orbDiameter * .20,
        alignSelf: 'center', width: orbDiameter * .84, height: orbDiameter * .84, borderRadius: orbDiameter,
        backgroundColor: '#CF233A45' }} />}
    </View>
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
  primary: { alignItems: 'center', justifyContent: 'center' },
  note: { fontFamily: 'InterRegular', color: '#6F7890', textAlign: 'center' },
});
