import { type InterpreterContact } from '@reign/phone-engine';
import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { CATEGORIES, CRM_GROUPS, type Category, type CrmGroup } from './contactBook';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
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
export function Glass({ children, style, onClose }: PropsWithChildren<{ style?: object; onClose?: () => void }>) {
  const appear = useAppear();
  return <Animated.View style={[g.wrap, appear, style]}>
    <BlurView intensity={38} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.06)' }]} />
    <View style={{ padding: 22, paddingRight: 44, gap: 14 }}>{children}</View>
    {onClose && <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={14}
      style={{ position: 'absolute', top: 12, right: 12, padding: 4 }}>
      <Ionicons name="close" size={22} color="rgba(255,255,255,0.7)" />
    </Pressable>}
  </Animated.View>;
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

export type TextFlow = { kind: 'text'; step: 'to' | 'body' | 'confirm' | 'sent' | 'chat'; to?: { name: string; phone: string };
  body: string; live: string; status?: string; demo?: boolean };
export type EmailFlow = { kind: 'email'; step: 'to' | 'subject' | 'body' | 'confirm' | 'sent'; to: string; subject: string;
  body: string; live: string; status?: string };
export type PhoneFlow = { kind: 'phone'; live: string; status?: string };
export type ContactsFlow = { kind: 'contacts'; speed: 0 | 1 | 2 | 3; demo?: boolean; category: Category | null;
  adding?: boolean; addTo?: Category; picked?: ContactRow;
  /** CRM card: which of the CRM's groups is showing (chosen from the CRM card's plus). */
  crmGroup?: CrmGroup };
export type Flow = TextFlow | EmailFlow | PhoneFlow | ContactsFlow;

export function TextGlass({ flow, onClose }: { flow: TextFlow; onClose: () => void }) {
  // Just the words on the glass — no labels. You already told Helux who it's to.
  return <Glass onClose={onClose}>
    <Words text={flow.step === 'to' ? '' : flow.body} live={flow.live} hint={flow.step === 'to' ? 'Who is it to?' : 'Say your message…'} />
    <Say>{flow.status || (flow.step === 'confirm' ? 'Say “send” — or “cancel”' : flow.step === 'sent' ? 'Sent' : ' ')}</Say>
  </Glass>;
}

export function EmailGlass({ flow, onClose }: { flow: EmailFlow; onClose: () => void }) {
  return <Glass onClose={onClose}>
    <Field label="To" value={flow.to} hint={flow.step === 'to' ? (flow.live || 'Say a name…') : ''} />
    <Field label="Subject" value={flow.subject} hint={flow.step === 'subject' ? (flow.live || 'Say the subject…') : ''} />
    <Words text={flow.body} live={flow.step === 'body' ? flow.live : ''} hint={flow.step === 'body' ? 'Say your message…' : ' '} />
    <Say>{flow.status || (flow.step === 'confirm' ? 'Say “send” — or “cancel”' : ' ')}</Say>
  </Glass>;
}

export function PhoneGlass({ flow, onClose }: { flow: PhoneFlow; onClose: () => void }) {
  return <Glass onClose={onClose}>
    <Words text="" live={flow.live} hint="Who do you want to call?" />
    <Say>{flow.status || 'Say a name or a number'}</Say>
  </Glass>;
}

const SPEEDS = [0, 22, 48, 110]; // px per second: stopped, slow, normal, fast
const ROW = 66;

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0] : '')).toUpperCase() || '#';
}

export type ContactRow = { id: string; name: string; phone: string; photo?: string; tag?: string };

/**
 * Contacts open on four category boxes — Favorites, Business, Personal, Customers — each with ＋ (add someone
 * straight into it) and ⌄ (open it). Opening one blurs the screen and shows only that section, rolling when it's
 * long. No divider lines; the list always ends with one empty "Add contact" bubble.
 */
export function ContactsReel({ rows, counts, labels, onRename, speed, category, onCategory, onAdd, onPick, onClose, crmGroup, onCrmGroup }: {
  rows: ContactRow[]; counts: Record<Category, number>; labels: Partial<Record<Category, string>>;
  /** Long-press a section to give it your own name. */
  onRename: (c: Category) => void; speed: number; category: Category | null;
  onCategory: (c: Category | null) => void; onAdd: (c: Category) => void; onPick: (row: ContactRow) => void; onClose: () => void;
  crmGroup?: CrmGroup; onCrmGroup: (g: CrmGroup) => void;
}) {
  const theme = useHeluxTheme();
  const sorted = [...rows].filter(r => r.name).sort((a, b) => a.name.localeCompare(b.name));
  const roll = sorted.length > 7;
  const ADD: ContactRow = { id: '__add__', name: '', phone: '' };
  const list = roll ? [...sorted, ADD, ...sorted, ADD, ...sorted, ADD] : [...sorted, ADD];
  const scroller = useRef<ScrollView>(null);
  const offset = useRef(0);
  const appear = useAppear();

  useEffect(() => { offset.current = 0; scroller.current?.scrollTo({ y: 0, animated: false }); }, [category]);
  useEffect(() => {
    if (!roll || !category) return;
    let frame = 0; let last = Date.now();
    const loop = () => {
      const now = Date.now(); const dt = Math.min(.05, (now - last) / 1000); last = now;
      const pxs = SPEEDS[speed] ?? 0;
      if (pxs) {
        offset.current += pxs * dt;
        const cycle = (sorted.length + 1) * ROW; // each pass ends with the Add contact bubble
        if (offset.current >= cycle * 2) offset.current -= cycle;
        scroller.current?.scrollTo({ y: offset.current, animated: false });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [speed, sorted.length, roll, category]);

  const nameOf = (c: Category) => labels[c] || CATEGORIES.find(x => x.key === c)!.label;
  const label = category === 'crm' && crmGroup ? CRM_GROUPS.find(g => g.key === crmGroup)!.label : category ? nameOf(category) : 'Categories';
  const [groupsOpen, setGroupsOpen] = useState(false);
  const header = <View style={{ marginTop: 62, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center' }}>
    {category && <Pressable accessibilityRole="button" accessibilityLabel="Back to categories" onPress={() => onCategory(null)} hitSlop={10} style={{ paddingRight: 6 }}>
      <Ionicons name="chevron-back" size={26} color={ink} />
    </Pressable>}
    <Text style={{ flex: 1, fontFamily: 'SpaceGroteskSemibold', fontSize: 34, color: ink }}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Close contacts" onPress={onClose} hitSlop={10} style={{ padding: 6 }}>
      <Ionicons name="close" size={26} color="rgba(255,255,255,0.7)" />
    </Pressable>
  </View>;

  // Landing: the four category boxes.
  const [nameW, setNameW] = useState(0);
  if (!category) return <Animated.View style={[StyleSheet.absoluteFill, appear]}>
    {/* No frost on the landing: Helux sits clear above the cards. */}
    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(3,5,10,0.42)' }]} />
    {header}
    <View style={{ flex: 1, paddingHorizontal: 22, paddingTop: 170, paddingBottom: 120, gap: 18 }}>
      {CATEGORIES.map(c => <Pressable key={c.key} onPress={() => onCategory(c.key)} onLongPress={() => onRename(c.key)} accessibilityRole="button" accessibilityLabel={`Open ${nameOf(c.key)}. Hold to rename`}
        style={({ pressed }) => ({ height: 60, borderRadius: 18, paddingLeft: 20, paddingRight: 6, flexDirection: 'row', alignItems: 'center',
          overflow: 'hidden', borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.2)',
          backgroundColor: pressed ? `rgba(${theme.rgb},0.18)` : 'rgba(255,255,255,0.035)' })}>
        {/* Glass: a light frost inside each box, with a soft sheen along the top edge. */}
        <BlurView intensity={14} tint="light" style={[StyleSheet.absoluteFill, { opacity: 0.25 }]} />
        {/* Name, then the arrow right after it — the arrows line up across all four boxes; plus at the end. */}
        <Text onLayout={e => { const w = e.nativeEvent.layout.width; setNameW(m => (w > m ? w : m)); }}
          style={{ fontFamily: 'SpaceGroteskSemibold', fontSize: 18, letterSpacing: 0.2, color: 'rgba(255,255,255,0.94)', minWidth: nameW }}>{nameOf(c.key)}</Text>
        <Pressable onPress={() => onCategory(c.key)} hitSlop={10} style={{ paddingHorizontal: 6, paddingVertical: 8 }} accessibilityLabel={`Open ${c.label}`}>
          <Ionicons name="chevron-down" size={14} color="rgba(255,255,255,0.5)" />
        </Pressable>
        <Pressable onPress={() => (c.key === 'crm' ? setGroupsOpen(o => !o) : onAdd(c.key))} hitSlop={10} style={{ padding: 8, marginLeft: 'auto' }}
          accessibilityLabel={c.key === 'crm' ? 'Show the CRM groups' : `Add to ${c.label}`}>
          <Ionicons name={c.key === 'crm' && groupsOpen ? 'remove' : 'add'} size={22} color="rgba(255,255,255,0.8)" />
        </Pressable>
      </Pressable>)}
      {/* The CRM's own groups — hidden until the CRM card's plus is tapped. Tap one to get that feed. */}
      {groupsOpen && <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6, marginTop: -6 }}>
        {CRM_GROUPS.map(g => <Pressable key={g.key} hitSlop={8} onPress={() => { setGroupsOpen(false); onCrmGroup(g.key); }}>
          <Text style={{ fontFamily: 'InterMedium', fontSize: 12.5, color: crmGroup === g.key ? ink : 'rgba(255,255,255,0.72)' }}>{g.label}</Text>
        </Pressable>)}
      </View>}
    </View>
  </Animated.View>;

  const addBubble = (key: number) => <Pressable key={key} onPress={() => onAdd(category)} style={{ height: ROW, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 22, gap: 14 }}>
    <View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="add" size={22} color={ink} />
    </View>
    <Text style={{ fontFamily: 'InterRegular', fontSize: 16, color: soft }}>Add contact</Text>
  </Pressable>;

  return <Animated.View style={[StyleSheet.absoluteFill, appear]}>
    <BlurView intensity={42} tint="dark" style={StyleSheet.absoluteFill} />
    {header}
    <ScrollView ref={scroller} scrollEnabled={!roll || !speed} showsVerticalScrollIndicator={false} style={{ flex: 1, marginTop: 10 }}
      contentContainerStyle={{ paddingBottom: 110 }}>
      {list.map((row, i) => row.id === '__add__' ? addBubble(i) : <Pressable key={i} onPress={() => onPick(row)}
        style={{ height: ROW, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 22, gap: 14 }}>
        {row.photo
          ? <Image source={{ uri: row.photo }} style={{ width: 44, height: 44, borderRadius: 22 }} />
          : <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: `rgba(${theme.rgb},0.35)`, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: 'InterSemibold', fontSize: 16, color: ink }}>{initials(row.name)}</Text>
          </View>}
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text style={{ fontFamily: 'InterSemibold', fontSize: 17, color: ink }} numberOfLines={1}>{row.name}</Text>
          {!!(row.phone || row.tag) && <Text style={{ fontFamily: 'InterRegular', fontSize: 13, color: soft }} numberOfLines={1}>
            {[row.phone, row.tag].filter(Boolean).join('  ·  ')}</Text>}
        </View>
      </Pressable>)}
    </ScrollView>
  </Animated.View>;
}

/** Add someone you just met — pick where they go first, then name and number. */
export function AddContactGlass({ initial, phoneContacts, onSave, onPlace, onClose }: {
  initial: Category; phoneContacts: ContactRow[];
  onSave: (entry: { name: string; phone: string; email: string; category: Category }) => void;
  /** Someone already in the phone's contacts → just place them in the category. */
  onPlace: (row: ContactRow, category: Category) => void; onClose: () => void;
}) {
  const theme = useHeluxTheme();
  const [category, setCategory] = useState<Category>(initial);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const input = { height: 46, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', color: ink, paddingHorizontal: 14, fontFamily: 'InterRegular', fontSize: 16 } as const;
  return <Glass onClose={onClose} style={{ top: '18%' }}>
    <Text style={{ fontFamily: 'SpaceGroteskSemibold', fontSize: 22, color: ink }}>New contact</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {CATEGORIES.map(c => {
        const on = c.key === category;
        return <Pressable key={c.key} onPress={() => setCategory(c.key)} style={{ paddingHorizontal: 14, height: 36, borderRadius: 999, justifyContent: 'center',
          backgroundColor: on ? `rgba(${theme.rgb},0.45)` : 'rgba(255,255,255,0.07)' }}>
          <Text style={{ fontFamily: on ? 'InterSemibold' : 'InterRegular', fontSize: 13, color: on ? ink : soft }}>{c.label}</Text>
        </Pressable>;
      })}
    </View>
    <TextInput value={name} onChangeText={setName} placeholder="Name — or search your phone contacts" placeholderTextColor={faint} style={input} autoFocus />
    {name.trim().length > 1 && phoneContacts.filter(r => r.name.toLowerCase().includes(name.trim().toLowerCase())).slice(0, 4).map(r =>
      <Pressable key={r.id} onPress={() => onPlace(r, category)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
        <Ionicons name="person-add" size={18} color={theme.light} />
        <Text style={{ color: ink, fontFamily: 'InterSemibold', fontSize: 15, flex: 1 }} numberOfLines={1}>{r.name}</Text>
        <Text style={{ color: soft, fontSize: 13 }}>{r.phone}</Text>
      </Pressable>)}
    <TextInput value={phone} onChangeText={setPhone} placeholder="Phone" placeholderTextColor={faint} keyboardType="phone-pad" style={input} />
    <TextInput value={email} onChangeText={setEmail} placeholder="Email (optional)" placeholderTextColor={faint} keyboardType="email-address" autoCapitalize="none" style={input} />
    <Pressable disabled={!name.trim() || !phone.trim()} onPress={() => onSave({ name: name.trim(), phone: phone.trim(), email: email.trim(), category })}
      style={{ height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent, opacity: !name.trim() || !phone.trim() ? .4 : 1 }}>
      <Text style={{ fontFamily: 'InterSemibold', fontSize: 16, color: ink }}>Save</Text>
    </Pressable>
  </Glass>;
}

/** Tap a contact: call, text, or move them to another category. */
export function ContactCard({ row, category, onCall, onText, onPlace, onClose }: {
  row: ContactRow; category: Category; onCall: () => void; onText: () => void; onPlace: (c: Category) => void; onClose: () => void;
}) {
  const theme = useHeluxTheme();
  return <Glass onClose={onClose}>
    <Text style={{ fontFamily: 'SpaceGroteskSemibold', fontSize: 24, color: ink }}>{row.name}</Text>
    {!!row.phone && <Text style={{ fontFamily: 'InterRegular', fontSize: 15, color: soft }}>{row.phone}</Text>}
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {[['call', 'Call', onCall], ['chatbubble', 'Text', onText]].map(([icon, label, fn]) =>
        <Pressable key={label as string} onPress={fn as () => void} style={{ flex: 1, height: 48, borderRadius: 16, flexDirection: 'row', gap: 8,
          alignItems: 'center', justifyContent: 'center', backgroundColor: `rgba(${theme.rgb},0.4)` }}>
          <Ionicons name={icon as 'call'} size={18} color={ink} /><Text style={{ fontFamily: 'InterSemibold', fontSize: 15, color: ink }}>{label as string}</Text>
        </Pressable>)}
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {CATEGORIES.map(c => {
        const on = c.key === category;
        return <Pressable key={c.key} onPress={() => onPlace(c.key)} style={{ paddingHorizontal: 12, height: 32, borderRadius: 999, justifyContent: 'center',
          backgroundColor: on ? `rgba(${theme.rgb},0.45)` : 'rgba(255,255,255,0.07)' }}>
          <Text style={{ fontFamily: on ? 'InterSemibold' : 'InterRegular', fontSize: 12.5, color: on ? ink : soft }}>{c.label}</Text>
        </Pressable>;
      })}
    </View>
  </Glass>;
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
