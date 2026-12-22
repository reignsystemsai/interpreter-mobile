import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import * as Calendar from 'expo-calendar';
import * as Print from 'expo-print';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { emailCallNotes } from '../workspace/helixCore';
import { loadNotes, notesHtml, type CallDate, type CallNotes, type Live } from './aiCall';
import { PLUS_ZONE } from './HeluxPlus';

/*
 * AI-assisted business calls. During the call: one slim glass strip at the top — "Helux is listening", the latest
 * coaching tip, and any dates said on the call with a one-tap "Add to calendar". After the call: the notes on
 * frost (summary, key points, dates, notes, next steps) with "Email me the PDF". No boxes beyond the glass.
 */
const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.68)';
const whenText = (d: CallDate) => { const t = new Date(d.when); return isNaN(+t) ? d.when : t.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };

export async function addToCalendar(d: CallDate, withName: string) {
  const { status } = await Calendar.requestCalendarPermissionsAsync();
  if (status !== 'granted') return 'Calendar access is off.';
  const start = new Date(d.when);
  if (isNaN(+start)) return 'That time wasn’t clear enough to add.';
  const cal = await Calendar.getDefaultCalendarAsync().catch(async () => (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).find(c => c.allowsModifications));
  if (!cal) return 'No calendar to add to.';
  await Calendar.createEventAsync(cal.id, { title: d.title, startDate: start, endDate: new Date(+start + 30 * 60000), notes: `From your Helux call with ${withName}.` });
  return 'Added to your calendar.';
}

export function AiCallStrip({ live, starting, peer }: { live: Live | null; starting: boolean; peer: string }) {
  const safe = useSafeAreaInsets();
  const [added, setAdded] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.5, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true })]));
    loop.start(); return () => loop.stop();
  }, [pulse]);
  return <View pointerEvents="box-none" style={{ position: 'absolute', top: safe.top + 8, left: 12, right: 12, zIndex: 55 }}>
    <View style={{ borderRadius: 18, overflow: 'hidden', paddingHorizontal: 14, paddingVertical: 10, gap: 6,
      borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)', backgroundColor: 'rgba(8,12,22,0.35)' }}>
      <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Animated.View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#5B8CFF', opacity: pulse }} />
        <Text style={{ color: '#9DBBFF', fontSize: 10.5, letterSpacing: 1.8, fontFamily: 'InterSemibold' }}>
          {starting ? 'HELUX IS JOINING TO LISTEN…' : 'HELUX IS LISTENING · BUSINESS MODE'}</Text>
      </View>
      {!!live?.tip && <Text style={{ color: ink, fontSize: 14.5, lineHeight: 20 }}>{live.tip}</Text>}
      {(live?.dates ?? []).slice(-2).map(d => <View key={d.title + d.when} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name="calendar-outline" size={15} color={soft} />
        <Text style={{ flex: 1, color: soft, fontSize: 13 }} numberOfLines={1}>{d.title} · {whenText(d)}</Text>
        <Pressable hitSlop={8} disabled={added.includes(d.title + d.when)} onPress={async () => {
          try { setMsg(await addToCalendar(d, peer)); setAdded(a => [...a, d.title + d.when]); } catch { setMsg('Couldn’t add it.'); }
          setTimeout(() => setMsg(''), 2500);
        }}><Text style={{ color: ink, fontSize: 13, fontFamily: 'InterSemibold' }}>{added.includes(d.title + d.when) ? 'Added' : 'Add'}</Text></Pressable>
      </View>)}
      {!!msg && <Text style={{ color: soft, fontSize: 12 }}>{msg}</Text>}
    </View>
  </View>;
}

/** Emails the notes with a PDF. If the PDF can't be made, the email still goes. Gives back the address, or null. */
export async function mailNotes(notes: CallNotes) {
  const html = notesHtml(notes);
  const pdf = await Print.printToFileAsync({ html, base64: true }).catch(() => undefined);
  return emailCallNotes(`Helux call notes — ${notes.with}`, html, pdf?.base64 ?? '', `Helux call notes - ${notes.with}.pdf`);
}

/** Every saved call, newest first. */
export function SavedCallsGlass({ onOpen, onClose }: { onOpen: (n: CallNotes) => void; onClose: () => void }) {
  const safe = useSafeAreaInsets();
  const [list] = useState(loadNotes);
  return <View style={[StyleSheet.absoluteFill, { zIndex: 50 }]}>
    <BlurView intensity={34} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: safe.top + 14, paddingHorizontal: 22 }}>
      <Text style={{ flex: 1, fontFamily: 'SpaceGroteskSemibold', fontSize: 28, color: ink }}>Saved calls</Text>
      <Pressable onPress={onClose} hitSlop={12} style={{ padding: 4 }} accessibilityLabel="Close"><Ionicons name="close" size={24} color={soft} /></Pressable>
    </View>
    <ScrollView contentContainerStyle={{ padding: 22, paddingBottom: PLUS_ZONE + safe.bottom + 40, gap: 22 }} showsVerticalScrollIndicator={false}>
      {!list.length && <Text style={{ color: soft, fontSize: 15.5 }}>No saved calls yet. After a call, say “save this conversation.”</Text>}
      {list.map(n => <Pressable key={n.id} onPress={() => onOpen(n)} accessibilityRole="button" style={({ pressed }) => ({ gap: 3, opacity: pressed ? 0.6 : 1 })}>
        <Text style={{ color: ink, fontFamily: 'SpaceGroteskSemibold', fontSize: 19 }} numberOfLines={1}>{n.with}</Text>
        <Text style={{ color: soft, fontSize: 13 }}>{new Date(n.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</Text>
        {!!n.summary && <Text style={{ color: soft, fontSize: 14.5, lineHeight: 20 }} numberOfLines={2}>{n.summary}</Text>}
      </Pressable>)}
    </ScrollView>
  </View>;
}

export function CallNotesGlass({ notes, onClose }: { notes: CallNotes | 'writing'; onClose: () => void }) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const [status, setStatus] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const [whole, setWhole] = useState(false);
  const section = (title: string, items: string[]) => items.length ? <View style={{ gap: 6 }}>
    <Text style={s.label}>{title}</Text>
    {items.map((i, k) => <Text key={k} style={s.line}>•  {i}</Text>)}
  </View> : null;
  return <View style={[StyleSheet.absoluteFill, { zIndex: 50 }]}>
    <BlurView intensity={34} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: safe.top + 14, paddingHorizontal: 22 }}>
      <Text style={{ flex: 1, fontFamily: 'SpaceGroteskSemibold', fontSize: 28, color: ink }}>Call notes</Text>
      <Pressable onPress={onClose} hitSlop={12} style={{ padding: 4 }} accessibilityLabel="Close"><Ionicons name="close" size={24} color={soft} /></Pressable>
    </View>
    {notes === 'writing'
      ? <Text style={{ margin: 22, color: soft, fontSize: 15 }}>Helux is writing up the call…</Text>
      : <ScrollView contentContainerStyle={{ padding: 22, paddingBottom: PLUS_ZONE + safe.bottom + 40, gap: 18 }} showsVerticalScrollIndicator={false}>
        <Text style={{ color: soft, fontSize: 13 }}>With {notes.with} · {new Date(notes.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</Text>
        {!!notes.summary && <Text style={{ color: ink, fontSize: 16, lineHeight: 23 }}>{notes.summary}</Text>}
        {section('KEY POINTS', notes.key_points)}
        {notes.dates.length > 0 && <View style={{ gap: 8 }}>
          <Text style={s.label}>DATES</Text>
          {notes.dates.map(d => <View key={d.title + d.when} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={[s.line, { flex: 1 }]}>{d.title} · {whenText(d)}</Text>
            <Pressable hitSlop={8} onPress={async () => { try { setStatus(await addToCalendar(d, notes.with)); setAdded(a => [...a, d.title + d.when]); } catch { setStatus('Couldn’t add it.'); } }}>
              <Text style={{ color: theme.light, fontFamily: 'InterSemibold', fontSize: 13.5 }}>{added.includes(d.title + d.when) ? 'Added' : 'Add to calendar'}</Text>
            </Pressable>
          </View>)}
        </View>}
        {section('NOTES', notes.notes)}
        {section('NEXT STEPS', notes.next_steps)}
        {!!notes.transcript && <Pressable onPress={() => setWhole(o => !o)} hitSlop={8} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ color: ink, fontSize: 15.5, fontFamily: 'InterMedium' }}>Full conversation</Text><Ionicons name={whole ? 'chevron-up' : 'chevron-down'} size={18} color={soft} />
        </Pressable>}
        {whole && notes.transcript!.split('\n').map((l, k) => <Text key={k} selectable style={s.line}>{l}</Text>)}
        <Pressable onPress={async () => {
          setStatus('Making the PDF…');
          try {
            const to = await mailNotes(notes);
            setStatus(to ? `Emailed to ${to}.` : 'Couldn’t email it. Try again.');
          } catch { setStatus('Couldn’t email it just now.'); }
        }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
          <Ionicons name="mail-outline" size={20} color={ink} />
          <Text style={{ color: ink, fontSize: 15.5, fontFamily: 'InterMedium' }}>Email me the PDF</Text>
        </Pressable>
        {!!status && <Text style={{ color: soft, fontSize: 13 }}>{status}</Text>}
        <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11.5 }}>Written by Helux AI from the call. AI can be wrong — check anything important.</Text>
      </ScrollView>}
  </View>;
}
const s = StyleSheet.create({
  label: { color: '#9DBBFF', fontSize: 10.5, letterSpacing: 2, fontFamily: 'InterSemibold' },
  line: { color: ink, fontSize: 15, lineHeight: 21 },
});
