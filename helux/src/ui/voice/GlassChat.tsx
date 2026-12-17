import Ionicons from '@expo/vector-icons/Ionicons';
import { type CallingProfile } from '@reign/phone-engine';
import { phoneRpc } from '@reign/phone-engine/src/services/supabase';
import { createAudioPlayer, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, type AudioPlayer } from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Animated, type LayoutChangeEvent, AppState, Easing, Image, Keyboard, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { rewriteText, sendPlainText } from '../workspace/helixCore';
import { loadThread, saveThread } from './threadStore';
import { deleteVanishUploads, FILE, MEMO, mediaIn, PHOTO, uploadMedia, VANISH } from './media';
import { FloatingKeyboard, KEYBOARD_HEIGHT } from './FloatingKeyboard';
import { PLUS_ZONE } from './HeluxPlus';

/*
 * HELUX texting floats freely on the screen — no panel, no borders (Helux shrinks to the top-left once and
 * stays there until the X, "Helux" or "home"). It shows only the newest bubbles: as their message comes in,
 * each sentence lands as its own bubble and older ones drift up out of the way. The ⌄ arrow expands the glass
 * for the whole conversation and more typing room. The keyboard is the phone's own keyboard.
 */

const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.62)';
const faint = 'rgba(255,255,255,0.38)';
const EMOJI = '😀😂😍🥰😎🤔😅😭🙏👍👏🙌🔥💯🎉❤️💙✨🏡🔑📞📅✅👀😴🤝💪🙂😉🤩🥳😬😇'.match(/./gu) ?? [];
const LANGS = ['Spanish', 'English', 'French', 'Portuguese', 'Haitian Creole'];

type Bubble = { id: string; text: string; mine: boolean; at: string; vanish?: boolean };
export type GlassChatHandle = {
  send: () => Promise<boolean>; recent: () => string;
  /** Helux reads back: scroll up through the conversation until stopReading(). */
  readBack: () => void;
  /** Stop reading; returns everything from the furthest point he reached up to now. */
  stopReading: () => string;
};

/** "Hey! Are you coming? I'll be there at 6." → three bubbles, the way people pause when they type. */
function sentences(id: string, raw: string, mine: boolean, at: string): Bubble[] {
  const vanish = raw.startsWith(VANISH);
  const body = vanish ? raw.slice(VANISH.length) : raw;
  if (mediaIn(body)) return [{ id: `${id}:0`, text: body, mine, at, vanish }];
  const parts = body.match(/[^.!?\n]+[.!?]*|\n/g)?.map(p => p.trim()).filter(Boolean) ?? [body];
  return parts.map((text, i) => ({ id: `${id}:${i}`, text, mine, at, vanish }));
}

function Rise({ children, mine, onLayout, dim }: { children: React.ReactNode; mine: boolean; onLayout?: (e: LayoutChangeEvent) => void; dim?: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [v]);
  return <Animated.View onLayout={onLayout} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '84%', opacity: dim === undefined ? v : Animated.multiply(v, dim),
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>{children}</Animated.View>;
}

export const GlassChat = forwardRef<GlassChatHandle, {
  profile: CallingProfile; to?: { name: string; phone: string }; draft: string; live: string; hint?: string; status?: string;
  normalize: (raw: string) => string; onDraft: (text: string) => void; onSent: () => void; onClose: () => void;
  onListen: () => void;
  /** Voice-to-text mode: Helux reads their bubbles out loud and you answer by voice. */
  voiceMode: boolean; onVoiceMode: () => void; onIncoming: (texts: string[]) => void; onRecording: (on: boolean) => void;
  onKeyboard: (open: boolean) => void; onSearch: () => void;
  /** Helux's reply drafts (help me respond); tap one to use it. */
  drafts: string[]; draftsLoading: boolean; onPickDraft: (i: number) => void; onHelp: () => void;
  /** While Helux is helping, incoming bubbles wait and then resume. */
  paused?: boolean;
  /** Disappearing mode for this conversation (from the plus menu). */
  vanish?: boolean;
  /** Helux is reading back: hide the controls, give the messages the lower screen, light the one he's on. */
  helpRead?: boolean;
}>(function GlassChat({ profile, to, draft, live, hint, status: outside, normalize, onDraft, onSent, onClose, onListen,
  voiceMode, onVoiceMode, onIncoming, onRecording, onKeyboard, onSearch, drafts, draftsLoading, onPickDraft, onHelp, paused, helpRead, vanish }, ref) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const destination = useMemo(() => { if (!to?.phone) return ''; try { return normalize(to.phone); } catch { return to.phone; } }, [to?.phone, normalize]);
  const [peer, setPeer] = useState<string | null | undefined>(undefined);
  const [history, setHistory] = useState<Bubble[]>([]);
  // New bubbles reveal one by one (sentence style); everything else stays scrollable.
  const [hidden, setHidden] = useState<string[]>([]);
  /** Reading mode: message bar + keyboard tucked away, the whole height is for reading. */
  const [reading, setReading] = useState(false);
  const [drawer, setDrawer] = useState<null | 'tools' | 'emoji' | 'translate'>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [attach, setAttach] = useState<{ uri: string; label: string; type: string; image: boolean } | null>(null);
  const [kbOpen, setKbOpen] = useState(false);
  const [starred, setStarred] = useState<string[]>([]);
  useEffect(() => { if (destination) setStarred(loadThread(destination).starred); }, [destination]);
  const star = (id: string) => {
    if (!destination) return;
    const t = loadThread(destination);
    const next = t.starred.includes(id) ? t.starred.filter(s => s !== id) : [...t.starred, id];
    saveThread(destination, { ...t, starred: next }); setStarred(next);
  };
  // Disappearing mode (switched on from the plus menu): each bubble stays ~6 s (photos 10 s), floats up and is gone.
  // Closing the conversation deletes those messages from the server, on both phones. Normal texts always save.
  const vanishRef = useRef(false);
  vanishRef.current = !!vanish;
  const gone = useRef<Set<string>>(new Set());
  const [goneTick, setGoneTick] = useState(0);
  useEffect(() => { if (destination) gone.current = new Set(loadThread(destination).gone ?? []); }, [destination]);
  const vanishLater = (b: Bubble) => {
    if (!b.vanish || gone.current.has(b.id)) return;
    setTimeout(() => {
      gone.current.add(b.id); setGoneTick(t => t + 1);
      if (destination) saveThread(destination, { ...loadThread(destination), gone: [...gone.current].slice(-500) });
    }, mediaIn(b.text)?.kind === 'photo' ? 10000 : 6000);
  };
  const vanished = useRef(false);
  const endVanish = useCallback(async () => {
    if (vanished.current || !peer) return;
    const any = history.some(b => b.vanish) || vanishRef.current;
    if (!any) return;
    vanished.current = true;
    try { await phoneRpc('vanish_thread', { p_device_id: profile.deviceId, p_peer_id: peer }); } catch { /* the server's 1-day safety net still clears them */ }
    await deleteVanishUploads();
  }, [peer, history, profile.deviceId]);
  const endRef = useRef(endVanish); endRef.current = endVanish;
  useEffect(() => () => { void endRef.current(); }, []);
  useEffect(() => { if (vanish) { vanished.current = false; setStatus('Disappearing mode on — messages vanish after they’re read and are deleted when you close'); setTimeout(() => setStatus(''), 3500); } }, [vanish]);
  const openKb = (open: boolean) => { setKbOpen(open); onKeyboard(open); if (open) { setDrawer(null); setReading(false); } };
  useEffect(() => () => onKeyboard(false), []);
  const blink = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.timing(blink, { toValue: 0, duration: 500, useNativeDriver: true }),
      Animated.timing(blink, { toValue: 1, duration: 500, useNativeDriver: true })]));
    loop.start(); return () => loop.stop();
  }, [blink]);
  const scroller = useRef<ScrollView>(null);
  const queue = useRef<Bubble[]>([]);
  const pausedRef = useRef(false);
  const lastReveal = useRef(0);
  // Read-back: Helux scrolls up through the conversation, lighting each message as he reads it.
  const pos = useRef<Record<string, { y: number; h: number }>>({});
  const offset = useRef(0);
  const viewH = useRef(300);
  const readTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const furthest = useRef<number>(Infinity);
  const [lit, setLit] = useState<string | null>(null);
  const transcript = (from: number) => {
    const name = to?.name.split(' ')[0] ?? 'Them';
    const all = history.filter(b => !hidden.includes(b.id));
    const start = Math.max(0, all.findIndex(b => (pos.current[b.id]?.y ?? 0) + (pos.current[b.id]?.h ?? 0) >= from));
    return all.slice(start).map(b => `${b.mine ? 'Me' : name}: ${mediaIn(b.text)?.label ?? b.text}`).join('\n');
  };
  pausedRef.current = !!paused;

  // Gentle float.
  const drift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(drift, { toValue: 1, duration: 3200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(drift, { toValue: 0, duration: 3200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start(); return () => loop.stop();
  }, [drift]);

  // Who they are: Helux (private texts) or a regular phone (SMS).
  useEffect(() => {
    if (!destination) return;
    let alive = true;
    void (async () => {
      try {
        const { data } = await phoneRpc('resolve_speak_device', { p_phone: destination });
        if (alive) setPeer(typeof data === 'string' && data !== profile.deviceId ? data : null);
      } catch { if (alive) setPeer(null); }
    })();
    return () => { alive = false; };
  }, [destination, profile.deviceId]);

  // Load the conversation; new incoming messages arrive sentence by sentence.
  const seen = useRef(new Set<string>());
  const first = useRef(true);
  const refresh = useCallback(async () => {
    if (!destination || peer === undefined) return;
    const local = loadThread(destination).sms.map(m => ({ id: m.id, body: m.body, mine: m.mine, at: m.at }));
    let remote: { id: string; body: string; mine: boolean; at: string }[] = [];
    if (peer) {
      const { data } = await phoneRpc('list_text_thread', { p_device_id: profile.deviceId, p_peer_id: peer, p_before_id: null });
      if (Array.isArray(data)) remote = (data as { id: string; sender_device_id: string; body: string; created_at: string }[])
        .map(m => ({ id: m.id, body: m.body, mine: m.sender_device_id === profile.deviceId, at: m.created_at }));
    }
    // Messages save by default, like any phone. Disappearing-mode ones are shown once, then gone.
    const prefs = loadThread(destination);
    const newest = [...remote, ...local].map(m => m.at).sort().at(-1);
    if (newest && newest !== prefs.lastSeen) saveThread(destination, { ...loadThread(destination), lastSeen: newest });
    const all = [...remote, ...local].sort((a, b) => a.at.localeCompare(b.at));
    const bubbles = all.flatMap(m => sentences(m.id, m.body, m.mine, m.at));
    setHistory(bubbles);
    const fresh = all.filter(m => !seen.current.has(m.id));
    fresh.forEach(m => seen.current.add(m.id));
    if (first.current) {
      first.current = false;
      // Disappearing messages waiting when you open: they come in one at a time, then go.
      const waiting = bubbles.filter(b => b.vanish && !b.mine && !gone.current.has(b.id));
      queue.current.push(...waiting);
      if (waiting.length) setHidden(h => [...h, ...waiting.map(b => b.id)]);
      return;
    }
    const add = fresh.flatMap(m => sentences(m.id, m.body, m.mine, m.at)).filter(b => !b.mine);
    queue.current.push(...add);
    if (add.length) setHidden(h => [...h, ...add.map(b => b.id)]);
    const theirs = fresh.filter(m => !m.mine).map(m => mediaIn(m.body) ? `${mediaIn(m.body)!.label} from ${to?.name ?? 'them'}.` : m.body);
    if (theirs.length) onIncoming(theirs);
  }, [destination, peer, profile.deviceId]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 3500);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => {
    const t = setInterval(() => {
      if (pausedRef.current) return;
      // Disappearing mode moves slower: each bubble gets about 6 seconds before the next one comes in.
      if (queue.current[0]?.vanish && Date.now() - lastReveal.current < 6000) return;
      const next = queue.current.shift();
      if (next) lastReveal.current = Date.now();
      if (next) setHidden(h => h.filter(id => id !== next.id));
    }, 650);
    return () => clearInterval(t);
  }, []);

  async function deliver(raw: string) {
    if (!destination) throw new Error('Who is it to?');
    if (vanishRef.current && !peer) throw new Error('Disappearing mode works with other Helux phones only.');
    const body = vanishRef.current ? VANISH + raw : raw;
    if (peer) await phoneRpc('send_text', { p_device_id: profile.deviceId, p_peer_id: peer, p_message_id: randomUUID(), p_body: body });
    else {
      await sendPlainText(destination, body);
      const t = loadThread(destination);
      saveThread(destination, { ...t, sms: [...t.sms, { id: randomUUID(), body, at: new Date().toISOString(), mine: true, kind: 'sms' }] });
    }
    await refresh();
  }
  const send = async () => {
    if ((!draft.trim() && !attach) || busy) return false;
    setBusy(true); setStatus('');
    try {
      if (attach) {
        setStatus('Uploading…');
        const ext = attach.label.split('.').pop() ?? (attach.image ? 'jpg' : 'bin');
        const url = await uploadMedia(attach.uri, attach.type, ext, vanishRef.current);
        await deliver(attach.image ? `${PHOTO} ${url}` : `${FILE} ${attach.label} ${url}`);
        setAttach(null); setStatus('');
      }
      if (draft.trim()) await deliver(draft.trim());
      onDraft(''); onSent(); return true;
    }
    catch (problem) { setStatus(problem instanceof Error ? problem.message : 'Not sent. Try again.'); return false; }
    finally { setBusy(false); }
  };
  const stopReading = () => {
    if (readTimer.current) clearInterval(readTimer.current);
    readTimer.current = null; setLit(null);
    return transcript(furthest.current === Infinity ? offset.current : furthest.current);
  };
  const readBack = () => {
    if (readTimer.current) clearInterval(readTimer.current);
    scroller.current?.scrollToEnd({ animated: false });
    furthest.current = Infinity;
    setTimeout(() => {
      readTimer.current = setInterval(() => {
        offset.current = Math.max(0, offset.current - 1.1);
        furthest.current = Math.min(furthest.current, offset.current);
        scroller.current?.scrollTo({ y: offset.current, animated: false });
        const line = offset.current + viewH.current * 0.45;
        const on = Object.entries(pos.current).find(([, r]) => r.y <= line && r.y + r.h >= line - 8);
        setLit(on?.[0] ?? null);
        if (offset.current <= 0 && readTimer.current) { clearInterval(readTimer.current); readTimer.current = null; }
      }, 16);
    }, 250);
  };
  useEffect(() => () => { if (readTimer.current) clearInterval(readTimer.current); }, []);
  useImperativeHandle(ref, () => ({ send, readBack, stopReading, recent: () => history.slice(-14).map(b => `${b.mine ? 'Me' : to?.name.split(' ')[0] ?? 'Them'}: ${mediaIn(b.text)?.label ?? b.text}`).join('\n') }));

  const add = (text: string) => onDraft(draft ? `${draft} ${text}` : text);

  // Voice memo: hold the mic to record, let go to send.
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const startMemo = async () => {
    if (!(await requestRecordingPermissionsAsync()).granted) { setStatus('Allow the microphone to record a voice memo.'); return; }
    onRecording(true);
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setRecording(true); setStatus('Recording… let go to send');
  };
  const stopMemo = async () => {
    if (!recording) return;
    setRecording(false);
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    onRecording(false);
    const uri = recorder.uri;
    if (!uri) { setStatus(''); return; }
    setStatus('Sending voice memo…');
    try { await deliver(`${MEMO} ${await uploadMedia(uri, 'audio/m4a', 'm4a')}`); setStatus(''); }
    catch (problem) { setStatus(problem instanceof Error ? problem.message : 'Voice memo not sent.'); }
  };
  const playing = useRef<AudioPlayer | null>(null);
  const play = (url: string) => {
    playing.current?.remove();
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true }).then(() => { playing.current = createAudioPlayer({ uri: url }); playing.current.play(); });
  };
  useEffect(() => () => { playing.current?.remove(); }, []);
  const pickImage = async () => {
    setDrawer(null);
    if (!(await ImagePicker.requestMediaLibraryPermissionsAsync()).granted) return;
    const r = await ImagePicker.launchImageLibraryAsync({ quality: .8, mediaTypes: ['images', 'videos'] });
    if (!r.canceled && r.assets[0]) setAttach({ uri: r.assets[0].uri, label: r.assets[0].fileName ?? 'photo.jpg', type: r.assets[0].mimeType ?? 'image/jpeg', image: r.assets[0].type !== 'video' });
  };
  const takePhoto = async () => {
    setDrawer(null);
    if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
    const r = await ImagePicker.launchCameraAsync({ quality: .8, mediaTypes: ['images', 'videos'], videoMaxDuration: 120 });
    const a = r.canceled ? undefined : r.assets[0];
    if (a) setAttach({ uri: a.uri, label: a.type === 'video' ? 'video.mov' : 'photo.jpg', type: a.mimeType ?? (a.type === 'video' ? 'video/quicktime' : 'image/jpeg'), image: a.type !== 'video' });
  };
  const pickFile = async () => {
    setDrawer(null);
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (!r.canceled && r.assets[0]) setAttach({ uri: r.assets[0].uri, label: r.assets[0].name, type: r.assets[0].mimeType ?? 'application/octet-stream', image: false });
  };
  const location = async () => {
    setDrawer(null);
    if ((await Location.requestForegroundPermissionsAsync()).status !== 'granted') return;
    const p = await Location.getCurrentPositionAsync({});
    add(`📍 https://maps.google.com/?q=${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`);
  };
  const magic = async () => { setDrawer(null); if (!draft.trim()) return; setStatus('Polishing…'); onDraft(await rewriteText(draft, 'magic')); setStatus(''); };
  const translate = async (lang: string) => { setDrawer(null); if (!draft.trim()) return; setStatus(`Translating to ${lang}…`); onDraft(await rewriteText(draft, `translate:${lang}`)); setStatus(''); };
  const paste = async () => { setDrawer(null); const t = await Clipboard.getStringAsync(); if (t) add(t); };
  const toggle = (which: 'tools' | 'emoji') => {
    if (drawer === which) { setDrawer(null); openKb(true); } else { openKb(false); setDrawer(which); }
  };

  const TOOLS: [string, string, () => void][] = [
    ['images', 'Gallery', () => { void pickImage(); }], ['camera', 'Camera', () => { void takePhoto(); }],
    ['happy', 'GIFs & stickers', () => setDrawer('emoji')], ['color-wand', 'Magic Compose', () => { void magic(); }],
    ['language', 'Translate', () => setDrawer('translate')], ['clipboard', 'Paste', () => { void paste(); }],
    ['document-attach', 'Files', () => { void pickFile(); }], ['location', 'Location', () => { void location(); }],
  ];

  // Size: compact shows the newest bubbles; expanded shows the whole conversation.
  // Above the keyboard when typing; otherwise just above the plus (which stays in its spot).
  const base = Math.max(safe.bottom, 8) + PLUS_ZONE - 18;
  const bottom = reading ? base + 16 : kbOpen ? base + KEYBOARD_HEIGHT - 6 : base + 24;
  const top = helpRead ? height * 0.47 : reading ? safe.top + 150 : undefined;
  const bubbles = history.filter(b => !hidden.includes(b.id) && !(b.vanish && gone.current.has(b.id)));
  void goneTick;
  // Once a disappearing bubble is on screen, its clock starts.
  const scheduled = useRef(new Set<string>());
  useEffect(() => {
    bubbles.forEach(b => { if (b.vanish && !scheduled.current.has(b.id)) { scheduled.current.add(b.id); vanishLater(b); } });
  });
  const read = (on: boolean) => { setReading(on); if (on) { openKb(false); setDrawer(null); } };
  const message = status || outside || '';

  return <>{kbOpen && <FloatingKeyboard onKey={k => onDraft(draft + k)} onDelete={() => onDraft(draft.slice(0, -1))}
    onSend={() => { void send(); }} onHide={() => openKb(false)} />}
  <Animated.View style={[g.wrap, { bottom, top, transform: [{ translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) }] }]}>
    {/* No panel, no borders — bubbles, X, arrow and the message field all float freely over Helux's space. */}
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 4, paddingTop: 8, paddingHorizontal: 8, display: helpRead ? 'none' : 'flex' }}>
      <Pressable onPress={onVoiceMode} hitSlop={10} accessibilityLabel={voiceMode ? 'Turn off text mode' : 'Text mode: Helux reads, you talk'}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 28, borderRadius: 14, marginRight: 'auto',
          backgroundColor: voiceMode ? `rgba(${theme.rgb},0.55)` : 'rgba(255,255,255,0.08)' }}>
        <Ionicons name={voiceMode ? 'headset' : 'headset-outline'} size={15} color={ink} />
        <Text style={{ color: ink, fontSize: 12, fontFamily: 'InterSemibold' }}>{voiceMode ? 'Text mode on' : 'Text mode'}</Text>
      </Pressable>
      {!!vanish && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, padding: 4, marginRight: 6 }} accessibilityLabel="Disappearing mode is on">
        <Ionicons name="timer" size={17} color={theme.light} />
        <Text style={{ color: theme.light, fontSize: 11.5, fontFamily: 'InterSemibold' }}>Disappearing</Text>
      </View>}
      <Pressable onPress={onHelp} hitSlop={10} style={{ padding: 4 }} accessibilityLabel="Help me respond">
        <Ionicons name="sparkles-outline" size={19} color={soft} />
      </Pressable>
      <Pressable onPress={onSearch} hitSlop={10} style={{ padding: 4 }} accessibilityLabel="Search messages">
        <Ionicons name="search" size={19} color={soft} />
      </Pressable>
      <Pressable onPress={() => { void endVanish(); onClose(); }} hitSlop={10} style={{ padding: 4 }} accessibilityLabel="Close">
        <Ionicons name="close" size={22} color={soft} />
      </Pressable>
    </View>
    {/* Scroll up and down through the whole conversation — no visible scroll bar. */}
    <ScrollView ref={scroller} style={reading || helpRead ? { flex: 1 } : { maxHeight: Math.min(340, height * .38) }}
      onLayout={e => { viewH.current = e.nativeEvent.layout.height; }} scrollEventThrottle={32}
      onScroll={e => { if (!readTimer.current) offset.current = e.nativeEvent.contentOffset.y; }}
      showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 6, gap: 6 }}
      onContentSizeChange={() => { if (!readTimer.current && !helpRead) scroller.current?.scrollToEnd({ animated: true }); }}>
      {!to && <Text style={g.prompt}>{live || hint || 'Who is it to?'}</Text>}
      {bubbles.map(b => <Rise key={b.id} mine={b.mine} dim={helpRead ? (lit === b.id ? 1 : 0.38) : undefined}
        onLayout={e => { pos.current[b.id] = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height }; }}><Pressable onLongPress={() => star(b.id)} delayLongPress={350}>
        <View style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, borderBottomRightRadius: b.mine ? 6 : 18,
          borderBottomLeftRadius: b.mine ? 18 : 6, backgroundColor: b.mine ? `rgba(${theme.rgb},0.85)` : 'transparent',
          ...(b.mine ? {} : { paddingHorizontal: 2 }) }}>
          {(() => {
            const m = mediaIn(b.text);
            if (!m) return <Text style={{ color: ink, fontSize: 16, lineHeight: 21, fontFamily: 'InterRegular', ...(b.mine ? {} : { textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 6 }) }}>{b.text}</Text>;
            if (m.kind === 'photo') return <Pressable onPress={() => { void Linking.openURL(m.url); }}><Image source={{ uri: m.url }} style={{ width: 180, height: 180, borderRadius: 12 }} /></Pressable>;
            if (m.kind === 'memo') return <Pressable onPress={() => play(m.url)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="play-circle" size={28} color={ink} /><Text style={{ color: ink, fontSize: 15 }}>Voice memo</Text></Pressable>;
            return <Pressable onPress={() => { void Linking.openURL(m.url); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="document" size={22} color={ink} /><Text style={{ color: ink, fontSize: 15 }} numberOfLines={1}>{m.label}</Text></Pressable>;
          })()}
        </View>
      {starred.includes(b.id) && <Text style={{ color: theme.light, fontSize: 11, alignSelf: b.mine ? 'flex-end' : 'flex-start' }}>★ starred</Text>}
      </Pressable></Rise>)}
    </ScrollView>
    <View style={{ display: helpRead ? 'none' : 'flex' }}>
    {!!message && <Text style={g.status}>{message}</Text>}
    {attach && <View style={g.attach}>
      {/\.(jpe?g|png|heic|webp|gif)$/i.test(attach.uri) ? <Image source={{ uri: attach.uri }} style={{ width: 36, height: 36, borderRadius: 8 }} />
        : <Ionicons name="document" size={24} color={ink} />}
      <Text style={{ color: ink, flex: 1 }} numberOfLines={1}>{attach.label}</Text>
      <Pressable onPress={() => setAttach(null)}><Ionicons name="close" size={18} color={soft} /></Pressable>
    </View>}
    {(drafts.length > 0 || draftsLoading) && !reading && <View style={{ paddingHorizontal: 14, paddingTop: 6, gap: 8 }}>
      <Text style={{ color: theme.light, fontSize: 11.5, fontFamily: 'InterSemibold', letterSpacing: 1.2 }}>
        {draftsLoading ? 'HELUX IS DRAFTING…' : 'HELUX DRAFTS — TAP ONE, OR SAY “SOMETHING DIFFERENT”'}</Text>
      {drafts.map((d, i) => <Pressable key={i} onPress={() => onPickDraft(i)} style={{ flexDirection: 'row', gap: 8 }}>
        <Text style={{ color: theme.light, fontFamily: 'InterSemibold', fontSize: 14 }}>{i + 1}</Text>
        <Text style={{ flex: 1, color: ink, fontSize: 15, lineHeight: 20 }}>{d}</Text>
      </Pressable>)}
    </View>}
    {to && <Pressable onPress={() => read(!reading)} hitSlop={12} style={{ alignSelf: 'flex-start', marginLeft: 14, marginTop: 2, padding: 2 }}
      accessibilityLabel={reading ? 'Show the message bar and keyboard' : 'More room to read'}>
      <Ionicons name={reading ? 'chevron-up' : 'chevron-down'} size={20} color={soft} />
    </Pressable>}
    {to && !reading && <View style={g.composer}>
      <Pressable onPress={() => toggle('tools')} style={g.bare} accessibilityLabel="More">
        <Ionicons name={drawer === 'tools' ? 'close' : 'add'} size={28} color={ink} />
      </Pressable>
      <View style={g.field}>
        <Pressable onPress={() => openKb(true)} style={{ flex: 1, paddingVertical: 8 }} accessibilityLabel="Message">
          <Text style={[g.input, !(live || draft) && { color: faint }]}>
            {live || draft || (kbOpen ? '' : 'Message')}
            {kbOpen && <Animated.Text style={{ opacity: blink, color: theme.light }}>|</Animated.Text>}
          </Text>
        </Pressable>
        <Pressable onPress={() => toggle('emoji')} style={{ padding: 7 }} accessibilityLabel="Emoji">
          <Ionicons name={drawer === 'emoji' ? 'text' : 'happy-outline'} size={21} color={soft} />
        </Pressable>
        <Pressable onPress={() => { void takePhoto(); }} style={{ padding: 7, paddingLeft: 2 }} accessibilityLabel="Camera — photo or video">
          <Ionicons name="camera-outline" size={22} color={soft} />
        </Pressable>
      </View>
      {draft.trim() || attach
        ? <Pressable onPress={() => { void send(); }} disabled={busy} style={[g.bare, { opacity: busy ? .5 : 1 }]} accessibilityLabel="Send">
          <Ionicons name="arrow-up-circle" size={32} color={theme.light} /></Pressable>
        : <Pressable onPress={onListen} onLongPress={() => { void startMemo(); }} onPressOut={() => { void stopMemo(); }} delayLongPress={280}
          style={[g.bare, recording && { transform: [{ scale: 1.25 }] }]}
          accessibilityLabel="Tap to talk your message, hold to record a voice memo"><Wave active={recording} color={recording ? '#FF5A64' : ink} /></Pressable>}
    </View>}
    {to && !drawer && !reading && <View style={{ flexDirection: 'row', gap: 28, justifyContent: 'center', paddingTop: 6 }}>
      <Pressable onPress={() => { void paste(); }} hitSlop={10} accessibilityLabel="Paste from clipboard" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="clipboard-outline" size={17} color={soft} /><Text style={{ color: soft, fontSize: 12.5 }}>Paste</Text>
      </Pressable>
      <Pressable onPress={() => setDrawer('translate')} hitSlop={10} accessibilityLabel="Translate" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="language-outline" size={17} color={soft} /><Text style={{ color: soft, fontSize: 12.5 }}>Translate</Text>
      </Pressable>
    </View>}
    {drawer === 'tools' && <View style={g.tools}>
      {TOOLS.map(([icon, label, fn]) => <Pressable key={label} onPress={fn} style={{ width: '25%', alignItems: 'center', paddingVertical: 8, gap: 5 }}>
        <View style={g.tool}><Ionicons name={icon as 'add'} size={21} color={ink} /></View>
        <Text style={{ color: soft, fontSize: 11, textAlign: 'center' }} numberOfLines={1}>{label}</Text>
      </Pressable>)}
    </View>}
    {drawer === 'emoji' && <ScrollView style={{ maxHeight: 200 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', padding: 6 }}>
      {EMOJI.map((e, i) => <Pressable key={i} onPress={() => onDraft(draft + e)} style={{ width: '12.5%', alignItems: 'center', paddingVertical: 6 }}>
        <Text style={{ fontSize: 26 }}>{e}</Text></Pressable>)}
    </ScrollView>}
    {drawer === 'translate' && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12 }}>
      {LANGS.map(l => <Pressable key={l} onPress={() => { void translate(l); }} style={g.chip}><Text style={{ color: ink }}>{l}</Text></Pressable>)}
    </View>}
    </View>
  </Animated.View></>;
});

const g = StyleSheet.create({
  wrap: { position: 'absolute', left: 10, right: 10, paddingBottom: 10 },
  prompt: { color: soft, fontSize: 20, fontFamily: 'InterRegular', paddingVertical: 10 },
  status: { color: soft, fontSize: 12.5, textAlign: 'center', paddingVertical: 4 },
  attach: { marginHorizontal: 12, marginTop: 4, padding: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', flexDirection: 'row', alignItems: 'center', gap: 10 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: 10, paddingTop: 8 },
  bare: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  field: { flex: 1, minHeight: 38, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 12, paddingRight: 2 },
  input: { color: '#FFFFFF', fontSize: 16, maxHeight: 110, fontFamily: 'InterRegular' },
  tools: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 6, paddingTop: 8 },
  tool: { width: 46, height: 46, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
});

/** A slim four-bar voice wave — tap to talk, hold to record a voice memo. */
function Wave({ active, color }: { active: boolean; color: string }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) { v.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 700, easing: Easing.linear, useNativeDriver: true }));
    loop.start(); return () => loop.stop();
  }, [active, v]);
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 22 }}>
    {[9, 18, 13, 7].map((h, i) => <Animated.View key={i} style={{ width: 2.5, height: h, borderRadius: 2, backgroundColor: color,
      transform: [{ scaleY: active ? v.interpolate({ inputRange: [0, .5, 1], outputRange: i % 2 ? [1, .45, 1] : [.5, 1, .5] }) : 1 }] }} />)}
  </View>;
}
