import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { HeluxOrb } from '../orb/HeluxOrb';
import { useHeluxTheme } from '../theme';

/*
 * "Helux, help me respond": Helux comes to the centre and frosts everything behind him (the messages too) for a
 * short conversation — how do you want to come across? — then offers three drafts. Incoming texts pause meanwhile.
 * No boxes or borders: just Helux, his words, your reply bubble and the drafts floating on the frost.
 */
/*
 * Flow: "Helux, help me respond" → he comes to the centre with his sound → "Let me take a look. Tell me when I've
 * read enough." → the conversation scrolls back under him, lighting each message he reads → you say "enough" →
 * he frosts the screen, thinks, gives a couple of replies → "If these don't work, tell me how you feel." → your
 * feelings shape a better pair → tap or "use the first one" → it goes in the message and he shrinks back.
 */
export type Helping = { stage: 'reading' | 'ask' | 'drafting' | 'drafts'; question: string; guide?: string; drafts: string[]; live?: string; read?: string };
const STYLES = ['Warm', 'Quick', 'Professional', 'Say no nicely'];
const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.7)';

export function HelpGlass({ helping, onGuide, onPick, onMore, onClose }: {
  helping: Helping; onGuide: (guide: string) => void; onPick: (i: number) => void; onMore: () => void; onClose: () => void;
}) {
  const theme = useHeluxTheme();
  const { height } = useWindowDimensions();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [v]);
  if (helping.stage === 'reading') return <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: 40, opacity: v }]}>
    {/* No frost yet — the messages stay clear below him while he reads them. */}
    <HeluxOrb bare big={1.8} label="H" fontPx={560} square color={theme.accent} focus talking />
    <View pointerEvents="none" style={{ position: 'absolute', left: 22, right: 22, top: height * 0.4, alignItems: 'center' }}>
      <Text style={s.label}>HELUX</Text>
      <Text style={[s.helux, { textAlign: 'center' }]}>{helping.question}</Text>
      {!!helping.live && <View style={{ marginTop: 8, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, borderBottomRightRadius: 6,
        backgroundColor: `rgba(${theme.rgb},0.85)` }}><Text style={{ color: ink, fontSize: 15 }}>{helping.live}</Text></View>}
    </View>
    <Pressable onPress={onClose} hitSlop={14} style={{ position: 'absolute', top: 58, right: 18, padding: 4 }} accessibilityLabel="Close">
      <Ionicons name="close" size={24} color={soft} />
    </Pressable>
  </Animated.View>;
  return <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 40, opacity: v }]}>
    <BlurView intensity={55} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,7,13,0.35)' }]} />
    {/* Helux himself, clear and in front of the frost */}
    <HeluxOrb bare big={1.8} label="H" fontPx={560} square color={theme.accent} focus talking={helping.stage !== 'drafts'} />
    <Pressable onPress={onClose} hitSlop={14} style={{ position: 'absolute', top: 58, right: 18, padding: 4 }} accessibilityLabel="Close">
      <Ionicons name="close" size={24} color={soft} />
    </Pressable>
    <ScrollView style={{ position: 'absolute', left: 0, right: 0, top: height * 0.5, bottom: 90 }}
      contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }} showsVerticalScrollIndicator={false}>
      {!helping.guide && <><Text style={s.label}>HELUX</Text>
      <Text style={s.helux}>{helping.question}</Text></>}
      {helping.stage === 'ask' && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18 }}>
        {STYLES.map(st => <Pressable key={st} onPress={() => onGuide(st)} hitSlop={8}>
          <Text style={{ color: ink, fontSize: 14.5, fontFamily: 'InterSemibold' }}>{st}</Text>
        </Pressable>)}
      </View>}
      {!!(helping.guide || helping.live) && <View style={{ alignSelf: 'flex-end', maxWidth: '86%', paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18,
        borderBottomRightRadius: 6, backgroundColor: `rgba(${theme.rgb},0.85)` }}>
        <Text style={{ color: ink, fontSize: 15.5 }}>{helping.guide || helping.live}</Text>
      </View>}
      {helping.stage === 'drafting' && <Text style={[s.helux, { color: soft }]}>{helping.guide ? 'Got it. Give me a second…' : 'Give me a second…'}</Text>}
      {helping.stage === 'drafts' && <>
        <Text style={s.label}>HELUX</Text>
        <Text style={s.helux}>{helping.guide ? 'Got it. Try these.' : "Here are a couple I came up with. If these don't work, tell me how you feel."}</Text>
        {helping.drafts.map((d, i) => <Pressable key={i} onPress={() => onPick(i)} style={{ flexDirection: 'row', gap: 10 }}>
          <Text style={{ color: theme.light, fontFamily: 'InterSemibold', fontSize: 15 }}>{i + 1}</Text>
          <Text style={{ flex: 1, color: ink, fontSize: 16, lineHeight: 22 }}>{d}</Text>
        </Pressable>)}
        <Pressable onPress={onMore} hitSlop={8}><Text style={{ color: soft, fontSize: 13.5 }}>Something different — or just tell me how you feel</Text></Pressable>
      </>}
    </ScrollView>
  </Animated.View>;
}
const s = StyleSheet.create({
  label: { color: '#9DBBFF', fontSize: 11, letterSpacing: 2, fontFamily: 'InterSemibold' },
  helux: { color: '#FFFFFF', fontSize: 17, lineHeight: 24, fontFamily: 'InterRegular' },
});
