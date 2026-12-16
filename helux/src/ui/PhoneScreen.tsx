import {
  CALL_LANGUAGES, CallService, ClassicTranslationSwitch, TranslatorCallService,
  getLocalCallableIdentity, isPhoneBackendConfigured, normalizePhone, registerIncomingCallPush,
  requestAndroidFullScreenPermission, useCallHistory, useContacts, useKeypad, usePhoneCalls,
  type CallingProfile, type CallLanguage, type CallState,
} from '@reign/phone-engine';
import * as Contacts from 'expo-contacts';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { RoomEvent, type Participant } from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, AppState, FlatList, Linking, Platform, ScrollView, TextInput, Vibration, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeluxTheme } from './theme';
import { Signup } from './signup/Signup';
import { signupFonts } from './signup/SignupScreen';
import { registerHeluxPhone, signOutHelux } from './signup/registerHeluxPhone';
import { IncomingScreen, languageLabel, TranslatorScreen, VideoCallScreen, VoiceCallScreen } from './folder2/CallScreens';
import { KeypadScreen, RecentsScreen, SettingsScreen, type CallDetail, type Preferences } from './folder2/PhoneTabs';
import { Action, MessageSheet, Sheet } from './folder2/Sheets';
import { Backdrop, Copy, glass, muted } from './folder2/Design';
import { loadDetails, loadPreferences, playOpeningSound, readNickname, saveDetails, saveNickname, savePreferences } from './folder2/preferences';
import { enableVoiceCommands, useVoiceCommands } from './folder2/VoiceCommands';

type Tab = 'recents' | 'keypad' | 'settings';
type Pane = 'menu' | 'contacts' | 'dial' | 'languages' | 'messages' | 'profile' | 'tutorial' | 'memory';

function callType(call: CallState, translated: boolean): CallDetail['media'] {
  return translated ? 'translator' : call.mediaKind === 'video' || call.cameraEnabled || call.remoteVideoTrack ? 'video' : 'voice';
}

function dialingNumber(raw: string) {
  const value = raw.trim();
  if (value.startsWith('+')) return normalizePhone(value);
  const digits = value.replace(/\D/g, '');
  return normalizePhone(digits.length === 11 && digits.startsWith('1') ? `+${digits}` : `+1${digits}`);
}

const sameNumber = (a: string, b: string) => {
  try { return dialingNumber(a) === dialingNumber(b); } catch { return false; }
};

export function PhoneScreen() {
  const [preferences, setPreferences] = useState(loadPreferences);
  const preferenceRef = useRef(preferences);
  const [fontsLoaded, fontError] = useFonts(signupFonts);

  const update = (changes: Partial<Preferences>) => {
    const next = { ...preferenceRef.current, ...changes };
    savePreferences(next);
    preferenceRef.current = next;
    setPreferences(next);
  };

  useEffect(() => {
    if (preferenceRef.current.openingSound) {
      try { playOpeningSound(); } catch { /* A silent launch is valid on devices without audio. */ }
    }
  }, []);

  return <HeluxTheme color={preferences.color}>
    {fontsLoaded || fontError ? <PhoneWorkspace preferences={preferences} update={update} />
      : <View style={{ flex: 1, backgroundColor: '#000' }} />}
  </HeluxTheme>;
}

function PhoneWorkspace({ preferences, update }: {
  preferences: Preferences; update: (changes: Partial<Preferences>) => void;
}) {
  const safe = useSafeAreaInsets();
  const [profile, setProfile] = useState<CallingProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [tab, setTab] = useState<Tab>('recents');
  const [pane, setPane] = useState<Pane | null>(null);
  const [details, setDetails] = useState<Record<string, CallDetail>>({});
  const lastCall = useRef<{ id: string; media: CallDetail['media']; connectedAt: number | null } | null>(null);
  const [push, setPush] = useState(false);
  const [videoRequested, setVideoRequested] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [speechMenu, setSpeechMenu] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [nickname, setNickname] = useState('');
  const report = useCallback((problem: unknown) => {
    setError(problem instanceof Error ? problem.message : 'Something went wrong. Please try again.');
  }, []);
  const { classic, translator, switchStage, switchNotice } = usePhoneCalls(profile, report);
  const contacts = useContacts();
  const keypad = useKeypad();
  const history = useCallHistory();
  const online = isPhoneBackendConfigured();
  const classicActive = classic.status !== 'idle' && classic.status !== 'ended';
  const translated = translator.status !== 'idle' && translator.status !== 'ended';
  const active = translated ? translator : classic;
  const callOpen = translated || classicActive;
  const controller = translated ? TranslatorCallService : CallService;
  const incoming = callOpen && active.status === 'ringing' && active.role === 'recipient';
  const callId = active.callId;
  const language = preferences.language;
  const myLanguage: CallLanguage = language === 'English' ? 'Spanish' : 'English';
  const pair = swapped ? [language, myLanguage] as const : [myLanguage, language] as const;
  const choices = { callerLanguage: myLanguage, recipientLanguage: language, callerVoice: 'female', recipientVoice: 'male' } as const;
  const canCall = Boolean(profile && !busy && !callOpen);
  const name = (active.remotePhone && contacts.contacts.find(contact =>
    contact.phoneNumbers.some(number => sameNumber(number.value, active.remotePhone)))?.displayName)
    || active.remoteLabel || active.remotePhone || 'Call';

  useEffect(() => {
    let alive = true;
    if (!online) { setLoading(false); return; }
    void getLocalCallableIdentity().then(value => { if (alive) setProfile(value); })
      .catch(problem => { if (alive) report(problem); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [online, report]);

  useEffect(() => {
    let alive = true;
    setDetails(profile ? loadDetails(profile) : {});
    lastCall.current = null;
    if (profile) void readNickname(profile).then(value => {
      if (alive) {
        try { update({ preferredName: value || '' }); } catch (problem) { report(problem); }
      }
    }).catch(problem => { if (alive) report(problem); });
    const checkPush = async () => {
      setPush(false);
      if (!profile) return;
      const [enabled, permission] = await Promise.all([
        SecureStore.getItemAsync(`phone.${profile.appId}.${profile.userId}.push`), Notifications.getPermissionsAsync(),
      ]);
      if (alive) setPush(enabled === 'enabled' && permission.granted);
    };
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void checkPush().catch(report);
    });
    void checkPush().catch(report);
    return () => { alive = false; subscription.remove(); };
  }, [profile, report]);

  useEffect(() => {
    if (!profile) return;
    if (callOpen && callId) {
      const media = callType(active, translated);
      const current = lastCall.current;
      lastCall.current = { id: callId, connectedAt: active.connectedAt,
        media: current?.id === callId && current.media === 'video' && media === 'voice' ? 'video' : media };
      return;
    }
    const finished = lastCall.current;
    if (!finished) return;
    lastCall.current = null;
    const seconds = finished.connectedAt ? Math.max(0, Math.round((Date.now() - finished.connectedAt) / 1000)) : undefined;
    const next = { ...details };
    delete next[finished.id];
    const ordered = { [finished.id]: { media: finished.media, seconds }, ...next };
    const limited = Object.fromEntries(Object.entries(ordered).slice(0, 100));
    setDetails(limited);
    try { saveDetails(profile, limited); } catch (problem) { report(problem); }
  }, [profile, callOpen, callId, active, translated, details, report]);

  useEffect(() => {
    setVideoRequested(false);
    if (!callId) setSwapped(false);
  }, [callId]);

  useEffect(() => {
    if (incoming) {
      setPane(null);
      setSpeechMenu(false);
    } else if (!callOpen) setPane(previous => previous === 'messages' ? null : previous);
  }, [incoming, callOpen]);

  useEffect(() => {
    setSpeaking(false);
    const room = CallService.getTranslationHandoffRoom(classic.callId);
    if (!room || translated) return;
    const changed = (participants: Participant[]) => setSpeaking(participants.length > 0);
    room.on(RoomEvent.ActiveSpeakersChanged, changed);
    return () => { room.off(RoomEvent.ActiveSpeakersChanged, changed); };
  }, [classic.callId, classic.status, translated]);

  const run = (action: () => Promise<unknown>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    void (async () => {
      try { await action(); } catch (problem) { report(problem); }
      finally { inFlight.current = false; setBusy(false); }
    })();
  };
  const tap = () => { if (preferences.haptics) Vibration.vibrate(12); };
  const navigate = (next: Tab) => { setSpeechMenu(false); setPane(null); setTab(next); };
  const voice = useVoiceCommands(preferences.voiceCommands ? incoming ? 'incoming' : speechMenu && !callOpen ? 'menu' : null : null,
    command => {
      if (incoming && command === 'answer') run(() => controller.acceptCall());
      else if (incoming && command === 'decline') run(() => controller.declineCall());
      else if (command !== 'answer' && command !== 'decline') navigate(command);
    }, () => setSpeechMenu(false));

  const dial = (raw: string, media: CallDetail['media'], label?: string) => {
    if (!canCall) return;
    tap();
    run(async () => {
      const target = dialingNumber(raw);
      setPane(null);
      if (media === 'translator') {
        await TranslatorCallService.createCall(target, label || target, myLanguage, language, 'female', 'male');
      } else await CallService.createCall(target, label || target, media === 'video' ? 'video' : 'audio');
    });
  };
  const end = () => run(async () => { ClassicTranslationSwitch.cancel(); await controller.endCall(); });
  const onTranslate = () => run(() => ClassicTranslationSwitch.offer(choices));
  const onMute = () => run(() => controller.toggleMute());
  const onSpeaker = () => run(() => controller.toggleSpeaker());
  const translateDisabled = switchStage !== 'idle';
  const openMenu = () => setPane('menu');
  const close = () => setPane(null);
  const addContact = () => run(async () => {
    const number = dialingNumber(keypad.number);
    await contacts.requestAndImport();
    await Contacts.presentFormAsync(null, { name: '', contactType: Contacts.ContactTypes.Person,
      phoneNumbers: [{ label: 'mobile', number }] }, { isNew: true });
    await contacts.refresh();
  });
  const onRemind = () => run(async () => {
    const permission = await Notifications.requestPermissionsAsync();
    if (!permission.granted) throw new Error('Allow notifications to set a callback reminder.');
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('helux-reminders', {
      name: 'Helux reminders', importance: Notifications.AndroidImportance.DEFAULT,
    });
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Helux callback reminder', body: `Call ${name} back.` },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 3600,
        channelId: Platform.OS === 'android' ? 'helux-reminders' : undefined },
    });
    Alert.alert('Reminder set', 'Helux will remind you in one hour.');
  });
  const notifications = () => {
    if (push) {
      Alert.alert('Notifications', 'Manage Helux notifications in device Settings.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Open Settings', onPress: () => { void Linking.openSettings().catch(report); } },
        ...(Platform.OS === 'android' ? [{ text: 'Allow lock-screen ringing', onPress: () => run(requestAndroidFullScreenPermission) }] : []),
      ]);
    } else run(async () => { await registerIncomingCallPush(); setPush(true); });
  };

  if (loading) return <Backdrop />;
  if (online && !profile) return <Signup busy={busy} error={error}
    onRegister={input => run(async () => setProfile(await registerHeluxPhone(input)))} />;

  const media = { call: active, name, busy, translateDisabled, onEnd: end, onTranslate, onMute, onSpeaker };
  let screen;
  if (incoming) {
    screen = <IncomingScreen call={active} name={name} busy={busy} speechActive={voice} encrypted={!translated}
      onAnswer={() => run(() => controller.acceptCall())} onDecline={() => run(() => controller.declineCall())} onRemind={onRemind}
      onMessage={() => run(() => Linking.openURL(`sms:${normalizePhone(active.remotePhone)}`))} />;
  } else if (translated) {
    screen = <TranslatorScreen {...media} languages={pair} onSwap={() => setSwapped(previous => !previous)}
      pending={active.status === 'connecting' || active.status === 'reconnecting'} />;
  } else if (classicActive) {
    const video = videoRequested || callType(classic, false) === 'video';
    screen = video ? <VideoCallScreen {...media} onFlip={() => run(() => CallService.flipCamera())}
      onCamera={() => run(() => CallService.toggleCamera())} /> : <VoiceCallScreen {...media} speaking={speaking}
      onVideo={() => run(async () => { await CallService.toggleCamera(); setVideoRequested(true); })}
      onText={() => setPane('messages')}
      onAdd={() => Alert.alert('Add call', 'End this call before starting another.', [
        { text: 'Keep this call', style: 'cancel' },
        { text: 'End and open keypad', onPress: () => { navigate('keypad'); end(); } },
      ])} />;
  } else if (tab === 'keypad') {
    screen = <KeypadScreen openMenu={openMenu} listening={voice} keypad={keypad} tap={tap} disabled={!canCall || !keypad.number}
      onCall={() => dial(keypad.number, 'voice')} onOptions={() => setPane('dial')} onAddContact={addContact} />;
  } else if (tab === 'settings') {
    screen = <SettingsScreen openMenu={openMenu} listening={voice} profile={profile} preferences={preferences} push={push} disabled={busy}
      update={changes => { try { update(changes); tap(); } catch (problem) { report(problem); } }}
      onProfile={() => { setNickname(preferences.preferredName); setPane('profile'); }}
      onMemory={() => setPane('memory')} onTutorial={() => setPane('tutorial')} onVoice={() => Alert.alert('Helux voice', 'Cedar')}
      onLanguage={() => setPane('languages')} onNotifications={notifications}
      onEncryption={() => Alert.alert('Encrypted by default', 'Helux voice and video use encrypted media transport.')}
      onSignOut={() => Alert.alert('Sign out of Helux?', 'You can register again on this device.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => run(async () => {
          await signOutHelux();
          setProfile(null);
          navigate('recents');
        }) },
      ])} />;
  } else {
    screen = <RecentsScreen openMenu={openMenu} listening={voice} calls={history} details={details} disabled={!canCall}
      onCallback={(call, type, label) => dial(call.phone, type, label)} />;
  }

  const message = error || active.error || classic.error || switchNotice
    || (!online ? 'Phone backend setup is pending.' : '');
  return <View style={{ flex: 1 }}>
    {screen}
    {message && <View accessibilityRole="alert" pointerEvents="none" style={{
      position: 'absolute', top: safe.top + 3, left: 16, right: 16, borderRadius: 12,
      backgroundColor: '#141827F2', padding: 8,
    }}><Copy size={12}>{message}</Copy></View>}
    {switchStage === 'incoming' && <Sheet title="Switch to translation?" onClose={() => ClassicTranslationSwitch.decline()}>
      <Action onPress={() => run(() => ClassicTranslationSwitch.accept())}>Accept translation</Action>
      <Action onPress={() => ClassicTranslationSwitch.decline()}>Decline translation</Action>
    </Sheet>}
    {pane === 'menu' && <Sheet title="Helux" onClose={close}>
      <Action onPress={() => navigate('recents')}>Recents</Action>
      <Action onPress={() => navigate('keypad')}>Keypad</Action>
      <Action onPress={() => navigate('settings')}>Settings</Action>
      <Action onPress={() => setPane('contacts')}>Contacts</Action>
      <Action disabled={!canCall || !keypad.number} onPress={() => setPane('dial')}>Video or translator call</Action>
      {preferences.voiceCommands && <Action onPress={() => { close(); setSpeechMenu(true); }}>Speak a command</Action>}
    </Sheet>}
    {pane === 'contacts' && <Sheet title="Contacts" onClose={close}>
      <Action onPress={() => run(contacts.requestAndImport)} disabled={contacts.loading}>Import contacts</Action>
      {contacts.error && <Copy color={muted}>{contacts.error}</Copy>}
      <FlatList data={contacts.contacts} keyExtractor={contact => contact.id} renderItem={({ item }) => {
        const value = item.phoneNumbers[0]?.value;
        return value ? <Action onPress={() => { keypad.setNumber(value); navigate('keypad'); }}>{item.displayName}</Action> : null;
      }} />
    </Sheet>}
    {pane === 'dial' && <Sheet title="Call options" onClose={close}>
      <Action disabled={!canCall} onPress={() => dial(keypad.number, 'video')}>Video call</Action>
      <Action disabled={!canCall} onPress={() => dial(keypad.number, 'translator')}>Translator call</Action>
      <Action onPress={() => setPane('languages')}>{languageLabel(myLanguage)} ⇄ {languageLabel(language)}</Action>
    </Sheet>}
    {pane === 'languages' && <Sheet title="Translator language" onClose={close}>
      <ScrollView>{CALL_LANGUAGES.map(value => <Action key={value} onPress={() => {
        try { update({ language: value }); close(); } catch (problem) { report(problem); }
      }}>{languageLabel(value)}{language === value ? ' ✓' : ''}</Action>)}</ScrollView>
    </Sheet>}
    {pane === 'messages' && callId && classicActive && <MessageSheet callId={callId} onClose={close} report={report} />}
    {pane === 'tutorial' && <Sheet title="Voice commands" onClose={close}>
      <Copy style={{ marginBottom: 16 }}>Say “answer” or “decline” while an incoming call is onscreen. From the Helux menu,
        choose Speak a command and say “recents,” “keypad,” or “settings.”</Copy>
      <Action disabled={busy} onPress={() => run(async () => {
        if (!preferences.voiceCommands) await enableVoiceCommands();
        update({ voiceCommands: !preferences.voiceCommands });
        close();
      })}>{preferences.voiceCommands ? 'Turn off voice commands' : 'Enable on-device voice commands'}</Action>
    </Sheet>}
    {pane === 'profile' && profile && <Sheet title="Preferred name" onClose={close}>
      <TextInput value={nickname} onChangeText={setNickname} accessibilityLabel="Preferred name"
        placeholder={profile.firstName} placeholderTextColor={muted} maxLength={48}
        style={{ height: 48, paddingHorizontal: 14, marginBottom: 8, color: '#FFF', borderRadius: 14, backgroundColor: glass }} />
      <Action disabled={busy} onPress={() => run(async () => {
        await saveNickname(profile, nickname.trim());
        update({ preferredName: nickname.trim() });
        close();
      })}>Save</Action>
    </Sheet>}
    {pane === 'memory' && <Sheet title="What Helux remembers" onClose={close}>
      <Copy style={{ marginBottom: 16 }}>Preferred name: {preferences.preferredName || 'Uses your profile name'}</Copy>
      {profile && preferences.preferredName ? <Action disabled={busy} onPress={() => run(async () => {
        await saveNickname(profile, '');
        update({ preferredName: '' });
        close();
      })}>Clear preferred name</Action> : null}
    </Sheet>}
  </View>;
}
