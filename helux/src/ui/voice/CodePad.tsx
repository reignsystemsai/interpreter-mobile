import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { submitLifeCode } from '../workspace/helixCore';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Cancel', '0', 'Delete'];
/** Each number drifts a little on its own, like it's hanging in space. */
function Floating({ n, still, children }: { n: number; still: boolean; children: ReactNode }) {
  const drift = useRef(new Animated.Value(n % 2)).current;
  useEffect(() => {
    if (still) { drift.setValue(0.5); return; }
    const time = 4000 + (n * 700) % 2400, go = (toValue: number) => Animated.timing(drift, { toValue, duration: time, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const run = Animated.loop(Animated.sequence([go(1 - n % 2), go(n % 2)]));
    run.start(); return () => run.stop();
  }, [drift, n, still]);
  return <Animated.View style={{ transform: [{ translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [-4, 4] }) }, { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [-1.5, 1.5] }) }] }}>{children}</Animated.View>;
}

/** The 4-digit code for Lifestyle 6, as glowing numbers floating among the stars: no panel, no edges. The server checks it; the phone never knows it. */
export function CodePad({ onDone }: { onDone: (ok: boolean) => void }) {
  const theme = useHeluxTheme(), safe = useSafeAreaInsets(), { height } = useWindowDimensions();
  const [typed, setTyped] = useState(''), [note, setNote] = useState(''), [bad, setBad] = useState(false), [busy, setBusy] = useState(false);
  const [still, setStill] = useState(false), open = useRef(new Animated.Value(0)).current;
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setStill); Animated.timing(open, { toValue: 1, duration: 460, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [open]);
  const shake = useRef(new Animated.Value(0)).current, done = useRef(onDone), alive = useRef(true);
  done.current = onDone;
  // Left alone for a minute, it closes itself.
  useEffect(() => { const t = setTimeout(() => done.current(false), 60000); return () => clearTimeout(t); }, [typed]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const room = height - Math.max(228, safe.top + 172) - Math.max(12, safe.bottom - 8), key = Math.min(78, Math.max(54, (room - 190) / 4.7));
  const glow = { textShadowColor: `rgba(${theme.rgb},0.95)`, textShadowRadius: 11, textShadowOffset: { width: 0, height: 0 } };
  const check = async (code: string) => {
    setBusy(true);
    const r = await submitLifeCode(code);
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); done.current(true); return; }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setBad(true); setNote(r.note);
    Animated.sequence([-9, 9, -7, 7, 0].map(x => Animated.timing(shake, { toValue: x, duration: 70, easing: Easing.linear, useNativeDriver: true }))).start();
    setTimeout(() => { if (alive.current) { setTyped(''); setBad(false); } }, 700);
  };
  const press = (k: string) => {
    if (k === 'Cancel') { onDone(false); return; }
    if (busy || bad) return;
    void Haptics.selectionAsync();
    if (k === 'Delete') { setTyped(t => t.slice(0, -1)); return; }
    if (typed.length > 3) return;
    setNote('');
    const next = typed + k; setTyped(next);
    if (next.length === 4) void check(next);
  };
  return <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: 62, opacity: open, transform: [{ translateY: open.interpolate({ inputRange: [0, 1], outputRange: [46, 0] }) }] }]}>
    <View style={{ position: 'absolute', top: Math.max(228, safe.top + 172), left: 14, right: 14, bottom: Math.max(12, safe.bottom - 8), alignItems: 'center', paddingTop: 24 }}>
      <Text accessibilityRole="header" style={[{ color: '#FFF', fontSize: 22, fontFamily: 'SpaceGroteskSemibold', padding: 6 }, glow]}>Lifestyle 6</Text>
      <Text accessibilityLiveRegion="polite" style={{ color: note ? '#FFA4AC' : 'rgba(255,255,255,0.72)', fontSize: 15, fontFamily: 'InterRegular', minHeight: 22 }}>{note || 'Please enter your 4-digit code'}</Text>
      <Animated.View accessibilityLabel={`${typed.length} of 4 entered`} style={{ flexDirection: 'row', gap: 22, marginTop: 20, marginBottom: 22, transform: [{ translateX: shake }] }}>
        {[0, 1, 2, 3].map(i => { const on = i < typed.length, c = bad ? '#FFA4AC' : '#DCE7FF';
          return <View key={i} style={{ width: 17, height: 17, borderRadius: 9, backgroundColor: on ? c : 'rgba(157,187,255,0.22)', shadowColor: bad ? '#D22630' : theme.accent, shadowOpacity: on ? 1 : 0.35, shadowRadius: on ? 12 : 5, shadowOffset: { width: 0, height: 0 } }} />; })}
      </Animated.View>
      <View style={{ width: key * 3 + 48, flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: key * 0.17 }}>
        {KEYS.map((k, n) => { const word = k.length > 1;
          return <Floating key={k} n={n} still={still}><Pressable accessibilityRole="button" accessibilityLabel={k} onPress={() => press(k)}
            style={({ pressed }) => ({ width: key, height: key, borderRadius: key / 2, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 1.12 : 1 }],
              ...(word ? {} : { experimental_backgroundImage: pressed ? `radial-gradient(circle at 50% 50%, rgba(157,187,255,0.75) 0%, rgba(${theme.rgb},0.45) 40%, rgba(${theme.rgb},0) 72%)` : `radial-gradient(circle at 50% 50%, rgba(${theme.rgb},0.3) 0%, rgba(${theme.rgb},0.12) 38%, rgba(${theme.rgb},0) 70%)` }) })}>
            <Text numberOfLines={1} style={word ? { color: 'rgba(255,255,255,0.72)', fontSize: 15, fontFamily: 'InterRegular' } : [{ color: '#FFF', fontSize: key * 0.4, fontFamily: 'InterRegular', padding: 8 }, glow]}>{k}</Text>
          </Pressable></Floating>; })}
      </View>
    </View>
  </Animated.View>;
}
