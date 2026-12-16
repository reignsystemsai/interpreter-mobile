import { useCallback, useEffect, useState } from 'react';
import { Button, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { VideoView } from '@livekit/react-native';
import {
  CALL_LANGUAGES, CallService, ClassicTranslationSwitch, DIAL_KEYS, TranslatorCallService,
  getLocalCallableIdentity, isPhoneBackendConfigured, normalizePhone, registerPhone,
  registerIncomingCallPush, requestAndroidFullScreenPermission,
  useCallHistory, useKeypad, usePhoneCalls, type CallingProfile, type CallLanguage,
} from '@reign/phone-engine';

import phone from '../../phone.config';
import { Signup } from './signup/Signup';
import { ContactsScreen } from './workspace/ContactsScreen';
import { InboxScreen } from './workspace/InboxScreen';
import { PhotosScreen } from './workspace/PhotosScreen';
import { colors, workspace } from './workspace/styles';

const tabs = ['Calls', 'Contacts', 'Inbox', 'Photos'] as const;

export function PhoneScreen() {
  const [profile, setProfile] = useState<CallingProfile | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [callerLanguage, setCallerLanguage] = useState<CallLanguage>('English');
  const [recipientLanguage, setRecipientLanguage] = useState<CallLanguage>('Spanish');
  const report = useCallback((problem: unknown) => {
    setError(problem instanceof Error ? problem.message : String(problem));
  }, []);
  const { classic, translator, switchStage, switchNotice } = usePhoneCalls(profile, report);
  const keypad = useKeypad();
  const [tab, setTab] = useState<typeof tabs[number]>('Calls');
  const [initialAddress, setInitialAddress] = useState<{ phone: string; label: string }>();
  const history = useCallHistory();
  const online = isPhoneBackendConfigured();

  useEffect(() => {
    if (online) void getLocalCallableIdentity().then(setProfile).catch(report);
  }, [online, report]);

  const run = (action: () => Promise<unknown>) => {
    if (busy) return;
    setError('');
    setBusy(true);
    void action().catch(report).finally(() => setBusy(false));
  };
  const translated = translator.status !== 'idle';
  const active = translated ? translator : classic;
  const controller = translated ? TranslatorCallService : CallService;
  useEffect(() => {
    if (active.status === 'ringing') setTab('Calls');
  }, [active.status]);
  const visibleTab = active.status === 'idle' ? tab : 'Calls';
  const canDial = Boolean(profile && keypad.number.trim() && active.status === 'idle' && !busy);
  const choice = { callerLanguage, recipientLanguage, callerVoice: 'female', recipientVoice: 'male' } as const;
  const cycle = (language: CallLanguage) => CALL_LANGUAGES[(CALL_LANGUAGES.indexOf(language) + 1) % CALL_LANGUAGES.length] ?? 'English';
  const field = (label: string, value: string, change: (value: string) => void, keyboardType?: 'phone-pad' | 'number-pad' | 'email-address') =>
    <TextInput accessibilityLabel={label} placeholder={label} value={value} onChangeText={change}
      keyboardType={keyboardType} autoCapitalize="none" style={{ borderWidth: 1, padding: 10 }} />;

  if (online && !profile) return <Signup busy={busy} error={error}
    onRegister={input => run(async () => setProfile(await registerPhone(input)))} />;

  return <SafeAreaView style={workspace.container}>
    {profile && <View accessibilityRole="tablist" style={{ flexDirection: 'row', paddingHorizontal: 12, paddingBottom: 12, gap: 6 }}>
      {tabs.map(label => <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: visibleTab === label, disabled: active.status !== 'idle' && label !== 'Calls' }}
        disabled={active.status !== 'idle' && label !== 'Calls'} onPress={() => { setInitialAddress(undefined); setTab(label); }}
        style={{ flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
          backgroundColor: visibleTab === label ? colors.blue : colors.panel }}>
        <Text style={workspace.actionText}>{label}</Text>
      </Pressable>)}
    </View>}
    {profile && visibleTab === 'Contacts' && <ContactsScreen
      onDial={number => { keypad.setNumber(number); setTab('Calls'); }}
      onText={(number, label) => { setInitialAddress({ phone: number, label }); setTab('Inbox'); }} />}
    {profile && visibleTab === 'Inbox' && <InboxScreen deviceId={profile.deviceId} initialAddress={initialAddress} />}
    {profile && visibleTab === 'Photos' && <PhotosScreen key={profile.userId} userId={profile.userId} />}
    {visibleTab === 'Calls' && <ScrollView style={{ backgroundColor: phone.colors.background }} contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: phone.colors.text, fontSize: 22 }}>{phone.name}</Text>
      {!online && <Text>Phone backend setup is pending.</Text>}
      {profile && <>
        <Text>{profile.displayName} · {profile.phoneE164}</Text>
        <Button title="Enable incoming push" disabled={busy} onPress={() => run(registerIncomingCallPush)} />
        <Button title="Allow Android lock-screen ringing" onPress={() => run(requestAndroidFullScreenPermission)} />
      </>}
      {active.status !== 'idle' && <>
        <Text>{active.remoteLabel || active.remotePhone || 'Incoming call'} · {active.status}</Text>
        {active.remoteVideoTrack && <VideoView style={{ height: 200 }} videoTrack={active.remoteVideoTrack} />}
        {active.localVideoTrack && <VideoView style={{ height: 120 }} videoTrack={active.localVideoTrack} mirror />}
        {active.status === 'ringing' && active.role === 'recipient' ? <>
          <Button title="Answer" disabled={busy} onPress={() => run(() => controller.acceptCall())} />
          <Button title="Decline" disabled={busy} onPress={() => run(() => controller.declineCall())} />
        </> : <Button title="End call" onPress={() => run(async () => {
          ClassicTranslationSwitch.cancel();
          await controller.endCall();
        })} />}
        {active.status === 'connected' && <>
          <Button title={active.muted ? 'Unmute' : 'Mute'} onPress={() => run(() => controller.toggleMute())} />
          <Button title="Toggle speaker" onPress={() => run(() => controller.toggleSpeaker())} />
          {!translated && <>
            <Button title="Toggle camera" onPress={() => run(() => CallService.toggleCamera())} />
            <Button title="Switch to translation" disabled={switchStage !== 'idle' || callerLanguage === recipientLanguage}
              onPress={() => run(() => ClassicTranslationSwitch.offer(choice))} />
          </>}
        </>}
      </>}
      {switchStage === 'incoming' && <>
        <Text>The other caller wants to switch to translation.</Text>
        <Button title="Accept translation" onPress={() => run(() => ClassicTranslationSwitch.accept())} />
        <Button title="Decline translation" onPress={() => ClassicTranslationSwitch.decline()} />
      </>}
      {switchStage !== 'idle' && <Text>Translation switch · {switchStage}</Text>}
      {switchNotice ? <Text>{switchNotice}</Text> : null}
      {error || active.error || classic.error ? <Text accessibilityRole="alert">{error || active.error || classic.error}</Text> : null}
      {field('Dial a number', keypad.number, keypad.setNumber, 'phone-pad')}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
        {DIAL_KEYS.map((key) => <Button key={key} title={key} onPress={() => keypad.pressKey(key)} />)}
        <Button title="Delete" onPress={keypad.backspace} />
      </View>
      <Button title="Call" disabled={!canDial} onPress={() => run(() => CallService.createCall(keypad.number, normalizePhone(keypad.number)))} />
      <Button title="Video call" disabled={!canDial} onPress={() => run(() => CallService.createCall(keypad.number, normalizePhone(keypad.number), 'video'))} />
      <Button title={`My language · ${callerLanguage}`} onPress={() => setCallerLanguage(cycle(callerLanguage))} />
      <Button title={`Their language · ${recipientLanguage}`} onPress={() => setRecipientLanguage(cycle(recipientLanguage))} />
      <Button title="Translator call" disabled={!canDial || callerLanguage === recipientLanguage}
        onPress={() => run(() => TranslatorCallService.createCall(keypad.number, normalizePhone(keypad.number), callerLanguage, recipientLanguage, 'female', 'male'))} />
      {history.length > 0 && <Text>Recent calls</Text>}
      {history.map((call) => <Button key={call.id} title={`${call.label} · ${call.kind}`}
        disabled={!call.phone} onPress={() => keypad.setNumber(call.phone)} />)}
    </ScrollView>}
  </SafeAreaView>;
}
