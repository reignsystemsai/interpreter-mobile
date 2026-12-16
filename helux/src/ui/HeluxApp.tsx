import {
  CALL_LANGUAGES, CallService, ClassicTranslationSwitch, TranslatorCallService,
  getLocalCallableIdentity, isPhoneBackendConfigured, normalizePhone,
  useCallHistory, useContacts, useKeypad, usePhoneCalls,
  type CallingProfile, type CallLanguage, type CallState, type InterpreterContact,
} from '@reign/phone-engine';
import * as Contacts from 'expo-contacts';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, AppState, Linking, Platform, ScrollView, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeluxTheme } from './theme';
import { Signup } from './signup/Signup';
import { signupFonts } from './signup/SignupScreen';
import { registerHeluxPhone, signOutHelux } from './signup/registerHeluxPhone';
import { IncomingScreen, languageLabel, TranslatorScreen, VideoCallScreen, VoiceCallScreen } from './folder2/CallScreens';
import { KeypadScreen, RecentsScreen, SettingsScreen, type CallDetail, type Preferences } from './folder2/PhoneTabs';
import { Action, Sheet } from './folder2/Sheets';
import { Backdrop, Copy, glass, muted } from './folder2/Design';
import { loadDetails, loadPreferences, readNickname, saveDetails, saveNickname, savePreferences } from './folder2/preferences';
import { enableVoiceCommands, useVoiceCommands } from './folder2/VoiceCommands';
import { playAgentsReport, playOpening } from './orb/playOpening';
import { AgentsScreen, ContactsScreen, HomeScreen } from './workspace/Screens';
import { Compose, type Address } from './workspace/Compose';
import { InboxScreen } from './workspace/InboxScreen';
import { importPhoto, loadPhotos } from './workspace/photos';
import { useCallMedia } from './workspace/callMedia';
import { useHeluxVoiceOutput } from './workspace/voiceOutput';
import { signOutOfHelixCore } from './workspace/helixCore';

const TOUR = 'Great. This is home. Tap the plus for everything: calls, texts, email, contacts, keypad and settings. '
  + 'Or just talk to me. Say recents, keypad or settings, or say text Mom, I\'m on my way. '
  + 'Wherever you are, say home, or say Helux, and I\'ll bring you right back here. That\'s it. I\'m ready when you are.';

type Tab = 'home' | 'agents' | 'recents' | 'keypad' | 'settings';
type Pane = 'menu' | 'sounds' | 'contacts' | 'contact' | 'dial' | 'languages' | 'compose' | 'inbox' | 'profile' | 'tutorial' | 'memory';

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

export function HeluxApp() {
  const [preferences, setPreferences] = useState(loadPreferences);
  const preferenceRef = useRef(preferences);
  const [fontsLoaded, fontError] = useFonts(signupFonts);

  const update = (changes: Partial<Preferences>) => {
    const next = { ...preferenceRef.current, ...changes };
    savePreferences(next);
    preferenceRef.current = next;
    setPreferences(next);
  };

  return <HeluxTheme color={preferences.color}>
    {fontsLoaded || fontError ? <HeluxWorkspace preferences={preferences} update={update} />
      : <View style={{ flex: 1, backgroundColor: '#000' }} />}
  </HeluxTheme>;
}

function HeluxWorkspace({ preferences, update }: {
  preferences: Preferences; update: (changes: Partial<Preferences>) => void;
}) {
  const safe = useSafeAreaInsets();
  const [profile, setProfile] = useState<CallingProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [tab, setTab] = useState<Tab>('home');
  const [pane, setPane] = useState<Pane | null>(null);
  const [details, setDetails] = useState<Record<string, CallDetail>>({});
  const lastCall = useRef<{ id: string; media: CallDetail['media']; connectedAt: number | null } | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [selectedContact, setSelectedContact] = useState<InterpreterContact | null>(null);
  const [address, setAddress] = useState<Address>({ phone: '' });
  const [intro, setIntro] = useState(true);
  const [homeVisit, setHomeVisit] = useState(0);
  const appState = useRef(AppState.currentState);
  const voiceOutput = useHeluxVoiceOutput();
  const [videoRequested, setVideoRequested] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [speechMenu, setSpeechMenu] = useState(false);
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
  const liveMedia = useCallMedia(active, translated);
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
    setPhotos(profile ? loadPhotos(profile.userId) : {});
    return () => { alive = false; };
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
    }
  }, [incoming, callOpen]);

  // Helux's entrance (grow-in + swoosh + shake) runs EVERY time the home screen comes up:
  // app opened, app brought back from the background, or navigating back to Home.
  // The swoosh can be muted from the plus menu → Sounds.
  const soundPrefs = useRef(preferences);
  soundPrefs.current = preferences;
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && appState.current !== 'active') setHomeVisit(visit => visit + 1);
      appState.current = state;
    });
    return () => sub.remove();
  }, []);
  // First open after sign-up: as Helux lands, he introduces himself (in his one voice, Cedar)
  // and offers the tour. "Yes" → spoken tour; "no" → short reply. It happens once.
  const askingTour = useRef(false);
  useEffect(() => {
    if (loading || !profile || callOpen || tab !== 'home' || preferences.toured) return;
    const timer = setTimeout(() => {
      try { update({ toured: true }); } catch (problem) { report(problem); }
      askingTour.current = true;
      void voiceOutput.speak('My name is Helux. Is it okay if I show you around?').catch(report);
      setTimeout(() => { askingTour.current = false; }, 20000);
    }, 1900);
    return () => clearTimeout(timer);
  }, [loading, profile, callOpen, tab, preferences.toured]);

  // Ask once for speech + mic permission so hands-free listening can start.
  const askedVoice = useRef(false);
  useEffect(() => {
    if (loading || (online && !profile) || !preferences.voiceCommands || askedVoice.current) return;
    askedVoice.current = true;
    void enableVoiceCommands().catch(() => undefined);
  }, [loading, online, profile, preferences.voiceCommands]);

  useEffect(() => {
    if (loading || (online && !profile) || callOpen || tab !== 'home') return;
    const { openingSound, haptics } = soundPrefs.current;
    setIntro(true);
    if (openingSound || haptics) void playOpening(openingSound, haptics);
    const timer = setTimeout(() => setIntro(false), 2200);
    return () => clearTimeout(timer);
  }, [loading, online, profile, callOpen, tab, homeVisit]);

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
  const tap = () => { if (preferences.haptics) void Haptics.selectionAsync().catch(() => undefined); };
  const navigate = (next: Tab) => {
    setSpeechMenu(false);
    setPane(null);
    if (next === 'home') setHomeVisit(visit => visit + 1);
    setTab(next);
    if (next === 'agents') void playAgentsReport();
  };
  const compose = (next: Address) => {
    if (!profile) return;
    setError('');
    setAddress(next);
    setPane('compose');
  };
  const listen = () => {
    if (speechMenu) { setSpeechMenu(false); return; }
    run(async () => {
      await enableVoiceCommands();
      if (!preferences.voiceCommands) update({ voiceCommands: true });
      setPane(null);
      setSpeechMenu(true);
    });
  };
  const composeFromSpeech = (words: string) => {
    const sorted = [...contacts.contacts].filter(contact => contact.phoneNumbers[0])
      .sort((first, second) => second.displayName.length - first.displayName.length);
    const lower = words.toLowerCase();
    for (const contact of sorted) {
      const aliases = [contact.displayName, contact.givenName].filter(Boolean);
      const alias = aliases.find(value => value && (lower === value.toLowerCase() || lower.startsWith(value.toLowerCase() + ' ')));
      if (!alias) continue;
      const matches = sorted.filter(candidate => candidate.id !== contact.id
        && [candidate.displayName, candidate.givenName].some(value => value?.toLowerCase() === alias.toLowerCase()));
      compose({ phone: matches.length ? '' : contact.phoneNumbers[0]?.value || '',
        label: matches.length ? undefined : contact.displayName, body: words.slice(alias.length).trim() });
      return;
    }
    const spokenNumber = words.match(/^(\+?[\d ()-]{10,20})\s+(.+)$/);
    compose({ phone: spokenNumber?.[1]?.trim() ?? '', body: spokenNumber?.[2] ?? words });
  };
  const pickPhoto = (slot: string) => {
    if (!profile) return;
    run(async () => {
      const updated = await importPhoto(profile.userId, slot);
      if (updated) setPhotos(updated);
    });
  };
  // Helux listens hands-free on every screen (not during a call, which owns the mic), so "home" / "Helix"
  // works anywhere. Speak a command (from the plus menu) still works when hands-free listening is off.
  const voice = useVoiceCommands(incoming ? (preferences.voiceCommands ? 'incoming' : null)
    : callOpen ? null : preferences.voiceCommands ? 'always' : speechMenu ? 'menu' : null,
    command => {
      if (typeof command === 'object') {
        setSpeechMenu(false);
        if ('text' in command) composeFromSpeech(command.text);
        return;
      }
      if (command === 'yes' || command === 'no') {
        if (!askingTour.current) return;
        askingTour.current = false;
        void voiceOutput.speak(command === 'yes' ? TOUR : 'No problem. Whenever you need me, just say Helux.').catch(report);
        return;
      }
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
  if (loading) return <Backdrop />;
  if (online && !profile) return <Signup busy={busy} error={error}
    onRegister={input => run(async () => setProfile(await registerHeluxPhone(input)))} />;

  const media = { call: active, name, busy, translateDisabled, onEnd: end, onTranslate, onMute, onSpeaker };
  let screen;
  if (incoming) {
    screen = <IncomingScreen call={active} name={name} busy={busy} level={voice} encrypted={!translated}
      onAnswer={() => run(() => controller.acceptCall())} onDecline={() => run(() => controller.declineCall())} onRemind={onRemind}
      onMessage={() => compose({ phone: active.remotePhone, label: name })} />;
  } else if (translated) {
    screen = <TranslatorScreen {...media} languages={pair} level={liveMedia.level} captions={liveMedia.captions.length ? liveMedia.captions : undefined} onSwap={() => setSwapped(previous => !previous)}
      pending={active.status === 'connecting' || active.status === 'reconnecting'} />;
  } else if (classicActive) {
    const video = videoRequested || callType(classic, false) === 'video';
    screen = video ? <VideoCallScreen {...media} onFlip={() => run(() => CallService.flipCamera())}
      onCamera={() => run(() => CallService.toggleCamera())} /> : <VoiceCallScreen {...media} level={liveMedia.level}
      onVideo={() => run(async () => { await CallService.toggleCamera(); setVideoRequested(true); })}
      onText={() => compose({ phone: active.remotePhone, label: name, callId: callId ?? undefined })}
      onAdd={() => Alert.alert('Add call', 'End this call before starting another.', [
        { text: 'Keep this call', style: 'cancel' },
        { text: 'End and open keypad', onPress: () => { navigate('keypad'); end(); } },
      ])} />;
  } else if (tab === 'home') {
    screen = <HomeScreen key={homeVisit} intro={intro} mic={speechMenu} speaking={voiceOutput.speaking}
      level={voiceOutput.speaking ? voiceOutput.level : voice} onListen={listen} onAgents={() => navigate('agents')} onMenu={openMenu} />;
  } else if (tab === 'agents') {
    screen = <AgentsScreen onMenu={openMenu} onRecent={() => navigate('recents')} onInbox={() => setPane('inbox')}
      onCompose={() => compose({ phone: '' })} onEmail={() => run(() => Linking.openURL('mailto:'))}
      onReport={() => run(async () => {
        await playAgentsReport();
        navigate('home');
        await voiceOutput.speak(history.length ? `You have ${history.length} recent calls. Open Agents to review your messages.`
          : 'There are no recent calls. Open Agents to review your messages.');
      })} />;
  } else if (tab === 'keypad') {
    screen = <KeypadScreen openMenu={openMenu} listening={voice > .05} keypad={keypad} tap={tap} disabled={!canCall || !keypad.number}
      onCall={() => dial(keypad.number, 'voice')} onOptions={() => setPane('dial')} onAddContact={addContact} />;
  } else if (tab === 'settings') {
    screen = <SettingsScreen openMenu={openMenu} listening={voice > .05} profile={profile} preferences={preferences} profilePhoto={photos.profile} disabled={busy} onImportPhoto={() => pickPhoto('profile')}
      update={changes => { try { update(changes); tap(); } catch (problem) { report(problem); } }}
      onProfile={() => { setNickname(preferences.preferredName); setPane('profile'); }}
      onMemory={() => setPane('memory')} onTutorial={() => setPane('tutorial')} onVoice={() => Alert.alert('Helux voice', 'Cedar')}
      onLanguage={() => setPane('languages')}
      onEncryption={() => Alert.alert('Encrypted by default', 'Helux voice and video use encrypted media transport.')}
      onSignOut={() => Alert.alert('Sign out of Helux?', 'Sign out on this device?', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => run(async () => {
          await signOutOfHelixCore();
          await signOutHelux();
          setProfile(null);
          navigate('home');
        }) },
      ])} />;
  } else {
    screen = <RecentsScreen openMenu={openMenu} listening={voice > .05} calls={history} details={details} disabled={!canCall}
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
      <Action onPress={() => navigate('home')}>Home</Action>
      <Action onPress={() => navigate('agents')}>Calls · Texts · Email</Action>
      <Action onPress={() => navigate('recents')}>Recents</Action>
      <Action onPress={() => navigate('keypad')}>Keypad</Action>
      <Action onPress={() => navigate('settings')}>Settings</Action>
      <Action onPress={() => setPane('contacts')}>Contacts</Action>
      <Action disabled={!canCall || !keypad.number} onPress={() => setPane('dial')}>Video or translator call</Action>
      <Action onPress={listen}>Speak a command</Action>
      <Action onPress={() => setPane('sounds')}>Sounds</Action>
    </Sheet>}
    {pane === 'sounds' && <Sheet title="Sounds" onClose={close}>
      <Action onPress={() => { try { update({ openingSound: !preferences.openingSound }); tap(); } catch (problem) { report(problem); } }}>
        {preferences.openingSound ? 'Mute Helux home sound' : 'Turn on Helux home sound'}
      </Action>
      <Action onPress={() => { try { update({ haptics: !preferences.haptics }); } catch (problem) { report(problem); } }}>
        {preferences.haptics ? 'Turn off the shake' : 'Turn on the shake'}
      </Action>
    </Sheet>}
    {pane === 'contacts' && <Sheet title="Contacts" onClose={close}>
      <ContactsScreen contacts={contacts.contacts} photos={photos} permission={contacts.permission} busy={contacts.loading}
        onAllow={() => run(contacts.requestAndImport)} onContact={contact => {
          setSelectedContact(contact);
          setPane('contact');
        }} />
    </Sheet>}
    {pane === 'contact' && selectedContact && <Sheet title={selectedContact.displayName}
      onClose={() => setPane('contacts')}>
      <ScrollView>
        {selectedContact.phoneNumbers.map((phone, index) => <View key={phone.value + index} style={{ marginBottom: 12 }}>
          <Copy style={{ marginBottom: 8 }}>{phone.label} · {phone.value}</Copy>
          <Action disabled={!canCall} onPress={() => dial(phone.value, 'voice', selectedContact.displayName)}>Voice call</Action>
          <Action disabled={!canCall} onPress={() => dial(phone.value, 'video', selectedContact.displayName)}>Video call</Action>
          <Action disabled={!canCall} onPress={() => dial(phone.value, 'translator', selectedContact.displayName)}>Translator call</Action>
          <Action onPress={() => compose({ phone: phone.value, label: selectedContact.displayName })}>Text</Action>
        </View>)}
        <Action disabled={busy || !profile} onPress={() => pickPhoto(selectedContact.id)}>
          {photos[selectedContact.id] ? 'Change contact photo' : 'Import contact photo'}
        </Action>
      </ScrollView>
    </Sheet>}
    {pane === 'compose' && profile && <Compose address={address} profile={profile} normalize={dialingNumber} onClose={close} />}
    {pane === 'inbox' && profile && <Sheet title="Texts" onClose={close}>
      <Action onPress={() => compose({ phone: '' })}>New text</Action>
      <InboxScreen deviceId={profile.deviceId} />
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
    {pane === 'tutorial' && <Sheet title="Voice commands" onClose={close}>
      <Copy style={{ marginBottom: 16 }}>Say “answer” or “decline” while an incoming call is onscreen. From the Helux menu,
        choose Speak a command and say “home” or “Helux,” “recents,” “keypad,” “settings,” or “text Mom I’m on my way.”</Copy>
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
