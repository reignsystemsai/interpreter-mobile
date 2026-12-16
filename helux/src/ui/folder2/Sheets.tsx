import { CallService } from '@reign/phone-engine';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useHeluxTheme } from '../theme';
import { Backdrop, Copy, glass, muted, styles } from './Design';

export function Sheet({ title, onClose, children }: PropsWithChildren<{ title: string; onClose: () => void }>) {
  return <Modal animationType="slide" transparent onRequestClose={onClose}>
    <Backdrop>
      <SafeAreaView style={{ flex: 1, paddingHorizontal: 20, paddingTop: 12 }}>
        <View style={[styles.row, { justifyContent: 'space-between', paddingBottom: 10 }]}>
          <Copy title size={25} color="#FFF">{title}</Copy>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ padding: 12 }}>
            <Copy medium>Done</Copy>
          </Pressable>
        </View>
        {children}
      </SafeAreaView>
    </Backdrop>
  </Modal>;
}

export function Action({ children, onPress, disabled }: PropsWithChildren<{ onPress: () => void; disabled?: boolean }>) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
    style={[local.action, { opacity: disabled ? .45 : 1 }]}><Copy medium>{children}</Copy></Pressable>;
}

export function MessageSheet({ callId, onClose, report }: {
  callId: string; onClose: () => void; report: (error: unknown) => void;
}) {
  const [messages, setMessages] = useState<Awaited<ReturnType<typeof CallService.listMessages>>>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const theme = useHeluxTheme();

  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const next = await CallService.listMessagesForCall(callId);
        if (active) { setMessages(next); setProblem(''); }
      } catch {
        if (active) setProblem('Unable to load call messages.');
      } finally { pending = false; }
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 2500);
    return () => { active = false; clearInterval(timer); };
  }, [callId]);

  const send = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await CallService.sendMessageForCall(callId, draft);
      setDraft('');
      setMessages(await CallService.listMessagesForCall(callId));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Unable to send message.');
      report(error);
    } finally { setSending(false); }
  };

  return <Sheet title="Call messages" onClose={onClose}>
    <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
      {messages.map(message => <View key={message.id} style={[styles.glass, {
        padding: 12, alignSelf: message.mine ? 'flex-end' : 'flex-start', maxWidth: '86%',
      }]}><Copy>{message.body}</Copy></View>)}
    </ScrollView>
    {problem ? <Copy color={muted}>{problem}</Copy> : null}
    <TextInput value={draft} onChangeText={setDraft} accessibilityLabel="Message" placeholder="Message"
      placeholderTextColor={muted} style={[local.field, { borderColor: theme.accent }]} />
    <Action onPress={() => { void send(); }} disabled={!draft.trim() || sending}>Send</Action>
  </Sheet>;
}

const local = StyleSheet.create({
  action: { borderRadius: 16, minHeight: 46, paddingHorizontal: 16, marginBottom: 8,
    backgroundColor: glass, justifyContent: 'center' },
  field: { borderWidth: 1, paddingHorizontal: 12, borderRadius: 16, minHeight: 46,
    marginVertical: 8, color: '#FFF', fontFamily: 'InterRegular' },
});
