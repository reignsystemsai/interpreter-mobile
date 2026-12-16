import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { normalizePhone } from '@reign/phone-engine';
import { phoneRpc } from '@reign/phone-engine/src/services/supabase';

import { colors, workspace } from './styles';

type Peer = { id: string; label: string; phone: string };
type InboxEntry = { peer_id: string; peer_name: string; peer_phone: string; body: string; created_at: string };
type Message = { id: string; sender_device_id: string; body: string; created_at: string };
type Address = { phone: string; label?: string };

async function rpc<T>(name: string, values: Record<string, unknown>): Promise<T> {
  const { data, error } = await phoneRpc(name, values);
  if (error) throw new Error(error.message);
  return data as T;
}

function useForegroundRefresh(refresh: () => Promise<void>) {
  useEffect(() => {
    let active = true;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function update() {
      if (!active || busy || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      busy = true;
      try {
        await refresh();
      } finally {
        busy = false;
        if (active) timer = setTimeout(update, 4000);
      }
    }
    void update();
    const subscription = AppState.addEventListener('change', state => {
      clearTimeout(timer);
      if (state === 'active') void update();
    });
    return () => {
      active = false;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [refresh]);
}

type InboxProps = { deviceId: string; initialAddress?: Address };

export function InboxScreen({ deviceId, initialAddress }: InboxProps) {
  const [inbox, setInbox] = useState<InboxEntry[]>([]);
  const [peer, setPeer] = useState<Peer | null>(null);
  const [number, setNumber] = useState(initialAddress?.phone ?? '');
  const [addressLabel, setAddressLabel] = useState(initialAddress?.label);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (peer) return;
    try {
      setInbox(await rpc<InboxEntry[]>('list_text_inbox', { p_device_id: deviceId }));
      setError(current => current === 'Could not refresh the inbox.' ? '' : current);
    } catch {
      setError(current => current || 'Could not refresh the inbox.');
    } finally {
      setLoading(false);
    }
  }, [deviceId, peer]);
  useForegroundRefresh(refresh);

  async function openThread() {
    if (opening) return;
    setError('');
    setOpening(true);
    try {
      const phone = normalizePhone(number);
      const id = await rpc<string | null>('resolve_speak_device', { p_phone: phone });
      if (!id || id === deviceId) {
        setError(id === deviceId ? 'Enter the other person’s Helux number.' : 'That number hasn’t registered with Helux.');
        return;
      }
      const existing = inbox.find(entry => entry.peer_id === id);
      setPeer({ id, phone, label: existing?.peer_name || addressLabel || phone });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not open the conversation.');
    } finally {
      setOpening(false);
    }
  }

  if (peer) return <TextThread key={peer.id} deviceId={deviceId} peer={peer}
    onBack={() => { setPeer(null); setNumber(''); setAddressLabel(undefined); }} />;

  return <View style={workspace.content}>
    <Text accessibilityRole="header" style={workspace.heading}>Inbox</Text>
    <TextInput accessibilityLabel="New message phone number" value={number}
      onChangeText={value => { setAddressLabel(undefined); setNumber(value); }} keyboardType="phone-pad"
      placeholder="Phone number with country code" placeholderTextColor={colors.muted} style={workspace.input} />
    <Pressable accessibilityRole="button" onPress={openThread} disabled={opening || !number.trim()} style={workspace.action}>
      <Text style={workspace.actionText}>{opening ? 'Opening…' : 'New message'}</Text>
    </Pressable>
    {Boolean(error) && <Text accessibilityRole="alert" style={workspace.error}>{error}</Text>}
    <FlatList data={inbox} keyExtractor={entry => entry.peer_id} keyboardShouldPersistTaps="handled"
      refreshing={loading} onRefresh={refresh} contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
      ListEmptyComponent={!loading && !error ? <Text style={workspace.muted}>Your conversations will appear here.</Text> : null}
      renderItem={({ item }) => <Pressable accessibilityRole="button" style={workspace.row}
        onPress={() => setPeer({ id: item.peer_id, label: item.peer_name, phone: item.peer_phone })}>
        <Text style={workspace.text}>{item.peer_name}</Text>
        <Text numberOfLines={1} style={workspace.muted}>{item.body}</Text>
      </Pressable>}
    />
  </View>;
}

function TextThread({ deviceId, peer, onBack }: { deviceId: string; peer: Peer; onBack: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [hasEarlier, setHasEarlier] = useState(false);
  const oldest = useRef<string | null>(null);
  const retry = useRef<{ id: string; body: string } | null>(null);
  const messageArgs = useMemo(() => ({ p_device_id: deviceId, p_peer_id: peer.id }), [deviceId, peer.id]);

  const fetchPage = useCallback((before?: string) => rpc<Message[]>('list_text_thread', {
    ...messageArgs, p_before_id: before ?? null,
  }), [messageArgs]);
  const refresh = useCallback(async () => {
    try {
      const received = await fetchPage();
      if (!oldest.current) {
        oldest.current = received[Math.min(received.length, 50) - 1]?.id ?? null;
        setHasEarlier(received.length > 50);
      }
      setMessages(current => mergeMessages(current, received.slice(0, 50)));
      setError(current => current === 'Could not refresh messages.' ? '' : current);
    } catch {
      setError(current => current || 'Could not refresh messages.');
    }
  }, [fetchPage]);
  useForegroundRefresh(refresh);

  async function loadEarlier() {
    if (!oldest.current || loadingEarlier) return;
    setLoadingEarlier(true);
    try {
      const page = await fetchPage(oldest.current);
      const olderMessages = page.slice(0, 50);
      const tail = olderMessages.at(-1);
      if (tail) oldest.current = tail.id;
      setMessages(current => mergeMessages(current, olderMessages));
      setHasEarlier(page.length > 50);
    } catch {
      setError('Could not load earlier messages.');
    } finally {
      setLoadingEarlier(false);
    }
  }

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError('');
    const pending = retry.current?.body === body ? retry.current : { id: randomUUID(), body };
    retry.current = pending;
    try {
      await rpc<string>('send_text', { ...messageArgs, p_message_id: pending.id, p_body: body });
      retry.current = null;
      setDraft(current => current.trim() === body ? '' : current);
      await refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not send the message. Try again.');
    } finally {
      setSending(false);
    }
  }

  return <KeyboardAvoidingView style={workspace.content} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Pressable accessibilityRole="button" onPress={onBack} style={workspace.secondary}>
        <Text style={workspace.actionText}>Inbox</Text>
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" numberOfLines={1} style={workspace.heading}>{peer.label}</Text>
        {peer.label !== peer.phone && <Text style={workspace.muted}>{peer.phone}</Text>}
      </View>
    </View>
    <FlatList data={messages} inverted keyExtractor={message => message.id} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8, paddingVertical: 8 }}
      ListFooterComponent={hasEarlier ? <Pressable accessibilityRole="button" disabled={loadingEarlier}
        onPress={loadEarlier} style={workspace.secondary}>
        <Text style={workspace.actionText}>{loadingEarlier ? 'Loading…' : 'Load earlier messages'}</Text>
      </Pressable> : null}
      renderItem={({ item }) => {
        const sent = item.sender_device_id === deviceId;
        return <View style={[workspace.row, {
          alignSelf: sent ? 'flex-end' : 'flex-start', maxWidth: '86%',
          backgroundColor: sent ? '#12367C' : colors.panel,
        }]}>
          <Text style={workspace.text}>{item.body}</Text>
          <Text style={workspace.muted}>{new Date(item.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</Text>
        </View>;
      }}
    />
    {Boolean(error) && <Text accessibilityRole="alert" style={workspace.error}>{error}</Text>}
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingBottom: 10 }}>
      <TextInput accessibilityLabel="Message" value={draft} onChangeText={setDraft} multiline maxLength={2000}
        placeholder="Message" placeholderTextColor={colors.muted} style={[workspace.input, { flex: 1, maxHeight: 116 }]} />
      <Pressable accessibilityRole="button" onPress={send} disabled={sending || !draft.trim()} style={workspace.action}>
        <Text style={workspace.actionText}>{sending ? '…' : 'Send'}</Text>
      </Pressable>
    </View>
  </KeyboardAvoidingView>;
}

function mergeMessages(previous: Message[], latest: Message[]) {
  return [...new Map([...previous, ...latest].map(message => [message.id, message])).values()]
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

