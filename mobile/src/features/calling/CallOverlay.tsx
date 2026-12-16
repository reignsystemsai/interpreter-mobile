import { useEffect, useState, useSyncExternalStore } from 'react';
import { Alert, Modal, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { VideoView } from '@livekit/react-native';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';

import { CallService, type CallMessage, type CallState } from './CallService';
import { ClassicTranslationSwitch } from './ClassicTranslationSwitch';
import { startAndroidCallNotifications } from './AndroidCallNotifications';
import { TranslatorCallService } from './TranslatorCallService';
import { TranslationSwitchConsent, TranslationSwitchPanel } from './TranslationSwitchPanel';

const LABELS: Record<Exclude<CallState['status'], 'idle'>, string> = {
  ringing: 'Ringing...',
  connecting: 'Connecting...',
  connected: 'Connected',
  reconnecting: 'Reconnecting...',
  ended: 'Call ended',
};

type ControlName = 'flip' | 'message' | 'microphone' | 'speaker' | 'translate' | 'video';

function ControlIcon({ name }: { name: ControlName }) {
  if (name === 'flip') return <Svg height={27} viewBox="0 0 24 24" width={27}><Path d="M7 7h10l2 3v7H5v-7l2-3Z" fill="none" stroke="#FFFFFF" strokeLinejoin="round" strokeWidth={1.8} /><Circle cx={12} cy={13} fill="none" r={2.7} stroke="#FFFFFF" strokeWidth={1.8} /><Path d="M8 3.5h7M15 3.5l-2-2M15 3.5l-2 2" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} /></Svg>;
  if (name === 'microphone') return <Svg height={27} viewBox="0 0 24 24" width={27}><Rect fill="none" height={11} rx={4} stroke="#FFFFFF" strokeWidth={1.8} width={7} x={8.5} y={2.5} /><Path d="M5.5 10.5a6.5 6.5 0 0 0 13 0M12 17v4M8.5 21h7" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeWidth={1.8} /></Svg>;
  if (name === 'speaker') return <Svg height={27} viewBox="0 0 24 24" width={27}><Path d="M4 10v4h4l5 4V6l-5 4H4Z" fill="none" stroke="#FFFFFF" strokeLinejoin="round" strokeWidth={1.8} /><Path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeWidth={1.8} /></Svg>;
  if (name === 'translate') return <Svg height={27} viewBox="0 0 24 24" width={27}><Path d="M3 5h11M8.5 3v2M5 8c1 3 3 5 6 7M12 6c-1 5-4 8-8 10m10 4 4-10 4 10m-6.5-3h5" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} /></Svg>;
  if (name === 'video') return <Svg height={27} viewBox="0 0 24 24" width={27}><Rect fill="none" height={12} rx={3} stroke="#FFFFFF" strokeWidth={1.8} width={13} x={2.5} y={6} /><Path d="m15.5 10 4-2.3c.8-.4 1.7.1 1.7 1v6.6c0 .9-.9 1.4-1.7 1l-4-2.3v-4Z" fill="none" stroke="#FFFFFF" strokeLinejoin="round" strokeWidth={1.8} /></Svg>;
  return <Svg height={27} viewBox="0 0 24 24" width={27}><Path d="M4 4.5h16v11H9l-5 4v-15Z" fill="none" stroke="#FFFFFF" strokeLinejoin="round" strokeWidth={1.8} /><Line stroke="#FFFFFF" strokeLinecap="round" strokeWidth={1.8} x1="8" x2="16" y1="9" y2="9" /><Line stroke="#FFFFFF" strokeLinecap="round" strokeWidth={1.8} x1="8" x2="13" y1="12" y2="12" /></Svg>;
}

function PhoneIcon({ answered = false }: { answered?: boolean }) {
  return <Svg height={31} viewBox="0 0 24 24" width={31}><Path d="M6.7 3.1 9 2.5c.7-.2 1.4.2 1.7.9l1 2.8c.2.6 0 1.2-.5 1.6L9.7 9a14.5 14.5 0 0 0 5.3 5.3l1.2-1.5c.4-.5 1-.7 1.6-.5l2.8 1c.7.3 1.1 1 1 1.7l-.6 2.3a3 3 0 0 1-3 2.3A15.4 15.4 0 0 1 4.4 6a3 3 0 0 1 2.3-2.9Z" fill="#FFFFFF" transform={answered ? 'rotate(-18 12 12)' : 'rotate(135 12 12)'} /></Svg>;
}

function Control({ disabled = false, icon, label, onPress, selected = false }: { disabled?: boolean; icon: ControlName; label: string; onPress: () => void; selected?: boolean }) {
  return <View style={styles.controlItem}><Pressable accessibilityLabel={label} accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.control, selected && styles.controlSelected, disabled && styles.previewDisabled, pressed && styles.pressed]}><ControlIcon name={icon} /></Pressable><Text style={styles.controlText}>{label}</Text></View>;
}

function CallAction({ answered = false, disabled = false, label, onPress, tone }: { answered?: boolean; disabled?: boolean; label: string; onPress: () => void; tone: 'green' | 'red' }) {
  return <View style={styles.actionItem}><Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.actionCircle, tone === 'green' ? styles.actionGreen : styles.actionRed, pressed && styles.pressed]}><PhoneIcon answered={answered} /></Pressable><Text style={styles.actionText}>{label}</Text></View>;
}

type CallController = Pick<typeof CallService, 'acceptCall' | 'declineCall' | 'endCall' | 'toggleMute' | 'toggleSpeaker'> & Partial<Pick<typeof CallService, 'flipCamera' | 'listMessages' | 'sendMessage' | 'toggleCamera'>>;

export function CallScreen({ allowMessages = true, allowVideo = true, controller = CallService, preview = false, state, onTranslate, onEnd, switchStatus }: {
  allowMessages?: boolean;
  allowVideo?: boolean;
  controller?: CallController;
  preview?: boolean;
  state: CallState;
  onTranslate?: () => void;
  onEnd?: () => void;
  switchStatus?: string;
}) {
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<CallMessage[]>([]);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!allowMessages || !controller.listMessages || !messagesOpen || preview) return;
    let active = true;
    const refresh = () => void controller.listMessages!()
      .then((nextMessages) => { if (active) setMessages(nextMessages); })
      .catch(() => undefined);
    refresh();
    const timer = setInterval(refresh, 750);
    return () => { active = false; clearInterval(timer); };
  }, [allowMessages, controller, messagesOpen, preview]);
  const noop = () => undefined;
  const action = (callback: () => void) => preview ? noop : callback;
  const incoming = state.role === 'recipient' && state.status === 'ringing';
  const remote = state.remoteLabel || '';
  const roomConnected = state.status === 'connected';
  const previewVideo = preview && state.cameraEnabled;
  const statusLabel = state.status === 'idle' ? '' : LABELS[state.status];

  return (
    <SafeAreaView style={styles.backdrop}>
      <View style={styles.screen}>
        {state.remoteVideoTrack ? <VideoView objectFit="cover" style={styles.remoteVideo} videoTrack={state.remoteVideoTrack} /> : previewVideo ? <View style={styles.previewRemoteVideo}><Text style={styles.previewVideoText}>Remote video area</Text></View> : <View style={styles.audioBackdrop} />}
        <View style={styles.content}>
          <Text style={styles.label}>{incoming ? 'Incoming call' : statusLabel}</Text>
          {remote ? <Text numberOfLines={1} style={styles.remote}>{remote}</Text> : <View style={styles.remotePlaceholder} />}
          <Text style={styles.status}>{statusLabel}</Text>
          {state.localVideoTrack ? <VideoView mirror={state.cameraFacingMode === 'user'} objectFit="cover" style={styles.localVideo} videoTrack={state.localVideoTrack} /> : previewVideo ? <View style={styles.previewLocalVideo}><Text style={styles.previewLocalText}>Local preview</Text></View> : null}
          {incoming ? (
            <View style={styles.incomingRow}>
              <CallAction disabled={preview} label="Decline" onPress={action(() => void controller.declineCall().catch((error) => Alert.alert('Unable to decline', error instanceof Error ? error.message : 'Please try again.')))} tone="red" />
              <CallAction answered disabled={preview} label="Answer" onPress={action(() => void controller.acceptCall().catch((error) => Alert.alert('Unable to answer', error instanceof Error ? error.message : 'Please try again.')))} tone="green" />
            </View>
          ) : (
            <View style={styles.controlsArea}>
              <View style={styles.grid}>
                <Control disabled={preview || !roomConnected} icon="microphone" label={state.muted ? 'Unmute' : 'Mute'} onPress={action(() => void controller.toggleMute().catch((error) => Alert.alert('Mute unavailable', error instanceof Error ? error.message : 'Unable to change mute.')))} selected={state.muted} />
                <Control disabled={preview || !roomConnected} icon="speaker" label="Speaker" onPress={action(() => void controller.toggleSpeaker().catch((error) => Alert.alert('Speaker unavailable', error instanceof Error ? error.message : 'Unable to change audio output.')))} selected={state.speakerEnabled} />
                {allowVideo && controller.toggleCamera ? <Control disabled={preview || !roomConnected} icon="video" label={state.cameraEnabled ? 'Video Off' : 'Video'} onPress={action(() => void controller.toggleCamera!().catch((error) => Alert.alert('Video unavailable', error instanceof Error ? error.message : 'Unable to change video.')))} selected={state.cameraEnabled} /> : null}
                {allowVideo && controller.flipCamera ? <Control disabled={preview || !roomConnected || !state.cameraEnabled} icon="flip" label="Flip" onPress={action(() => void controller.flipCamera!().catch((error) => Alert.alert('Camera unavailable', error instanceof Error ? error.message : 'Unable to switch camera.')))} /> : null}
                {allowMessages && controller.listMessages && controller.sendMessage ? <Control disabled={preview || !state.callId} icon="message" label="Message" onPress={action(() => setMessagesOpen(true))} /> : null}
                {onTranslate ? <Control disabled={!roomConnected || preview} icon="translate" label="Translate" onPress={onTranslate} /> : null}
              </View>
              {switchStatus ? <Text accessibilityLiveRegion="polite" style={styles.switchStatus}>{switchStatus}</Text> : null}
              <CallAction disabled={preview} label="End" onPress={action(() => {
                onEnd?.();
                void controller.endCall().catch((error) => Alert.alert('Unable to end call', error instanceof Error ? error.message : 'Please try again.'));
              })} tone="red" />
            </View>
          )}
          <Modal animationType="slide" onRequestClose={() => setMessagesOpen(false)} presentationStyle="fullScreen" visible={messagesOpen}>
            <SafeAreaView style={styles.messagePanel}>
              <View style={styles.messageHeader}>
                <Pressable accessibilityLabel="Back to call" accessibilityRole="button" onPress={() => setMessagesOpen(false)} style={styles.messageClose}><Text style={styles.messageCloseText}>‹ Back</Text></Pressable>
                <Text style={styles.messageTitle}>Messages</Text>
                <View style={styles.messageHeaderSpacer} />
              </View>
              <ScrollView contentContainerStyle={styles.messageList} style={styles.messageScroll}>
                {messages.length ? messages.map((message) => <View key={message.id} style={[styles.messageBubble, message.mine ? styles.messageMine : styles.messageTheirs]}><Text style={[styles.messageBody, message.mine && styles.messageMineBody]}>{message.body}</Text></View>) : <Text style={styles.messageEmpty}>No messages yet.</Text>}
              </ScrollView>
              <View style={styles.messageComposer}>
                <TextInput accessibilityLabel="Message" editable={!sending} maxLength={2000} onChangeText={setDraft} placeholder="Message" placeholderTextColor="#98A2B3" style={styles.messageInput} value={draft} />
                <Pressable accessibilityRole="button" disabled={sending || !draft.trim()} onPress={() => {
                  const body = draft.trim();
                  if (!body) return;
                  setSending(true);
                  if (!controller.sendMessage || !controller.listMessages) return;
                  void controller.sendMessage(body)
                    .then(async () => { setDraft(''); setMessages(await controller.listMessages!()); })
                    .catch((error) => Alert.alert('Message unavailable', error instanceof Error ? error.message : 'Unable to send message.'))
                    .finally(() => setSending(false));
                }} style={({ pressed }) => [styles.messageSend, (!draft.trim() || sending) && styles.previewDisabled, pressed && styles.pressed]}><Text style={styles.messageSendText}>Send</Text></Pressable>
              </View>
            </SafeAreaView>
          </Modal>
        </View>
      </View>
    </SafeAreaView>
  );
}

export function CallOverlay() {
  const [translatePanel, setTranslatePanel] = useState(false);
  const classicState = useSyncExternalStore(
    (listener) => CallService.subscribe(listener),
    () => CallService.getState(),
    () => CallService.getState(),
  );
  const translatorState = useSyncExternalStore(
    (listener) => TranslatorCallService.subscribe(listener),
    () => TranslatorCallService.getState(),
    () => TranslatorCallService.getState(),
  );
  const switchStage = useSyncExternalStore(ClassicTranslationSwitch.subscribe, ClassicTranslationSwitch.getStage);
  const switchNotice = useSyncExternalStore(ClassicTranslationSwitch.subscribe, ClassicTranslationSwitch.getNotice);
  const classicRoom = CallService.getTranslationHandoffRoom(classicState.callId);
  const classicCallId = classicState.callId;
  useEffect(() => {
    const stopClassic = CallService.startPolling();
    const stopTranslator = TranslatorCallService.startPolling(ClassicTranslationSwitch.isPreparing);
    const stopAndroidNotifications = startAndroidCallNotifications(ClassicTranslationSwitch.isPreparing);
    return () => { stopClassic(); stopTranslator(); stopAndroidNotifications?.(); };
  }, []);
  useEffect(() => {
    if (classicRoom && classicCallId) return ClassicTranslationSwitch.bind(classicRoom, classicCallId);
  }, [classicRoom, classicCallId]);
  useEffect(() => {
    if (switchStage !== 'idle' || !classicRoom) setTranslatePanel(false);
  }, [classicRoom, switchStage]);

  if (translatorState.status !== 'idle') return <View style={styles.overlay}><CallScreen allowMessages={false} allowVideo={false} controller={TranslatorCallService} state={translatorState} /></View>;
  if (switchStage === 'connecting' && classicState.status === 'idle') {
    return <View style={[styles.overlay, styles.switching]}><Text style={styles.status}>Switching to translated call…</Text></View>;
  }
  if (classicState.status === 'idle') return null;
  const switchStatus = switchStage === 'outgoing' ? 'Waiting for the other phone to accept…'
    : switchStage === 'connecting' ? 'Switching to translated call…' : switchNotice;
  return (
    <View style={styles.overlay}>
      <CallScreen
        onEnd={() => ClassicTranslationSwitch.cancel()}
        onTranslate={classicRoom && switchStage === 'idle' ? () => setTranslatePanel(true) : undefined}
        state={classicState}
        switchStatus={switchStatus}
      />
      {translatePanel && classicRoom && switchStage === 'idle' ? (
        <TranslationSwitchPanel onClose={() => setTranslatePanel(false)} onSwitch={(choices) => {
          setTranslatePanel(false);
          void ClassicTranslationSwitch.offer(choices);
        }} />
      ) : null}
      {switchStage === 'incoming' && classicRoom ? (
        <TranslationSwitchConsent
          onAccept={() => void ClassicTranslationSwitch.accept()}
          onDecline={() => ClassicTranslationSwitch.decline()}
          remoteLabel={classicState.remoteLabel}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, elevation: 1000, zIndex: 1000 },
  switching: { alignItems: 'center', backgroundColor: '#FFFFFF', justifyContent: 'center' },
  switchStatus: { color: '#344054', fontSize: 14, marginBottom: 12, textAlign: 'center' },
  messagePanel: { backgroundColor: '#FFFFFF', flex: 1, paddingHorizontal: 16, paddingTop: 8 },
  messageHeader: { alignItems: 'center', borderBottomColor: '#E8EDF5', borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10, minHeight: 48 },
  messageTitle: { color: '#101828', fontSize: 20, fontWeight: '700' },
  messageClose: { paddingHorizontal: 8, paddingVertical: 6 },
  messageCloseText: { color: '#68A3FF', fontSize: 16, fontWeight: '700' },
  messageHeaderSpacer: { width: 64 },
  messageScroll: { flex: 1 },
  messageList: { gap: 8, paddingVertical: 8 },
  messageBubble: { borderRadius: 18, maxWidth: '82%', paddingHorizontal: 14, paddingVertical: 10 },
  messageMine: { alignSelf: 'flex-end', backgroundColor: '#075BFF' },
  messageTheirs: { alignSelf: 'flex-start', backgroundColor: '#EEF2F7' },
  messageBody: { color: '#101828', fontSize: 16, lineHeight: 21 },
  messageMineBody: { color: '#FFFFFF' },
  messageEmpty: { color: '#667085', marginTop: 24, textAlign: 'center' },
  messageComposer: { alignItems: 'center', borderColor: '#DDE5F1', borderRadius: 22, borderWidth: 1, flexDirection: 'row', gap: 8, padding: 6 },
  messageInput: { color: '#101828', flex: 1, fontSize: 16, minHeight: 38, paddingHorizontal: 10 },
  messageSend: { backgroundColor: '#075BFF', borderRadius: 17, paddingHorizontal: 15, paddingVertical: 9 },
  messageSendText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  backdrop: { backgroundColor: '#FFFFFF', flex: 1 }, screen: { flex: 1 }, audioBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: '#FFFFFF' }, remoteVideo: { ...StyleSheet.absoluteFillObject }, previewRemoteVideo: { ...StyleSheet.absoluteFillObject, alignItems: 'center', backgroundColor: '#EAF1FF', justifyContent: 'center' }, previewVideoText: { color: '#101828', fontSize: 18, fontWeight: '700' }, previewLocalVideo: { alignItems: 'center', backgroundColor: '#DCE8FF', borderColor: '#FFFFFF', borderRadius: 10, borderWidth: 1, height: 150, justifyContent: 'center', position: 'absolute', right: 20, top: 82, width: 106 }, previewLocalText: { color: '#101828', fontSize: 12, fontWeight: '700', textAlign: 'center' }, content: { alignItems: 'center', flex: 1, justifyContent: 'space-between', paddingHorizontal: 24, paddingVertical: 36 }, label: { color: '#667085', fontSize: 14, fontWeight: '700', marginTop: 18 }, remote: { color: '#101828', fontSize: 30, fontWeight: '700', marginTop: 12, textAlign: 'center' }, remotePlaceholder: { minHeight: 48 }, status: { color: '#667085', fontSize: 16, marginTop: 8 }, localVideo: { borderColor: '#FFFFFF', borderRadius: 10, borderWidth: 1, height: 150, position: 'absolute', right: 20, top: 82, width: 106 }, incomingRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-around', marginBottom: 34, width: '100%' }, controlsArea: { alignItems: 'center', marginBottom: 12, width: '100%' }, grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginBottom: 22, rowGap: 18, width: '100%' }, controlItem: { alignItems: 'center', width: '33.333%' }, control: { alignItems: 'center', backgroundColor: '#075BFF', borderColor: '#C9DAFF', borderRadius: 35, borderWidth: 1, height: 70, justifyContent: 'center', shadowColor: '#075BFF', shadowOpacity: 0.12, shadowRadius: 10, width: 70 }, controlSelected: { backgroundColor: '#053EC4', borderColor: '#075BFF' }, previewDisabled: { opacity: 0.38 }, controlText: { color: '#344054', fontSize: 12, fontWeight: '600', marginTop: 8, textAlign: 'center' }, actionItem: { alignItems: 'center', minWidth: 96 }, actionCircle: { alignItems: 'center', borderColor: '#E5EAF2', borderRadius: 39, borderWidth: 1, height: 78, justifyContent: 'center', shadowColor: '#0B2559', shadowOffset: { height: 7, width: 0 }, shadowOpacity: 0.14, shadowRadius: 12, width: 78 }, actionGreen: { backgroundColor: '#30D158' }, actionRed: { backgroundColor: '#FF453A' }, actionText: { color: '#344054', fontSize: 14, fontWeight: '600', marginTop: 9 }, pressed: { opacity: 0.72, transform: [{ scale: 0.96 }] },
});
