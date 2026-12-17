import Ionicons from '@expo/vector-icons/Ionicons';
import { phoneRpc } from '@reign/phone-engine/src/services/supabase';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Image, Modal, PanResponder, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { allThreads, threadKey } from './threadStore';

/** The text message feed — every conversation, newest first, like any phone. */
type Entry = { phone: string; name: string; body: string; at: string };

export function Messages({ deviceId, nameFor, photoFor, onOpen, onNew, onClose, onSwipe }: {
  /** Thumb swipe left/right to the next/previous main screen. */
  onSwipe?: (dir: 1 | -1) => void;
  deviceId: string; nameFor: (phone: string) => string | undefined; photoFor: (phone: string) => string | undefined;
  onOpen: (phone: string, name: string) => void; onNew: () => void; onClose: () => void;
}) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const [remote, setRemote] = useState<Entry[]>([]);
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => void phoneRpc('list_text_inbox', { p_device_id: deviceId }).then(({ data }) => {
      if (alive && Array.isArray(data)) setRemote((data as { peer_name: string; peer_phone: string; body: string; created_at: string }[])
        .map(e => ({ phone: e.peer_phone, name: e.peer_name, body: e.body, at: e.created_at })));
    });
    load(); const t = setInterval(load, 6000);
    return () => { alive = false; clearInterval(t); };
  }, [deviceId]);
  const local = allThreads();
  const entries = useMemo(() => {
    const byKey = new Map<string, Entry>();
    for (const e of remote) byKey.set(threadKey(e.phone), e);
    for (const [key, prefs] of Object.entries(local)) {
      const last = prefs.sms.at(-1);
      if (last && (!byKey.get(key) || byKey.get(key)!.at < last.at)) byKey.set(key, { phone: key, name: '', body: last.body, at: last.at });
    }
    return [...byKey.entries()]
      .filter(([key]) => Boolean(local[key]?.archived) === showArchived && !local[key]?.spam)
      .map(([, e]) => ({ ...e, name: nameFor(e.phone) ?? e.name ?? e.phone }))
      .filter(e => !query || `${e.name} ${e.body}`.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => b.at.localeCompare(a.at));
  }, [remote, query, showArchived, local, nameFor]);

  const when = (at: string) => {
    const d = new Date(at);
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };
  const swipe = useRef(onSwipe); swipe.current = onSwipe;
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dx) > 28 && Math.abs(g.dx) > Math.abs(g.dy) * 2.2,
    onPanResponderRelease: (_e, g) => { if (Math.abs(g.dx) > 70 && Math.abs(g.vx) > 0.15) swipe.current?.(g.dx < 0 ? 1 : -1); },
  })).current;
  return <Modal animationType="fade" onRequestClose={onClose}>
    <View {...pan.panHandlers} style={{ flex: 1, backgroundColor: '#05070D', paddingTop: safe.top + 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 }}>
        <Text style={{ flex: 1, color: '#fff', fontSize: 32, fontFamily: 'SpaceGroteskSemibold' }}>{showArchived ? 'Archived' : 'Messages'}</Text>
        <Pressable onPress={() => setShowArchived(a => !a)} style={{ padding: 8 }}><Ionicons name={showArchived ? 'chatbubbles' : 'archive-outline'} size={22} color="#fff" /></Pressable>
        <Pressable onPress={onClose} style={{ padding: 8 }}><Ionicons name="close" size={26} color="rgba(255,255,255,0.7)" /></Pressable>
      </View>
      <TextInput value={query} onChangeText={setQuery} placeholder="Search messages" placeholderTextColor="rgba(255,255,255,0.38)"
        style={{ marginHorizontal: 16, marginVertical: 10, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.08)', color: '#fff', paddingHorizontal: 16 }} />
      <FlatList data={entries} keyExtractor={e => threadKey(e.phone)}
        ListEmptyComponent={<Text style={{ color: 'rgba(255,255,255,0.38)', textAlign: 'center', marginTop: 40 }}>No conversations yet</Text>}
        renderItem={({ item }) => {
          const photo = photoFor(item.phone);
          return <Pressable onPress={() => onOpen(item.phone, item.name)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 10 }}>
            {photo ? <Image source={{ uri: photo }} style={{ width: 48, height: 48, borderRadius: 24 }} />
              : <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: `rgba(${theme.rgb},0.35)`, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#fff', fontFamily: 'InterSemibold' }}>{item.name.split(/\s+/).map(p => p[0]).join('').slice(0, 2).toUpperCase()}</Text></View>}
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row' }}>
                <Text style={{ flex: 1, color: '#fff', fontSize: 16, fontFamily: 'InterSemibold' }} numberOfLines={1}>{item.name}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12.5 }}>{when(item.at)}</Text>
              </View>
              <Text style={{ color: 'rgba(255,255,255,0.62)', fontSize: 14 }} numberOfLines={1}>{item.body}</Text>
            </View>
          </Pressable>;
        }} />
      <Pressable onPress={onNew} accessibilityLabel="New message" style={{ position: 'absolute', right: 20, bottom: safe.bottom + 24, height: 56, paddingHorizontal: 20,
        borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.accent }}>
        <Ionicons name="chatbubble-ellipses" size={20} color="#fff" /><Text style={{ color: '#fff', fontFamily: 'InterSemibold' }}>Start chat</Text>
      </Pressable>
    </View>
  </Modal>;
}
