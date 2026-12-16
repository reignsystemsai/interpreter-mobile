import { useCallback, useEffect, useState } from 'react';
import { Button, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { VideoView } from '@livekit/react-native';
import {
  CALL_LANGUAGES, CallService, ClassicTranslationSwitch, DIAL_KEYS, TranslatorCallService,
  confirmPhoneRegistration, getLocalCallableIdentity, isPhoneBackendConfigured, normalizePhone,
  registerIncomingCallPush, requestAndroidFullScreenPermission, requestPhoneRegistrationCode,
  useCallHistory, useContacts, useKeypad, usePhoneCalls, type CallingProfile, type CallLanguage,
} from '@reign/phone-engine';

import phone from '../../phone.config';

export function PhoneScreen() {
  const [profile, setProfile] = useState<CallingProfile | null>(null);
  const [firstName, first] = useState('');
  const [lastName, last] = useState('');
  const [email, setEmail] = useState('');
  const [registrationPhone, setRegistrationPhone] = useState('');
  const [code, setCode] = useState('');
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [callerLanguage, setCallerLanguage] = useState<CallLanguage>('English');
  const [recipientLanguage, setRecipientLanguage] = useState<CallLanguage>('Spanish');
  const report = useCallback((problem: unknown) => {
    setError(problem instanceof Error ? problem.message : String(problem));
  }, []);
  const { classic, translator, switchStage, switchNotice } = usePhoneCalls(profile, report);
  const keypad = useKeypad();
  const contacts = useContacts();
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
  const canDial = Boolean(profile && keypad.number.trim() && active.status === 'idle' && !busy);
  const choice = { callerLanguage, recipientLanguage, callerVoice: 'female', recipientVoice: 'male' } as const;
  const cycle = (language: CallLanguage) => CALL_LANGUAGES[(CALL_LANGUAGES.indexOf(language) + 1) % CALL_LANGUAGES.length] ?? 'English';
  const field = (label: string, value: string, change: (value: string) => void, keyboardType?: 'phone-pad' | 'number-pad' | 'email-address') =>
    <TextInput accessibilityLabel={label} placeholder={label} value={value} onChangeText={change}
      keyboardType={keyboardType} autoCapitalize="none" style={{ borderWidth: 1, padding: 10 }} />;

  return <SafeAreaView style={{ flex: 1, backgroundColor: phone.colors.background }}>
    <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: phone.colors.text, fontSize: 22 }}>{phone.name}</Text>
      {!online && <Text>Phone backend setup is pending.</Text>}
      {online && !profile && <>
        {field('First name', firstName, first)}
        {field('Last name', lastName, last)}
        {field('Email', email, setEmail, 'email-address')}
        {field('Phone including country code', registrationPhone, setRegistrationPhone, 'phone-pad')}
        <Button title="Send verification code" disabled={busy} onPress={() => run(async () => {
          await requestPhoneRegistrationCode(registrationPhone);
          setRequested(true);
        })} />
        {requested && <>
          {field('Verification code', code, setCode, 'number-pad')}
          <Button title="Verify and register" disabled={busy} onPress={() => run(async () => {
            setProfile(await confirmPhoneRegistration({ firstName, lastName, phone: registrationPhone, email, code }));
          })} />
        </>}
      </>}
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
      <Button title="Import contacts" disabled={contacts.loading} onPress={() => run(contacts.requestAndImport)} />
      {contacts.error ? <Text>{contacts.error}</Text> : null}
      {contacts.contacts.slice(0, 30).map(({ id, displayName, phoneNumbers }) => {
        const number = phoneNumbers[0]?.value;
        return number ? <Button key={id} title={displayName} onPress={() => keypad.setNumber(number)} /> : null;
      })}
      {history.length > 0 && <Text>Recent calls</Text>}
      {history.map((call) => <Button key={call.id} title={`${call.label} · ${call.kind}`}
        disabled={!call.phone} onPress={() => keypad.setNumber(call.phone)} />)}
    </ScrollView>
  </SafeAreaView>;
}
