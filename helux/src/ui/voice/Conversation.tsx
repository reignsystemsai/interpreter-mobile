import Ionicons from '@expo/vector-icons/Ionicons';
import { type CallingProfile } from '@reign/phone-engine';
import { phoneRpc } from '@reign/phone-engine/src/services/supabase';
import * as Clipboard from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, AppState, FlatList, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { sendPlainText, rewriteText } from '../workspace/helixCore';
import { loadThread, saveThread, type LocalMessage, type ThreadPrefs } from './threadStore';

/*
 * A full text conversation, like any modern phone:
 * header (photo, name, number, call, video, ⋮ menu), the whole thread, and a composer with
 * + drawer (gallery, photos, GIFs, stickers, Magic Compose, files, location, contacts, schedule, notes),
 * emoji, voice, translate, clipboard, and a ⌄ to drop the keyboard and see the whole conversation.
 */

const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.62)';
const faint = 'rgba(255,255,255,0.38)';
const THEMES = ['#2F6BFF', '#D22630', '#7C4DFF', '#00A884', '#F59E0B', '#3A3F4B'];
const EMOJI = '😀😂😍🥰😎🤔😅😭🙏👍👏🙌🔥💯🎉❤️💙✨🏡🔑📞📅✅👀😴🤝💪🙂😉🤩🥳😬😇'.match(/./gu) ?? [];
const LANGS = ['Spanish', 'English', 'French', 'Portuguese', 'Haitian Creole', 'Chinese'];

type Row = { id: string; body: string; at: string; mine: boolean; pending?: boolean; kind?: 'sms' | 'helux' };
type Peer = { helux: string | null };

export function Conversation({ profile, phone, name, photo, normalize, onClose, onCall, onVideo, onAddPeople, listen }: {
  profile: CallingProfile; phone: string; name: string; photo?: string; normalize: (raw: string) => string;
  onClose: () => void; onCall: () => void; onVideo: () => void; onAddPeople: () => void;
  /** Start voice dictation; the app streams words back through the returned setter. */
  listen: (into: (words: string, done: boolean) => void) => void;
}) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const destination = useMemo(() => { try { return normalize(phone); } catch { return phone; } }, [phone, normalize]);
  const [prefs, setPrefsState] = useState<ThreadPrefs>(() => loadThread(destination));
  const setPrefs = (next: ThreadPrefs) => { setPrefsState(next); try { saveThread(destination, next); } catch {} };
  const [peer, setPeer] = useState<Peer | null>(null);
  const [remote, setRemote] = useState<Row[]>([]);
  const [draft, setDraft] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState<null | 'details' | 'theme' | 'notes' | 'translate' | 'schedule' | 'search'>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [attach, setAttach] = useState<{ uri: string; label: string } | null>(null);
  const input = useRef<TextInput>(null);
  const list = useRef<FlatList<Row>>(null);
  const bubble = prefs.theme ?? theme.accent;

  // Helux-to-Helux private thread (if they have Helux); otherwise regular SMS through helix-core.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const { data } = await phoneRpc('resolve_speak_device', { p_phone: destination });
        if (alive) setPeer({ helux: typeof data === 'string' && data !== profile.deviceId ? data : null });
      } catch { if (alive) setPeer({ helux: null }); }
    })();
    return () => { alive = false; };
  }, [destination, profile.deviceId]);
  const refresh = useCallback(async () => {
    if (!peer?.helux) return;
    const { data } = await phoneRpc('list_text_thread', { p_device_id: profile.deviceId, p_peer_id: peer.helux, p_before_id: null });
    if (Array.isArray(data)) setRemote((data as { id: string; sender_device_id: string; body: string; created_at: string }[])
      .map(m => ({ id: m.id, body: m.body, at: m.created_at, mine: m.sender_device_id === profile.deviceId, kind: 'helux' as const })));
  }, [peer?.helux, profile.deviceId]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 4000);
    return () => clearInterval(t);
  }, [refresh]);

  // Scheduled texts go out at their time while Helux is open.
  useEffect(() => {
    const t = setInterval(() => {
      const due = prefs.scheduled.filter(s => new Date(s.at).getTime() <= Date.now());
      if (!due.length) return;
      setPrefs({ ...prefs, scheduled: prefs.scheduled.filter(s => !due.includes(s)) });
      due.forEach(s => { void deliver(s.body); });
    }, 15000);
    return () => clearInterval(t);
  });

  const rows: Row[] = useMemo(() => {
    const all = [...remote, ...prefs.sms.map((m: LocalMessage) => ({ ...m, kind: 'sms' as const }))]
      .filter(m => !prefs.deletedBefore || m.at > prefs.deletedBefore)
      .filter(m => !query || m.body.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => a.at.localeCompare(b.at));
    return all;
  }, [remote, prefs.sms, prefs.deletedBefore, query]);

  async function deliver(body: string) {
    if (!body.trim() || prefs.blocked) return;
    setBusy(true); setStatus('');
    try {
      if (peer?.helux) {
        await phoneRpc('send_text', { p_device_id: profile.deviceId, p_peer_id: peer.helux, p_message_id: randomUUID(), p_body: body });
        await refresh();
      } else {
        await sendPlainText(destination, body);
        const latest = loadThread(destination);
        setPrefs({ ...latest, sms: [...latest.sms, { id: randomUUID(), body, at: new Date().toISOString(), mine: true, kind: 'sms' }] });
      }
    } catch (problem) {
      setStatus(problem instanceof Error ? problem.message : 'Not sent. Tap send to try again.');
      throw problem;
    } finally { setBusy(false); }
  }
  const send = async () => {
    const body = [draft.trim(), attach ? `📎 ${attach.label}` : ''].filter(Boolean).join('\n');
    if (!body) return;
    try { await deliver(body); setDraft(''); setAttach(null); } catch {}
    setTimeout(() => list.current?.scrollToEnd({ animated: true }), 200);
  };

  const closeTrays = () => { setDrawer(false); setEmoji(false); };
  const toggleDrawer = () => { if (drawer) { setDrawer(false); input.current?.focus(); } else { Keyboard.dismiss(); setEmoji(false); setDrawer(true); } };
  const toggleEmoji = () => { if (emoji) { setEmoji(false); input.current?.focus(); } else { Keyboard.dismiss(); setDrawer(false); setEmoji(true); } };

  const pickImage = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const r = camera ? await ImagePicker.launchCameraAsync({ quality: .8 }) : await ImagePicker.launchImageLibraryAsync({ quality: .8, mediaTypes: ['images', 'videos'] });
    if (!r.canceled && r.assets[0]) setAttach({ uri: r.assets[0].uri, label: r.assets[0].fileName ?? 'Photo' });
    setDrawer(false);
  };
  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (!r.canceled && r.assets[0]) setAttach({ uri: r.assets[0].uri, label: r.assets[0].name });
    setDrawer(false);
  };
  const shareLocation = async (live: boolean) => {
    setDrawer(false);
    const { status: s } = await Location.requestForegroundPermissionsAsync();
    if (s !== 'granted') return;
    const pos = await Location.getCurrentPositionAsync({});
    const link = `https://maps.google.com/?q=${pos.coords.latitude.toFixed(5)},${pos.coords.longitude.toFixed(5)}`;
    setDraft(d => `${d ? d + '\n' : ''}${live ? '📍 My location (live for the next hour): ' : '📍 My location: '}${link}`);
  };
  const shareContact = () => {
    setDrawer(false);
    Alert.prompt?.('Share a contact', 'Name and number', value => { if (value) setDraft(d => `${d ? d + '\n' : ''}👤 ${value}`); });
  };
  const magic = async () => {
    setDrawer(false);
    if (!draft.trim()) { setStatus('Type or say a message first, then use Magic Compose.'); return; }
    setStatus('Polishing…'); setDraft(await rewriteText(draft, 'magic')); setStatus('');
  };
  const translate = async (lang: string) => {
    setPanel(null);
    if (!draft.trim()) return;
    setStatus(`Translating to ${lang}…`); setDraft(await rewriteText(draft, `translate:${lang}`)); setStatus('');
  };
  const paste = async () => { const t = await Clipboard.getStringAsync(); if (t) setDraft(d => d + t); };
  const voice = () => { const start = draft; listen((words, done) => { setDraft((start ? start + ' ' : '') + words); if (done) input.current?.focus(); }); };
  const schedule = (minutes: number) => {
    setPanel(null);
    if (!draft.trim()) return;
    const at = new Date(Date.now() + minutes * 60000).toISOString();
    setPrefs({ ...prefs, scheduled: [...prefs.scheduled, { id: randomUUID(), body: draft.trim(), at }] });
    setDraft(''); setStatus(`Scheduled for ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`);
  };
  const star = (row: Row) => setPrefs({ ...prefs, starred: prefs.starred.includes(row.id) ? prefs.starred.filter(s => s !== row.id) : [...prefs.starred, row.id] });

  const DRAWER: [string, string, () => void][] = [
    ['images', 'Gallery', () => { void pickImage(false); }], ['camera', 'Photos', () => { void pickImage(true); }],
    ['happy', 'GIFs', () => { setDrawer(false); setEmoji(true); }], ['sparkles-outline', 'Stickers', () => { setDrawer(false); setEmoji(true); }],
    ['color-wand', 'Magic Compose', () => { void magic(); }], ['document-attach', 'Files', () => { void pickFile(); }],
    ['navigate', 'Real-time location', () => { void shareLocation(true); }], ['location', 'One-time location', () => { void shareLocation(false); }],
    ['person-circle', 'Contacts', shareContact], ['time', 'Schedule send', () => { setDrawer(false); setPanel('schedule'); }],
    ['create', 'Keep notes', () => { setDrawer(false); setPanel('notes'); }],
  ];
  const MENU: [string, () => void][] = [
    ['Add people', () => { setMenu(false); onAddPeople(); }], ['Details', () => { setMenu(false); setPanel('details'); }],
    ['Starred', () => { setMenu(false); setQuery(''); setPanel('details'); }], ['Search', () => { setMenu(false); setPanel('search'); }],
    ['Chat theme', () => { setMenu(false); setPanel('theme'); }],
    [prefs.archived ? 'Unarchive' : 'Archive', () => { setMenu(false); setPrefs({ ...prefs, archived: !prefs.archived }); onClose(); }],
    ['Trash', () => { setMenu(false); Alert.alert('Delete this conversation?', 'Messages are removed from this phone.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { setPrefs({ ...prefs, sms: [], deletedBefore: new Date().toISOString() }); onClose(); } }]); }],
    ['Video call', () => { setMenu(false); onVideo(); }],
    [prefs.blocked ? 'Unblock' : 'Block', () => { setMenu(false); setPrefs({ ...prefs, blocked: !prefs.blocked }); }],
    ['Report spam', () => { setMenu(false); setPrefs({ ...prefs, spam: true, blocked: true }); setStatus('Reported as spam and blocked.'); }],
  ];
  const initials = name.split(/\s+/).map(p => p[0]).join('').slice(0, 2).toUpperCase();

  return <Modal animationType="slide" onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: '#05070D' }}>
      {/* Header */}
      <View style={{ paddingTop: safe.top + 6, paddingHorizontal: 10, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8,
        backgroundColor: 'rgba(255,255,255,0.04)' }}>
        <Pressable onPress={onClose} hitSlop={10} style={{ padding: 6 }} accessibilityLabel="Back"><Ionicons name="chevron-back" size={26} color={ink} /></Pressable>
        {photo ? <Image source={{ uri: photo }} style={{ width: 40, height: 40, borderRadius: 20 }} />
          : <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: `${bubble}66`, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: ink, fontFamily: 'InterSemibold' }}>{initials || '#'}</Text></View>}
        <Pressable style={{ flex: 1 }} onPress={() => setPanel('details')}>
          <Text style={{ color: ink, fontFamily: 'InterSemibold', fontSize: 17 }} numberOfLines={1}>{name}</Text>
          <Text style={{ color: soft, fontFamily: 'InterRegular', fontSize: 12.5 }} numberOfLines={1}>
            {phone}{peer?.helux ? '  ·  Helux' : ''}{prefs.blocked ? '  ·  Blocked' : ''}</Text>
        </Pressable>
        <Pressable onPress={onCall} hitSlop={8} style={{ padding: 6 }} accessibilityLabel="Call"><Ionicons name="call" size={22} color={ink} /></Pressable>
        <Pressable onPress={onVideo} hitSlop={8} style={{ padding: 6 }} accessibilityLabel="Video call"><Ionicons name="videocam" size={23} color={ink} /></Pressable>
        <Pressable onPress={() => setMenu(true)} hitSlop={8} style={{ padding: 6 }} accessibilityLabel="More"><Ionicons name="ellipsis-vertical" size={22} color={ink} /></Pressable>
      </View>
      {panel === 'search' && <View style={{ padding: 10, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <TextInput autoFocus value={query} onChangeText={setQuery} placeholder="Search this conversation" placeholderTextColor={faint}
          style={{ flex: 1, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.08)', color: ink, paddingHorizontal: 12 }} />
        <Pressable onPress={() => { setQuery(''); setPanel(null); }}><Text style={{ color: soft }}>Done</Text></Pressable>
      </View>}

      {/* Thread */}
      <FlatList ref={list} data={rows} keyExtractor={r => r.id} style={{ flex: 1 }} onScrollBeginDrag={() => Keyboard.dismiss()}
        contentContainerStyle={{ padding: 12, gap: 6 }} onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={<Text style={{ color: faint, textAlign: 'center', marginTop: 40 }}>{peer ? 'No messages yet' : ' '}</Text>}
        renderItem={({ item, index }) => {
          const day = new Date(item.at).toDateString();
          const showDay = index === 0 || new Date(rows[index - 1]!.at).toDateString() !== day;
          return <View>
            {showDay && <Text style={{ color: faint, textAlign: 'center', fontSize: 12, marginVertical: 10 }}>
              {new Date(item.at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</Text>}
            <Pressable onLongPress={() => star(item)} style={{ alignSelf: item.mine ? 'flex-end' : 'flex-start', maxWidth: '80%' }}>
              <View style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderBottomRightRadius: item.mine ? 6 : 20,
                borderBottomLeftRadius: item.mine ? 20 : 6, backgroundColor: item.mine ? bubble : 'rgba(255,255,255,0.1)' }}>
                <Text style={{ color: ink, fontSize: 16, lineHeight: 21, fontFamily: 'InterRegular' }}>{item.body}</Text>
              </View>
              <Text style={{ color: faint, fontSize: 11, marginTop: 2, alignSelf: item.mine ? 'flex-end' : 'flex-start' }}>
                {prefs.starred.includes(item.id) ? '★ ' : ''}{new Date(item.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                {item.kind === 'sms' ? ' · SMS' : ''}</Text>
            </Pressable>
          </View>;
        }} />

      {!!status && <Text style={{ color: soft, textAlign: 'center', fontSize: 12.5, paddingBottom: 4 }}>{status}</Text>}
      {attach && <View style={{ marginHorizontal: 12, marginBottom: 6, padding: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {/\.(jpe?g|png|heic|webp|gif)$/i.test(attach.uri) ? <Image source={{ uri: attach.uri }} style={{ width: 44, height: 44, borderRadius: 8 }} />
          : <Ionicons name="document" size={28} color={ink} />}
        <Text style={{ color: ink, flex: 1 }} numberOfLines={1}>{attach.label}</Text>
        <Pressable onPress={() => setAttach(null)}><Ionicons name="close" size={20} color={soft} /></Pressable>
      </View>}

      {/* Composer */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: 8, paddingTop: 6,
        paddingBottom: drawer || emoji ? 6 : safe.bottom + 6 }}>
        <Pressable onPress={toggleDrawer} accessibilityLabel={drawer ? 'Close attachments' : 'Attachments'}
          style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: drawer ? bubble : 'rgba(255,255,255,0.08)' }}>
          <Ionicons name={drawer ? 'close' : 'add'} size={24} color={ink} />
        </Pressable>
        <View style={{ flex: 1, minHeight: 40, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.08)', flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 12, paddingRight: 4 }}>
          <TextInput ref={input} value={draft} onChangeText={setDraft} onFocus={closeTrays} placeholder={prefs.blocked ? 'Blocked' : 'Text message'}
            placeholderTextColor={faint} multiline editable={!prefs.blocked}
            style={{ flex: 1, color: ink, fontSize: 16, maxHeight: 120, paddingVertical: 9, fontFamily: 'InterRegular' }} />
          <Pressable onPress={toggleEmoji} style={{ padding: 8 }} accessibilityLabel="Emoji"><Ionicons name={emoji ? 'keypad' : 'happy-outline'} size={22} color={soft} /></Pressable>
        </View>
        {draft.trim() || attach
          ? <Pressable onPress={() => { void send(); }} disabled={busy} accessibilityLabel="Send"
            style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: bubble, opacity: busy ? .5 : 1 }}>
            <Ionicons name="send" size={18} color={ink} /></Pressable>
          : <Pressable onPress={voice} accessibilityLabel="Voice"
            style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' }}>
            <Ionicons name="mic" size={20} color={ink} /></Pressable>}
      </View>
      {/* Tools row: translate, clipboard, voice, call, drop keyboard */}
      {!drawer && !emoji && <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 4 }}>
        {([['language', 'Translate', () => setPanel('translate')], ['clipboard-outline', 'Paste', () => { void paste(); }],
          ['mic-outline', 'Voice', voice], ['call-outline', 'Call', onCall], ['chevron-down', 'Hide keyboard', () => Keyboard.dismiss()]] as [string, string, () => void][])
          .map(([icon, label, fn]) => <Pressable key={label} onPress={fn} accessibilityLabel={label} style={{ padding: 8 }}>
            <Ionicons name={icon as 'call'} size={20} color={soft} /></Pressable>)}
      </View>}
      {drawer && <View style={{ paddingBottom: safe.bottom + 8, paddingTop: 6, flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8 }}>
        {DRAWER.map(([icon, label, fn]) => <Pressable key={label} onPress={fn} style={{ width: '25%', alignItems: 'center', paddingVertical: 10, gap: 6 }}>
          <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={icon as 'call'} size={24} color={ink} /></View>
          <Text style={{ color: soft, fontSize: 11.5, textAlign: 'center' }} numberOfLines={2}>{label}</Text>
        </Pressable>)}
      </View>}
      {emoji && <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', padding: 8, paddingBottom: safe.bottom + 8 }}>
        {EMOJI.map((e, i) => <Pressable key={i} onPress={() => setDraft(d => d + e)} style={{ width: '12.5%', alignItems: 'center', paddingVertical: 8 }}>
          <Text style={{ fontSize: 28 }}>{e}</Text></Pressable>)}
      </ScrollView>}
    </KeyboardAvoidingView>

    {/* ⋮ menu */}
    {menu && <Pressable onPress={() => setMenu(false)} style={{ position: 'absolute', inset: 0 } as object}>
      <View style={{ position: 'absolute', top: safe.top + 52, right: 10, width: 220, borderRadius: 16, paddingVertical: 6, backgroundColor: '#161A26' }}>
        {MENU.map(([label, fn]) => <Pressable key={label} onPress={fn} style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
          <Text style={{ color: label === 'Report spam' || label === 'Trash' ? '#FF6A74' : ink, fontSize: 15.5 }}>{label}</Text></Pressable>)}
      </View>
    </Pressable>}
    {/* Small panels */}
    {panel && panel !== 'search' && <Pressable onPress={() => setPanel(null)} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' } as object}>
      <Pressable onPress={() => undefined} style={{ backgroundColor: '#11141E', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: safe.bottom + 20, gap: 12 }}>
        {panel === 'details' && <>
          <Text style={{ color: ink, fontSize: 22, fontFamily: 'SpaceGroteskSemibold' }}>{name}</Text>
          <Text style={{ color: soft }}>{phone}{peer?.helux ? ' · on Helux (private texts)' : ' · regular SMS'}</Text>
          <Text style={{ color: soft, marginTop: 8 }}>Starred</Text>
          {rows.filter(r => prefs.starred.includes(r.id)).map(r => <Text key={r.id} style={{ color: ink }}>★ {r.body}</Text>)}
          {!prefs.starred.length && <Text style={{ color: faint }}>Long-press a message to star it.</Text>}
        </>}
        {panel === 'theme' && <>
          <Text style={{ color: ink, fontSize: 20 }}>Chat theme</Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>{THEMES.map(c => <Pressable key={c} onPress={() => { setPrefs({ ...prefs, theme: c }); setPanel(null); }}
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c, borderWidth: bubble === c ? 3 : 0, borderColor: ink }} />)}</View>
        </>}
        {panel === 'translate' && <>
          <Text style={{ color: ink, fontSize: 20 }}>Translate your message to</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{LANGS.map(l => <Pressable key={l} onPress={() => { void translate(l); }}
            style={{ paddingHorizontal: 14, height: 38, borderRadius: 19, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' }}>
            <Text style={{ color: ink }}>{l}</Text></Pressable>)}</View>
        </>}
        {panel === 'schedule' && <>
          <Text style={{ color: ink, fontSize: 20 }}>Send later</Text>
          {([['In 1 hour', 60], ['In 3 hours', 180], ['Tonight 8 PM', Math.max(1, Math.round((new Date().setHours(20, 0, 0, 0) - Date.now()) / 60000))],
            ['Tomorrow 9 AM', Math.round((new Date(new Date().setHours(33, 0, 0, 0)).getTime() - Date.now()) / 60000)]] as [string, number][])
            .map(([l, m]) => <Pressable key={l} onPress={() => schedule(m)} style={{ paddingVertical: 10 }}><Text style={{ color: ink, fontSize: 16 }}>{l}</Text></Pressable>)}
          <Text style={{ color: faint, fontSize: 12 }}>Scheduled texts send while Helux is open.</Text>
        </>}
        {panel === 'notes' && <Notes prefs={prefs} setPrefs={setPrefs} />}
      </Pressable>
    </Pressable>}
  </Modal>;
}

function Notes({ prefs, setPrefs }: { prefs: ThreadPrefs; setPrefs: (p: ThreadPrefs) => void }) {
  const [note, setNote] = useState('');
  return <>
    <Text style={{ color: ink, fontSize: 20 }}>Notes for this conversation</Text>
    {prefs.notes.map((n, i) => <Text key={i} style={{ color: ink }}>• {n}</Text>)}
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <TextInput value={note} onChangeText={setNote} placeholder="Add a note" placeholderTextColor={faint}
        style={{ flex: 1, height: 42, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.08)', color: ink, paddingHorizontal: 12 }} />
      <Pressable onPress={() => { if (note.trim()) { setPrefs({ ...prefs, notes: [...prefs.notes, note.trim()] }); setNote(''); } }}
        style={{ paddingHorizontal: 14, justifyContent: 'center' }}><Text style={{ color: ink }}>Save</Text></Pressable>
    </View>
  </>;
}
