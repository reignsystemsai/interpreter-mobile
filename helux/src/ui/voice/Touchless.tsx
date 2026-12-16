import { type InterpreterContact } from '@reign/phone-engine';
import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useHeluxTheme } from '../theme';

/*
 * HELUX touchless surfaces. Everything here is driven by voice — nothing needs a tap.
 * Borderless, clear frosted glass over the living orb. Words land on the glass as they're spoken.
 */

const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.62)';
const faint = 'rgba(255,255,255,0.38)';

function useAppear() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [v]);
  return { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [.97, 1] }) }] };
}

/** Clear frosted glass, no border. */
export function Glass({ children, style }: PropsWithChildren<{ style?: object }>) {
  const appear = useAppear();
  return <Animated.View style={[g.wrap, appear, style]}>
    <BlurView intensity={38} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.06)' }]} />
    <View style={{ padding: 22, gap: 14 }}>{children}</View>
  </Animated.View>;
}

function Kicker({ children }: PropsWithChildren) {
  return <Text style={g.kicker}>{children}</Text>;
}
function Field({ label, value, hint }: { label: string; value?: string; hint?: string }) {
  return <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12 }}>
    <Text style={g.label}>{label}</Text>
    <Text style={[g.field, !value && { color: faint }]} numberOfLines={1}>{value || hint}</Text>
  </View>;
}
function Words({ text, live, hint }: { text: string; live?: string; hint: string }) {
  const theme = useHeluxTheme();
  const shown = live || text;
  return <Text style={[g.words, !shown && { color: faint }]}>
    {shown || hint}{live ? <Text style={{ color: theme.light }}> ▍</Text> : null}
  </Text>;
}
function Say({ children }: PropsWithChildren) {
  return <Text style={g.say}>{children}</Text>;
}

export type TextFlow = { kind: 'text'; step: 'to' | 'body' | 'confirm' | 'sent'; to?: { name: string; phone: string };
  body: string; live: string; status?: string; demo?: boolean };
export type EmailFlow = { kind: 'email'; step: 'to' | 'subject' | 'body' | 'confirm' | 'sent'; to: string; subject: string;
  body: string; live: string; status?: string };
export type PhoneFlow = { kind: 'phone'; live: string; status?: string };
export type ContactsFlow = { kind: 'contacts'; speed: 0 | 1 | 2 | 3; demo?: boolean };
export type Flow = TextFlow | EmailFlow | PhoneFlow | ContactsFlow;

export function TextGlass({ flow }: { flow: TextFlow }) {
  return <Glass>
    <Kicker>TEXT</Kicker>
    <Field label="To" value={flow.to?.name} hint={flow.step === 'to' ? (flow.live || 'Say a name…') : ''} />
    <Words text={flow.body} live={flow.step === 'body' ? flow.live : ''} hint={flow.step === 'to' ? ' ' : 'Say your message…'} />
    <Say>{flow.status || (flow.step === 'confirm' ? 'Say “send” — or “cancel”' : flow.step === 'sent' ? 'Sent' : ' ')}</Say>
  </Glass>;
}

export function EmailGlass({ flow }: { flow: EmailFlow }) {
  return <Glass>
    <Kicker>EMAIL</Kicker>
    <Field label="To" value={flow.to} hint={flow.step === 'to' ? (flow.live || 'Say a name…') : ''} />
    <Field label="Subject" value={flow.subject} hint={flow.step === 'subject' ? (flow.live || 'Say the subject…') : ''} />
    <Words text={flow.body} live={flow.step === 'body' ? flow.live : ''} hint={flow.step === 'body' ? 'Say your message…' : ' '} />
    <Say>{flow.status || (flow.step === 'confirm' ? 'Say “send” — or “cancel”' : ' ')}</Say>
  </Glass>;
}

export function PhoneGlass({ flow }: { flow: PhoneFlow }) {
  return <Glass>
    <Kicker>CALL</Kicker>
    <Words text="" live={flow.live} hint="Who do you want to call?" />
    <Say>{flow.status || 'Say a name or a number'}</Say>
  </Glass>;
}

const SPEEDS = [0, 22, 48, 110]; // px per second: stopped, slow, normal, fast
const ROW = 64;

/**
 * Contacts roll by on their own. "stop" stops them, "slow down" / "speed it up" change pace,
 * then "call <name>" places the call. The name in the centre band is the one in focus.
 */
export function ContactsReel({ contacts, speed, demoNames }: { contacts: readonly InterpreterContact[]; speed: number; demoNames?: string[] }) {
  const theme = useHeluxTheme();
  const names = (demoNames ?? contacts.map(c => c.displayName)).filter(Boolean);
  const list = names.length ? [...names, ...names, ...names] : [];
  const scroller = useRef<ScrollView>(null);
  const offset = useRef(0);
  const [focus, setFocus] = useState(0);
  const [height, setHeight] = useState(600);
  const appear = useAppear();

  useEffect(() => {
    if (!names.length) return;
    let frame = 0; let last = Date.now();
    const loop = () => {
      const now = Date.now(); const dt = Math.min(.05, (now - last) / 1000); last = now;
      const pxs = SPEEDS[speed] ?? 0;
      if (pxs) {
        offset.current += pxs * dt;
        const cycle = names.length * ROW;
        if (offset.current >= cycle * 2) offset.current -= cycle;
        scroller.current?.scrollTo({ y: offset.current, animated: false });
        setFocus(Math.round((offset.current + height / 2 - ROW / 2) / ROW));
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [speed, names.length, height]);

  return <Animated.View style={[StyleSheet.absoluteFill, appear]} onLayout={e => setHeight(e.nativeEvent.layout.height)}>
    <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFill} />
    <ScrollView ref={scroller} scrollEnabled={false} showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingVertical: height / 2 - ROW / 2 }}>
      {list.map((name, i) => {
        const d = Math.abs(i - focus);
        return <View key={i} style={{ height: ROW, justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ fontFamily: 'SpaceGroteskSemibold', fontSize: d === 0 ? 34 : 26, color: d === 0 ? ink : d === 1 ? soft : faint,
            opacity: d > 4 ? .15 : 1 }} numberOfLines={1}>{name}</Text>
        </View>;
      })}
    </ScrollView>
    <View pointerEvents="none" style={{ position: 'absolute', left: 28, right: 28, top: height / 2 - ROW / 2, height: ROW,
      borderRadius: 22, backgroundColor: `rgba(${theme.rgb},0.14)` }} />
    <Text style={[g.say, { position: 'absolute', bottom: 54, left: 0, right: 0 }]}>
      {speed ? '“stop” · “slow down” · “speed it up”' : 'Say “call” and the name'}
    </Text>
  </Animated.View>;
}

/** Best contact for a spoken name ("Mom", "call John Smith", "John"). */
export function findContact(contacts: readonly InterpreterContact[], spoken: string) {
  const want = spoken.toLowerCase().replace(/[.!?,]/g, '').replace(/^(to|for)\s+/, '').trim();
  if (!want) return undefined;
  const score = (c: InterpreterContact) => {
    const names = [c.displayName, c.givenName, c.familyName, `${c.givenName ?? ''} ${c.familyName ?? ''}`]
      .filter(Boolean).map(n => n!.toLowerCase().trim());
    if (names.includes(want)) return 3;
    if (names.some(n => n.startsWith(want) || want.startsWith(n))) return 2;
    if (names.some(n => n.includes(want))) return 1;
    return 0;
  };
  return [...contacts].map(c => [score(c), c] as const).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0])[0]?.[1];
}

/** "john at gmail dot com" → "john@gmail.com" */
export function spokenEmail(words: string) {
  return words.toLowerCase().replace(/\s+at\s+/g, '@').replace(/\s+dot\s+/g, '.').replace(/\s+/g, '');
}

const g = StyleSheet.create({
  wrap: { position: 'absolute', left: 18, right: 18, top: '30%', borderRadius: 28, overflow: 'hidden' },
  kicker: { fontFamily: 'SpaceGroteskSemibold', fontSize: 11, letterSpacing: 2.6, color: 'rgba(255,255,255,0.55)' },
  label: { fontFamily: 'InterRegular', fontSize: 13, color: faint, width: 58 },
  field: { flex: 1, fontFamily: 'InterSemibold', fontSize: 17, color: ink },
  words: { fontFamily: 'InterRegular', fontSize: 22, lineHeight: 30, color: ink, minHeight: 60 },
  say: { fontFamily: 'InterRegular', fontSize: 12.5, color: faint, textAlign: 'center' },
});
