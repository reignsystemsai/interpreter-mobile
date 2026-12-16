import Ionicons from '@expo/vector-icons/Ionicons';
import { type CallingProfile } from '@reign/phone-engine';
import { phoneRpc } from '@reign/phone-engine/src/services/supabase';
import { BlurView } from 'expo-blur';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { mediaIn, PHOTO } from './media';
import { allThreads, threadKey } from './threadStore';

/**
 * Search every conversation. Floating filters: Unread · Unknown · Known · Images · Videos · Places · Links · Starred.
 */
type Hit = { key: string; phone: string; name: string; id: string; body: string; at: string; mine: boolean };
const FILTERS = ['Unread', 'Unknown', 'Known', 'Images', 'Videos', 'Places', 'Links', 'Starred'] as const;
type Filter = typeof FILTERS[number];
const ink = '#FFFFFF';
const soft = 'rgba(255,255,255,0.62)';
const faint = 'rgba(255,255,255,0.38)';

export function SearchGlass({ profile, nameFor, onOpen, onClose }: {
  profile: CallingProfile; nameFor: (phone: string) => string | undefined;
  onOpen: (phone: string, name: string) => void; onClose: () => void;
}) {
  const theme = useHeluxTheme();
  const safe = useSafeAreaInsets();
  const [all, setAll] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter | null>(null);
  const names = useRef(nameFor);
  names.current = nameFor;

  useEffect(() => {
    let alive = true;
    void (async () => {
      const hits: Hit[] = [];
      try {
        const { data } = await phoneRpc('list_text_inbox', { p_device_id: profile.deviceId });
        const peers = Array.isArray(data) ? data as { peer_id: string; peer_name: string; peer_phone: string }[] : [];
        for (const p of peers) {
          const { data: thread } = await phoneRpc('list_text_thread', { p_device_id: profile.deviceId, p_peer_id: p.peer_id, p_before_id: null });
          for (const m of (Array.isArray(thread) ? thread : []) as { id: string; sender_device_id: string; body: string; created_at: string }[]) {
            hits.push({ key: threadKey(p.peer_phone), phone: p.peer_phone, name: names.current(p.peer_phone) ?? p.peer_name, id: m.id, body: m.body,
              at: m.created_at, mine: m.sender_device_id === profile.deviceId });
          }
        }
      } catch { /* show local messages even if the Helux inbox can't load */ }
      for (const [key, t] of Object.entries(allThreads())) {
        for (const m of t.sms) hits.push({ key, phone: key, name: names.current(key) ?? key, id: m.id, body: m.body, at: m.at, mine: m.mine });
      }
      if (alive) { setAll(hits.sort((a, b) => b.at.localeCompare(a.at))); setLoading(false); }
    })();
    return () => { alive = false; };
  }, [profile.deviceId]);

  const threads = useMemo(() => allThreads(), [all]);
  const results = useMemo(() => all.filter(h => {
    const t = threads[h.key];
    const media = mediaIn(h.body);
    if (filter === 'Unread' && (h.mine || (t?.lastSeen && h.at <= t.lastSeen))) return false;
    if (filter === 'Unknown' && names.current(h.phone)) return false;
    if (filter === 'Known' && !names.current(h.phone)) return false;
    if (filter === 'Images' && !(media?.kind === 'photo' || h.body.startsWith(PHOTO))) return false;
    if (filter === 'Videos' && !(media && /\.(mp4|mov|m4v|webm)\b/i.test(h.body))) return false;
    if (filter === 'Places' && !/maps\.google\.com|📍/.test(h.body)) return false;
    if (filter === 'Links' && !(/https?:\/\//.test(h.body) && !media && !/maps\.google\.com/.test(h.body))) return false;
    if (filter === 'Starred' && !(t?.starred ?? []).some(s => s === h.id || s.startsWith(`${h.id}:`))) return false;
    return !query.trim() || `${h.name} ${h.body}`.toLowerCase().includes(query.trim().toLowerCase());
  }), [all, filter, query, threads]);

  const when = (at: string) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return <View style={[StyleSheet.absoluteFill, { zIndex: 30 }]}>
    <BlurView intensity={46} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={{ paddingTop: safe.top + 14, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Ionicons name="search" size={20} color={soft} />
      <TextInput autoFocus value={query} onChangeText={setQuery} placeholder="Search messages" placeholderTextColor={faint}
        style={{ flex: 1, color: ink, fontSize: 18, fontFamily: 'InterRegular', paddingVertical: 8 }} />
      <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close search"><Ionicons name="close" size={24} color={soft} /></Pressable>
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, gap: 4 }} style={{ flexGrow: 0, marginTop: 6 }}>
      {FILTERS.map(f => { const on = filter === f; return <Pressable key={f} onPress={() => setFilter(on ? null : f)} style={{ paddingHorizontal: 8, paddingVertical: 8, alignItems: 'center' }}>
        <Text style={{ color: on ? ink : faint, fontSize: 14, fontFamily: on ? 'InterSemibold' : 'InterRegular' }}>{f}</Text>
        {on && <View style={{ marginTop: 4, width: 16, height: 2, borderRadius: 1, backgroundColor: theme.light }} />}
      </Pressable>; })}
    </ScrollView>
    <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: 120, gap: 16 }}>
      {loading && <Text style={{ color: faint }}>Searching…</Text>}
      {!loading && !results.length && <Text style={{ color: faint }}>Nothing found.</Text>}
      {results.slice(0, 200).map(h => <Pressable key={`${h.key}-${h.id}`} onPress={() => onOpen(h.phone, h.name)}>
        <View style={{ flexDirection: 'row' }}>
          <Text style={{ flex: 1, color: ink, fontSize: 15, fontFamily: 'InterSemibold' }} numberOfLines={1}>{h.name}</Text>
          <Text style={{ color: faint, fontSize: 12 }}>{when(h.at)}</Text>
        </View>
        <Text style={{ color: soft, fontSize: 14.5, marginTop: 2 }} numberOfLines={2}>
          {h.mine ? 'You: ' : ''}{mediaIn(h.body)?.label ?? h.body}</Text>
      </Pressable>)}
    </ScrollView>
  </View>;
}
