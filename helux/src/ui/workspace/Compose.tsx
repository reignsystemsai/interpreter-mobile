import { phoneRpc } from '@reign/phone-engine/src/services/supabase';
import { CallService, type CallingProfile } from '@reign/phone-engine';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput } from 'react-native';
import { Copy, glass, muted, Pill } from '../folder2/Design';
import { Action, Sheet } from '../folder2/Sheets';
import { OwnerSessionRequired, plainTextConfigured, sendPlainText, signInToHelixCore } from './helixCore';

export type Address = { phone: string; label?: string; body?: string; callId?: string };
export type TextRoute = 'encrypted' | 'plain';

export function Compose({ address, profile, normalize, onClose }: {
  address: Address; profile: CallingProfile; normalize: (phone: string) => string; onClose: () => void;
}) {
  const [number, setNumber] = useState(address.phone);
  const [draft, setDraft] = useState(address.body ?? '');
  const [route, setRoute] = useState<TextRoute>('encrypted');
  const [problem, setProblem] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [ownerSignIn, setOwnerSignIn] = useState(false);
  const [email, setEmail] = useState(profile.email);
  const [password, setPassword] = useState('');
  const pending = useRef<{ destination: string; body: string; id: string } | null>(null);
  const inFlight = useRef(false);
  const limit = route === 'plain' ? 900 : 2000;

  const run = async (action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setProblem('');
    setStatus('');
    try { await action(); }
    catch (error) {
      if (error instanceof OwnerSessionRequired) setOwnerSignIn(true);
      setProblem(error instanceof Error ? error.message : 'Unable to send text.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  async function send(destination: string, body: string) {
    if (route === 'plain') await sendPlainText(destination, body);
    else if (address.callId && destination === normalize(address.phone)) await CallService.sendMessageForCall(address.callId, body);
    else {
      const peer = await phoneRpc('resolve_speak_device', { p_phone: destination });
      if (peer.error || typeof peer.data !== 'string' || peer.data === profile.deviceId) {
        throw new Error('Choose another person with a registered Helux number for a private Helux text.');
      }
      const current = pending.current;
      const id = current?.destination === destination && current.body === body ? current.id : randomUUID();
      pending.current = { destination, body, id };
      const sent = await phoneRpc('send_text', {
        p_device_id: profile.deviceId, p_peer_id: peer.data, p_message_id: id, p_body: body,
      });
      if (sent.error) throw sent.error;
      pending.current = null;
    }
    setDraft(current => current.trim() === body ? '' : current);
    setStatus('Sent');
  }
  function confirm() {
    try {
      const destination = normalize(number);
      const body = draft.trim();
      if (!body || body.length > limit) throw new Error(`Enter a message of up to ${limit} characters.`);
      const commit = () => { void run(() => send(destination, body)); };
      if (route === 'plain') Alert.alert('Send SMS?', `${destination}\n\n${body}`, [
        { text: 'Cancel', style: 'cancel' }, { text: 'Send SMS', onPress: commit },
      ]);
      else commit();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Enter a valid phone number.');
    }
  }
  return <Sheet title="New text" onClose={onClose}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
        {address.label && <Copy title size={18}>{address.label}</Copy>}
        <TextInput accessibilityLabel="Recipient phone number" placeholder="Recipient phone number" placeholderTextColor={muted}
          style={styles.field} value={number} onChangeText={setNumber} editable={!busy} keyboardType="phone-pad" />
        <Pill selected={route === 'encrypted'} onPress={() => { setRoute('encrypted'); setOwnerSignIn(false); }}
          disabled={busy} icon="lock-closed-outline">Private Helux text</Pill>
        <Pill selected={route === 'plain'} onPress={() => setRoute('plain')} disabled={busy} icon="chatbubble-outline">Plain SMS</Pill>
        <TextInput accessibilityLabel="Text message" placeholder="Message" placeholderTextColor={muted}
          style={[styles.field, { minHeight: 106 }]} value={draft} onChangeText={setDraft} editable={!busy} multiline maxLength={limit} />
        <Action disabled={busy || !draft.trim() || !number.trim() || (route === 'plain' && !plainTextConfigured)}
          onPress={confirm}>{busy ? 'Sending…' : route === 'plain' ? 'Review SMS' : 'Send private text'}</Action>
        {route === 'plain' && !plainTextConfigured && <Copy color={muted}>Helix Core owner sign-in is unavailable in this build.</Copy>}
        {Boolean(problem || status) && <Copy>{problem || status}</Copy>}
        {ownerSignIn && <>
          <TextInput accessibilityLabel="Helix Core owner email" autoCapitalize="none" keyboardType="email-address"
            value={email} onChangeText={setEmail} style={styles.field} />
          <TextInput accessibilityLabel="Helix Core password" placeholder="Helix Core password" placeholderTextColor={muted}
            secureTextEntry value={password} onChangeText={setPassword} style={styles.field} />
          <Action disabled={!email || !password || busy} onPress={() => { void run(async () => {
            await signInToHelixCore(email, password);
            setPassword('');
            setOwnerSignIn(false);
            setStatus('Signed in. Review the SMS to send it.');
          }); }}>Sign in to Helix Core</Action>
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
  </Sheet>;
}

const styles = StyleSheet.create({
  field: { backgroundColor: glass, color: '#FFF', borderRadius: 14, minHeight: 48,
    fontFamily: 'InterRegular', paddingHorizontal: 14, paddingVertical: 12 },
});
