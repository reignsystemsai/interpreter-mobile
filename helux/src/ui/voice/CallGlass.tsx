import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { clock, stage, type Watched } from './callWatch';

/*
 * Daisy's call, live. Helix shrinks and floats up; under him a clear, borderless pane of frosted light opens and the
 * words appear as they are said. One slow scan of light passes down the glass while the line is open.
 * No frame, no boxes around the lines: Daisy glows in Helix's color on the left, the other person is white on the right.
 */
/** Where Helix rests while the pane is open. */
export const CALL_DOCK = { y: 142, scale: 0.62 };
const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.62)';
const BARS = [0.45, 0.8, 1, 0.65, 0.9, 0.5, 0.75];

/** New words type themselves in; lines already there never replay. */
function Words({ text, fresh, style }: { text: string; fresh: boolean; style: object }) {
  const [shown, setShown] = useState(fresh ? 0 : text.length);
  useEffect(() => {
    if (shown >= text.length) return;
    const t = setTimeout(() => setShown(n => Math.min(text.length, n + 3)), 28);
    return () => clearTimeout(t);
  }, [shown, text]);
  return <Text style={style} accessibilityLabel={text}>{text.slice(0, shown)}<Text style={{ color: 'transparent' }}>{text.slice(shown)}</Text></Text>;
}

/** The sheet of holographic glass itself: opens upward, and a slow line of light passes down it while something is happening. */
export function GlassPane({ moving, children }: { moving: boolean; children: ReactNode }) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const open = useRef(new Animated.Value(0)).current;
  const scan = useRef(new Animated.Value(0)).current;
  const [height, setHeight] = useState(0);
  const [still, setStill] = useState(false);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setStill); }, []);
  useEffect(() => { Animated.timing(open, { toValue: 1, duration: 460, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [open]);
  useEffect(() => {
    if (!moving || still) return;
    const run = Animated.loop(Animated.sequence([Animated.timing(scan, { toValue: 1, duration: 3200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }), Animated.delay(900)]));
    run.start(); return () => run.stop();
  }, [moving, still, scan]);
  return <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: 62, opacity: open,
    transform: [{ translateY: open.interpolate({ inputRange: [0, 1], outputRange: [46, 0] }) }, { scale: open.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }]}>
    <View onLayout={e => setHeight(e.nativeEvent.layout.height)}
      style={{ position: 'absolute', top: Math.max(228, safe.top + 172), left: 14, right: 14, bottom: Math.max(12, safe.bottom - 8), borderRadius: 36, overflow: 'hidden' }}>
      {/* One light sheet of frost, then a single smooth fade: bright at the rim, clear through the middle. */}
      <BlurView intensity={9} tint="dark" style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { experimental_backgroundImage: `radial-gradient(ellipse 82% 58% at 50% 54%, rgba(${theme.rgb},0) 20%, rgba(${theme.rgb},0.05) 45%, rgba(${theme.rgb},0.13) 70%, rgba(${theme.rgb},0.27) 100%)` }]} />
      {moving && !still && height > 0 && <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 64,
        opacity: scan.interpolate({ inputRange: [0, 0.12, 0.85, 1], outputRange: [0, 1, 1, 0] }),
        transform: [{ translateY: scan.interpolate({ inputRange: [0, 1], outputRange: [-64, height + 20] }) }] }}>
        {[0.02, 0.05, 0.1, 0.17].map((a, i) => <View key={i} style={{ height: 15, backgroundColor: `rgba(${theme.rgb},${a})` }} />)}
        <View style={{ height: 1.5, backgroundColor: theme.light, opacity: 0.75, shadowColor: theme.accent, shadowOpacity: 1, shadowRadius: 9, shadowOffset: { width: 0, height: 0 } }} />
      </Animated.View>}
      {children}
    </View>
  </Animated.View>;
}

export function CallGlass({ call, onClose, saved, onSave, onNotes, onGo, onCancel }: { call: Watched; onClose: () => void; saved: boolean; onSave: () => void; onNotes: () => void; onGo: () => void; onCancel: () => void }) {
  const theme = useHeluxTheme();
  const beat = useRef(new Animated.Value(0)).current;
  const scroll = useRef<ScrollView>(null);
  const atEnd = useRef(true); // scrolled up to reread: new words don't pull him back down
  const already = useRef(call.lines.length).current;
  const [still, setStill] = useState(false);
  const [, tick] = useState(0);
  const over = !!call.endedAt, live = !!call.answeredAt && !over;
  const glow = { textShadowColor: `rgba(${theme.rgb},0.95)`, textShadowRadius: 7, textShadowOffset: { width: 0, height: 0 }, padding: 14, margin: -14 };

  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setStill); }, []);
  useEffect(() => {
    if (over || still) return;
    const run = Animated.loop(Animated.sequence([Animated.timing(beat, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(beat, { toValue: 0, duration: 520, easing: Easing.inOut(Easing.sin), useNativeDriver: true })]));
    run.start(); return () => run.stop();
  }, [over, still, beat]);
  useEffect(() => { if (over) return; const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t); }, [over]);

  const word = stage(call);
  const failed = over && call.status !== 'completed';
  const tone = failed ? '#FF8A94' : theme.light;
  const waiting = word === 'Dialing' ? 'Daisy is placing the call…' : word === 'Ringing' ? 'Ringing their phone…'
    : word === 'Live' ? 'Connected. Listening for the first words…' : '';

  return <GlassPane moving={!over}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 10 }}>
        <View style={{ flex: 1, gap: 5 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2.5, height: 14 }}>
              {BARS.map((b, i) => <Animated.View key={i} style={{ width: 2, height: 14 * b, borderRadius: 1, backgroundColor: tone, opacity: over ? 0.35 : 0.95,
                transform: [{ scaleY: live && !still ? beat.interpolate({ inputRange: [0, 1], outputRange: i % 2 ? [0.35, 1] : [1, 0.3] }) : 0.25 }] }} />)}
            </View>
            <Text style={[{ color: tone, fontFamily: 'InterSemibold', fontSize: 13 }, glow]}>{word}</Text>
            {!!call.answeredAt && call.status !== 'no-answer' && <Text style={{ color: soft, fontFamily: 'InterMedium', fontSize: 13, fontVariant: ['tabular-nums'] }}>{clock(call.answeredAt, call.endedAt ?? (call.shaky ? call.heardAt : undefined))}</Text>}
            {call.shaky && !over && <Text style={{ color: soft, fontSize: 12 }}>Reconnecting…</Text>}
          </View>
          <Text numberOfLines={1} style={[{ color: ink, fontFamily: 'SpaceGroteskSemibold', fontSize: 25, letterSpacing: -0.3 }, glow]}>{call.name}</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={14} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel="Hide the transcript"><Ionicons name="chevron-down" size={24} color={soft} /></Pressable>
      </View>

      <ScrollView ref={scroll} scrollEventThrottle={60} onContentSizeChange={() => { if (atEnd.current) scroll.current?.scrollToEnd({ animated: true }); }}
        onScroll={({ nativeEvent: e }) => { atEnd.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 48; }} showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 10, paddingBottom: 26, gap: 18 }}>
        {call.status === 'ready' && <View style={{ gap: 18 }}>
          <Text style={{ color: ink, fontFamily: 'InterRegular', fontSize: 17, lineHeight: 25 }}>{call.message}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={onGo} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent, opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ color: ink, fontFamily: 'InterSemibold', fontSize: 17 }}>Call now</Text></Pressable>
            <Pressable onPress={onCancel} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 52, paddingHorizontal: 22, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: `rgba(${theme.rgb},0.14)`, opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ color: ink, fontFamily: 'InterMedium', fontSize: 17 }}>Cancel</Text></Pressable>
          </View>
        </View>}
        {!call.lines.length && !!waiting && <Text style={{ color: soft, fontFamily: 'InterRegular', fontSize: 15.5 }}>{waiting}</Text>}
        {call.lines.map((l, i) => { const daisy = l.role === 'daisy'; return <View key={i} style={{ gap: 4, alignSelf: daisy ? 'flex-start' : 'flex-end', maxWidth: '88%' }}>
          <Text style={{ color: daisy ? theme.light : soft, fontFamily: 'InterSemibold', fontSize: 12, textAlign: daisy ? 'left' : 'right' }}>{daisy ? 'Daisy' : /\d{4}/.test(call.name) ? 'Them' : call.name.split(' ')[0]}</Text>
          <Words text={l.text} fresh={i >= already} style={[{ color: daisy ? '#DCE7FF' : ink, fontFamily: 'InterRegular', fontSize: 17, lineHeight: 24, textAlign: daisy ? 'left' : 'right' }, daisy ? glow : { textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 4, padding: 8, margin: -8 }]} />
        </View>; })}
        {!!call.outcome && <Text style={[{ color: failed ? '#FFC2C8' : theme.light, fontFamily: 'InterMedium', fontSize: 15.5, lineHeight: 22 }, glow]}>{call.outcome}</Text>}
        {over && call.lines.length > 0 && <View style={{ gap: 4, paddingTop: 2 }}>
          {([['bookmark-outline', saved ? 'Saved' : 'Save conversation', onSave, saved], ['mail-outline', 'Email me the key points', onNotes, false]] as const).map(([icon, label, press, off]) =>
            <Pressable key={icon} onPress={press} disabled={off} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, opacity: pressed || off ? 0.55 : 1 })}>
              <Ionicons name={off ? 'checkmark' : icon} size={20} color={ink} /><Text style={{ color: ink, fontFamily: 'InterMedium', fontSize: 16 }}>{label}</Text>
            </Pressable>)}
        </View>}
      </ScrollView>
  </GlassPane>;
}

/** The glass, collapsed: one small pane above the plus. Tap to open the call again. */
export function CallTab({ call, onOpen }: { call: Watched; onOpen: () => void }) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const [, tick] = useState(0);
  const over = !!call.endedAt;
  useEffect(() => { if (over) return; const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t); }, [over]);
  return <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open the call with ${call.name}`}
    style={({ pressed }) => ({ position: 'absolute', alignSelf: 'center', bottom: safe.bottom + 84, maxWidth: '86%', minHeight: 48, borderRadius: 24, overflow: 'hidden', zIndex: 61,
      flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 20, backgroundColor: `rgba(${theme.rgb},0.16)`, opacity: pressed ? 0.6 : 1 })}>
    <BlurView intensity={26} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: over ? soft : theme.light }} />
    <Text style={{ color: theme.light, fontFamily: 'InterSemibold', fontSize: 14 }}>{stage(call)}</Text>
    {!!call.answeredAt && <Text style={{ color: soft, fontFamily: 'InterMedium', fontSize: 14, fontVariant: ['tabular-nums'] }}>{clock(call.answeredAt, call.endedAt ?? (call.shaky ? call.heardAt : undefined))}</Text>}
    <Text numberOfLines={1} style={{ color: ink, fontFamily: 'InterMedium', fontSize: 15, flexShrink: 1 }}>{call.name}</Text>
    <Ionicons name="chevron-up" size={18} color={soft} />
  </Pressable>;
}
