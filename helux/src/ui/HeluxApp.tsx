import { randomUUID } from 'expo-crypto';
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
  Alert, AppState, Linking, Platform, ScrollView, TextInput, View, PanResponder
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
import { enableVoiceCommands, useVoiceCommands, voicePermission, type Heard } from './folder2/VoiceCommands';
import { VoiceButton } from './voice/VoiceButton';
import { File, Paths } from 'expo-file-system';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { debugLog } from './voice/debugLog';
import { useSelfUpdate, versionLine } from './workspace/selfUpdate';
import { confirmOwner, LockScreen, ownerIsHere, useOwnerLock } from './workspace/ownerLock';
import { callIsLive, greet, micFree, stayDown, speechGate, useTalkOver, useWakeName } from './voice/WakeName';
import { isSleep, isStop } from './voice/interrupt';
import { requireOptionalNativeModule } from 'expo';
import { AddContactGlass, ContactCard, ContactsReel, EmailGlass, findContact, PhoneGlass, spokenEmail, type Flow } from './voice/Touchless';
import { sendSpokenText } from './voice/sendText';
import { CATEGORIES, addOwn, loadBook, place, rename, spokenCategory, type Book, type Category } from './voice/contactBook';
import { isEcho, orderReply } from './voice/orderReply';
import { type ContactRow } from './voice/Touchless';
import { GlassChat, type GlassChatHandle } from './voice/GlassChat';
import { HeluxPlus } from './voice/HeluxPlus';
import { SearchGlass } from './voice/SearchGlass';
import { HelpGlass, type Helping } from './voice/HelpGlass';
import { CommandsGlass } from './voice/CommandsGlass';
import { AiCallStrip, CallNotesGlass, mailNotes, SavedCallsGlass } from './voice/AiCallGlass';
import { pollLive, saveCall, startListening, stopListening, writeCallNotes, type CallNotes, type Live } from './voice/aiCall';
import { COMMANDS } from './voice/commands';
import { AI_NOTICE } from './voice/aiNotice';
import * as LocalAuthentication from 'expo-local-authentication';
import { addAlarm, loadAlarms, removeAlarm, toggleAlarm, ZONES, type Alarm } from './voice/alarms';
import { Messages } from './voice/Messages';
import { threadKey } from './voice/threadStore';
import { playAgentsReport, playOpening } from './orb/playOpening';
import { AgentsScreen, ContactsScreen, HomeScreen } from './workspace/Screens';
import { Compose, type Address } from './workspace/Compose';
import { InboxScreen } from './workspace/InboxScreen';
import { importPhoto, loadPhotos } from './workspace/photos';
import { useCallMedia } from './workspace/callMedia';
import { useHeluxVoiceOutput } from './workspace/voiceOutput';
import { approveDaisy, askHelixWorld, askHeluxCrm, orderDaisy, type CrmCustomer, fetchPrephubCustomers, signOutOfHelixCore, suggestReplies, talkToHelux, closeLifestyle, keepLifestyle, lifestyleOpen, lifestyleUnlocked, warmUpHelux, fetchHeluxVoice, watchCall, callSummary, currentLists, listSeen, saveList, stopList, type Order, type VoiceInput } from './workspace/helixCore';
import * as Location from 'expo-location';
import { PlacesGlass, type Places } from './voice/PlacesGlass';
import { CALL_DOCK, CallGlass, CallTab } from './voice/CallGlass';
import { CodePad } from './voice/CodePad';
import { closesLifestyle, doneReply } from './voice/lifeAsk';
import { ListGlass, ListTab } from './voice/ListGlass';
import { asksFitness, type FitnessView } from './fitness/asks';
import { TrainingScreen } from './fitness/TrainingScreen';
import { inList, savedLine, type ListView, type Plan, type SentList } from './voice/callList';
import { afterCall, asksToEnd, asksToHide, asksToRead, conversation, offer, asksToSee, follow, isOver, report as callReport, spoke, withoutTranscript, type Watched } from './voice/callWatch';

const DEMO_CONTACTS = ['Mom', 'Dad', 'Alex Rivera', 'Jordan Lee', 'Sam Carter', 'Taylor Brooks', 'Chris Morgan', 'Jamie Cole', 'Riley Hart', 'Morgan Diaz']
  .map((name, i) => ({ name, phone: `(305) 555-01${String(10 + i * 7).padStart(2, '0')}` }));

type Tab = 'home' | 'agents' | 'recents' | 'keypad' | 'settings';
type Pane = 'menu' | 'sounds' | 'clock' | 'contacts' | 'contact' | 'dial' | 'languages' | 'compose' | 'inbox' | 'profile' | 'tutorial' | 'memory';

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
  const paneRef = useRef<Pane | null>(null);
  paneRef.current = pane;
  // Commands list: drifts up on its own; "slower", "faster", "stop" by voice.
  const [cmdSpeed, setCmdSpeed] = useState<0 | 1 | 2 | 3>(1);
  useEffect(() => { if (pane === 'tutorial') setCmdSpeed(1); }, [pane]);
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
    const said = problem instanceof Error ? problem.message : 'Something went wrong. Please try again.';
    // The iPhone's own audio codes mean something else has the sound (a call, Siri, another app). Nothing for him to fix.
    if (/OSStatus|561017449|561015905|audio session|session activation/i.test(said)) {
      debugLog('audio.busy', { message: said.slice(0, 120) });
      const line = 'Another call or app is using your phone’s sound.';
      setError(line); setTimeout(() => setError(e => e === line ? '' : e), 5000);
      return;
    }
    // One plain sign when he can't get through, whatever the reason. The details go to the log. It clears itself.
    if (/check connection|network request failed|fetch failed|timed? ?out|aborted|something went wrong/i.test(said)) {
      debugLog('connection', { message: said.slice(0, 160) });
      setError('Check connection'); setTimeout(() => setError(e => e === 'Check connection' ? '' : e), 6000);
      return;
    }
    setError(said);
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
  // ── AI-assisted business calls ── when on, Helux joins listen-only, coaches, and writes notes after.
  const [aiLive, setAiLive] = useState<Live | null>(null);
  const [aiStarting, setAiStarting] = useState(false);
  const [aiOn, setAiOn] = useState(false);
  const [callNotes, setCallNotes] = useState<CallNotes | 'writing' | null>(null);
  const [savedList, setSavedList] = useState(false);
  const aiPeer = useRef('');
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
  // Voice: the phone's own permission prompt appears once, from the "Activate voice" button that shows after
  // Helux lands and makes his sound. Once allowed, the button never shows again and Helux always listens.
  const [voiceGate, setVoiceGate] = useState<'granted' | 'ask' | 'settings' | 'none' | null>(null);
  useEffect(() => {
    if (loading || (online && !profile)) return;
    if (profile) warmUpHelux();
    if (!preferences.voiceCommands || !preferences.voiceAsked) update({ voiceCommands: true, voiceAsked: true });
    const t = setTimeout(() => { void voicePermission().then(setVoiceGate); }, 2600);
    const sub = AppState.addEventListener('change', st => { if (st === 'active') void voicePermission().then(setVoiceGate); });
    return () => { clearTimeout(t); sub.remove(); };
  }, [loading, online, profile]);
  // Hold the H to talk: Helux RECORDS while you hold (like a voice memo) and his brain hears the recording.
  // No phone speech engine in the way — that was what kept missing your words.
  // Voice-sized audio (about a tenth of music quality) so it uploads fast.
  const talkRec = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, sampleRate: 22050, numberOfChannels: 1, bitRate: 32000, isMeteringEnabled: true });
  const talkWhere = useRef<Promise<Awaited<ReturnType<typeof where>>>>(undefined);
  const talkStarted = useRef(0);
  // Each hold is a new turn: Helux goes quiet while you talk, and an older answer never plays over a newer question.
  const talkTurn = useRef(0);
  const [thinking, setThinking] = useState(false);
  // Hands-free: once you've talked to him, he keeps listening after each answer. A quiet spell, "that's all" or a tap ends it.
  const [handsFree, setHandsFree] = useState(false);
  const handsFreeRef = useRef(false);
  const busyTalking = useRef(false); // working out an answer or saying one
  const onScreen = useRef(true);
  const saying = useRef(''); // the words coming out of his mouth, so he never mistakes himself for you
  const [talkedOver, setTalkedOver] = useState(false);
  const talkFree = useRef(false); // false during calls, texting, memos… when the microphone belongs to something else
  const quietSince = useRef(0); // after 30 seconds of quiet he goes back to sleep and waits for his name
  const goHandsFree = (on: boolean) => { handsFreeRef.current = on; setHandsFree(on); };
  // One thing touches the microphone at a time, in order.
  const micJob = useRef<Promise<unknown>>(Promise.resolve());
  const useMic = <T,>(job: () => Promise<T>): Promise<T> => {
    const next = micJob.current.catch(() => undefined).then(job);
    micJob.current = next.catch(() => undefined);
    return next;
  };
  const openMic = (wanted: () => boolean) => useMic(async () => {
    for (let attempt = 0; ; attempt++) {
      if (!wanted()) return false;
      try {
        await micFree();
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await talkRec.prepareToRecordAsync();
        if (!wanted()) return false;
        talkRec.record();
        return true;
      } catch (problem) { if (attempt >= 2) throw problem; await wait(250); } // the wake-up listener may still be letting go of the mic
    }
  });
  const closeMic = () => useMic(async () => {
    if (talkRec.isRecording) await talkRec.stop();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    return talkRec.uri;
  });
  // Lifestyle 6 is open only while he's in it. Another subject, a goodbye or leaving Helux closes it at once; a quiet minute and Helix asks.
  // Every way back in needs the code again.
  const lifeAt = useRef(0), lifeAsk = useRef(false), lifeKept = useRef(false), lifeBefore = useRef(false);
  const codeLine = () => lifeBefore.current ? 'We’re going back into Lifestyle 6, sir. Please provide your code.' : 'Please enter your 4-digit code.';
  // His training screen. While it's up he is still in Lifestyle 6, so a side question doesn't close it; closing it, or leaving Helux, does.
  const [training, setTrainingView] = useState<{ view: FitnessView; turn: number } | null>(null), trainingRef = useRef<typeof training>(null), trainingLine = useRef<((line: string) => void) | undefined>(undefined);
  const setTraining = (next: typeof training) => { trainingRef.current = next; setTrainingView(next); if (!next) { trainingLine.current?.(''); trainingLine.current = undefined; } };
  const shutLife = (why: string) => { if (trainingRef.current) { if (why === 'another subject' || why === 'quiet' || why === 'left open' || why === 'bye' || why === 'no answer') return; setTraining(null); } lifeAsk.current = false; if (lifestyleUnlocked()) debugLog('life.closed', { why }); closeLifestyle(); };
  const lifeStale = () => lifestyleUnlocked() && Date.now() - lifeAt.current > 60000;
  const endConversation = (why: string) => {
    if (lifeAsk.current) shutLife('no answer'); // he asked and heard nothing back: closed is the safe side
    else if (why === 'bye' || why === 'left the app') shutLife(why);
    if (!handsFreeRef.current) return;
    debugLog('convo.end', { why });
    talkTurn.current++;
    goHandsFree(false); setThinking(false);
    void closeMic().catch(() => undefined);
  };
  const endRef = useRef(endConversation);
  endRef.current = endConversation;
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => { if (state === 'background') { endRef.current('left the app'); shutLife('left the app'); } });
    return () => sub.remove();
  }, []);
  /** Asks him one thing, lets him answer, then listens for what you say next. */
  const calledNow = useRef(false); // he was just called by name, so the next words are for him
  const askAloud = async (input: { audio: string; open?: boolean } | { text: string }) => {
    const turn = talkTurn.current;
    let next: 'more' | 'miss' | 'bye' | 'stop' = 'stop';
    saying.current = ''; setThinking(true);
    try { next = await talkWorld(input); }
    catch (e) { debugLog('talk.error', { at: 'answer', message: String(e) }); }
    finally { if (turn === talkTurn.current) setThinking(false); }
    if (turn !== talkTurn.current) return;
    if (next !== 'miss') quietSince.current = Date.now(); // background noise doesn't restart the clock
    if (next === 'bye' || next === 'stop') endConversation(next);
    else void listenOn();
  };
  const askDone = async () => {
    const turn = ++talkTurn.current;
    lifeAsk.current = true; goHandsFree(true); debugLog('life.ask');
    await say('Are we done with Lifestyle 6, sir?');
    if (turn !== talkTurn.current) { lifeAsk.current = false; return; } // he spoke over it or pressed the H; it comes up again later
    quietSince.current = Date.now(); calledNow.current = true;
    void listenOn();
  };
  /** Listens without a button: starts when you talk, sends when you stop. */
  const listenOn = async () => {
    if (!talkFree.current) { endConversation('busy'); return; }
    const turn = ++talkTurn.current;
    const mine = () => turn === talkTurn.current && talkFree.current;
    goHandsFree(true);
    warmUpHelux();
    talkWhere.current = whereIfAllowed();
    try {
      await wait(120); // let his last word leave the speaker
      if (!await openMic(mine)) { if (turn === talkTurn.current) endConversation('busy'); return; }
      let gate = speechGate();
      let spokeAt = 0, loudest = -160, top = -160, checkAt = Date.now() + 2500, reopened = 0;
      for (;;) {
        await wait(80);
        if (turn !== talkTurn.current) return; // you pressed the H, or something newer took over
        const now = Date.now();
        const status = talkRec.getStatus();
        if (!talkFree.current || !status.isRecording) { endConversation('busy'); return; }
        const level = status.metering ?? -160;
        loudest = Math.max(loudest, level); top = Math.max(top, level);
        // A live microphone always picks up a little room noise. Dead silence means it opened deaf: open it again.
        if (!spokeAt && now > checkAt) {
          if (top < -90 && reopened < 4) {
            reopened++; debugLog('mic.deaf', { top: Math.round(top), reopened });
            await closeMic().catch(() => undefined);
            await wait(250);
            if (!await openMic(mine)) { if (turn === talkTurn.current) endConversation('busy'); return; }
            gate = speechGate();
          }
          checkAt = Date.now() + 2500; top = -160;
          continue;
        }
        const heardYou = gate(level, now);
        if (heardYou === 'waiting') { if (now - quietSince.current > 30000) { debugLog('mic.quiet', { loudest: Math.round(loudest) }); endConversation('quiet'); return; } continue; }
        spokeAt ||= now;
        if (heardYou === 'finished' || now - spokeAt > 90000) break; // long enough to give him a whole list
      }
      const uri = await closeMic();
      if (turn !== talkTurn.current || !uri) return;
      const audio = await new File(uri).base64();
      debugLog('talk.sent', { handsFree: true, ms: Date.now() - spokeAt, kb: Math.round(audio.length / 1365) });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const open = !calledNow.current; calledNow.current = false; // he may be hearing you talk to someone else
      await askAloud({ audio, open });
    } catch (e) {
      debugLog('talk.error', { at: 'hands-free', message: String(e) });
      if (turn === talkTurn.current) endConversation('mic');
    }
  };
  const pressedAt = useRef(0);
  const wasHandsFree = useRef(false);
  const holdH = (down: boolean) => {
    if (down) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      wasHandsFree.current = handsFreeRef.current || voiceOutput.speaking || thinking;
      voiceOutput.stop();
      const turn = ++talkTurn.current; setThinking(false); warmUpHelux();
      pressedAt.current = Date.now(); talkStarted.current = 0; quietSince.current = Date.now();
      talkWhere.current = whereIfAllowed(); // looked up while you talk, so it's ready when you let go
      holdRef.current = true; setHoldTalk(true);
      void (async () => {
        try {
          const perm = await requestRecordingPermissionsAsync();
          if (!perm.granted) {
            debugLog('talk.permission', { granted: false, canAskAgain: perm.canAskAgain });
            holdRef.current = false; setHoldTalk(false);
            Alert.alert('Turn on the microphone', 'Settings → Apps → Helux → Permissions → Microphone → Allow.',
              [{ text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } }]);
            return;
          }
          if (await openMic(() => holdRef.current && turn === talkTurn.current)) talkStarted.current = Date.now();
        } catch (e) { debugLog('talk.error', { at: 'start', message: String(e) }); holdRef.current = false; setHoldTalk(false); }
      })();
      return;
    }
    if (!holdRef.current) return;
    holdRef.current = false;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setHoldTalk(false);
    const turn = talkTurn.current;
    void (async () => {
      try {
        const tapped = Date.now() - pressedAt.current < 400;
        const uri = await closeMic();
        if (turn !== talkTurn.current) return;
        // A quick tap: starts a hands-free conversation, or ends the one you're in.
        if (tapped || !talkStarted.current) {
          if (wasHandsFree.current) { goHandsFree(false); debugLog('convo.end', { why: 'tap' }); } else await listenOn();
          return;
        }
        const held = Date.now() - talkStarted.current;
        if (!uri) return;
        const audio = await new File(uri).base64();
        debugLog('talk.sent', { ms: held, kb: Math.round(audio.length / 1365) });
        goHandsFree(true);
        await askAloud({ audio });
      } catch (e) { debugLog('talk.error', { at: 'stop', message: String(e) }); goHandsFree(false); void say("I couldn't hear that. Try again."); }
    })();
  };
  /** He heard his name. With a question after it he answers; with just the name he says "Yes, sir?" and listens. */
  const hellos = useRef<(Uint8Array | undefined)[]>([]);
  const lastHello = useRef(0);
  // Kept on the phone, so he answers the moment he hears his name. A different one each time.
  const HELLOS = ['Yes, sir?', "I'm here.", 'Go ahead, sir.', "What's up?", "I'm listening."];
  const hello = async (n: number) => {
    const have = hellos.current[n];
    if (have) return have;
    const kept = new File(Paths.document, `helix-hello-3-${n}.mp3`);
    if (kept.exists && kept.size > 500) return hellos.current[n] = await kept.bytes();
    const audio = new Uint8Array(await (await fetchHeluxVoice(HELLOS[n]!)).arrayBuffer());
    if (audio.length > 500) { hellos.current[n] = audio; try { if (!kept.exists) kept.create(); kept.write(audio); } catch { /* next time */ } }
    return audio;
  };
  useEffect(() => { if (profile) void (async () => { for (let n = 0; n < HELLOS.length; n++) await hello(n).catch(() => undefined); })(); }, [profile]);
  const wakeUp = (rest: string) => {
    if (!talkFree.current || holdRef.current || handsFreeRef.current) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const turn = ++talkTurn.current;
    quietSince.current = Date.now();
    goHandsFree(true); warmUpHelux(); calledNow.current = true;
    talkWhere.current = whereIfAllowed();
    void (async () => {
      if (/\w+\s+\w+/.test(rest)) { calledNow.current = false; await askAloud({ text: rest }); return; }
      try {
        const ready = HELLOS.map((_, n) => n).filter(n => hellos.current[n] && n !== lastHello.current);
        const n = ready.length ? ready[Math.floor(Math.random() * ready.length)]! : 0;
        lastHello.current = n;
        const yes = await hello(n);
        if (turn !== talkTurn.current) return;
        greet(true);
        try { const mouth = voiceOutput.talk(); saying.current = HELLOS[n]!; mouth.add(yes); await mouth.end(); } finally { greet(false); }
        quietSince.current = Date.now();
      } catch { /* the buzz already told you he's listening */ }
      if (turn === talkTurn.current) await listenOn();
    })();
  };
  // The code pad for Lifestyle 6: opens when he needs the code, and hands back whether it was right.
  const codeDone = useRef<((ok: boolean) => void) | undefined>(undefined);
  const [codePad, setCodePad] = useState(false);
  const endCode = (ok: boolean) => { setCodePad(false); if (ok) { lifeAt.current = Date.now(); lifeKept.current = false; lifeBefore.current = true; } const done = codeDone.current; codeDone.current = undefined; done?.(ok); };
  const askCode = () => new Promise<boolean>(done => { codeDone.current?.(false); codeDone.current = done; setPane(null); closeFlow(); setTab('home'); setCodePad(true); });
  /** Opens a training screen, with the code first when it's needed, and hands back the line to say with it. */
  const openTraining = async (view: FitnessView): Promise<string | undefined> => {
    if (!lifestyleOpen()) {
      const line6 = codeLine(), right = askCode(); void say(line6);
      const ok = await right; voiceOutput.stop();
      if (!ok) return undefined;
    }
    lifeAt.current = Date.now(); lifeKept.current = false; lifeBefore.current = true;
    setPane(null); setPlaces(null); setShowCall(false); if (flowRef.current) closeFlow(); setTab('home');
    trainingLine.current?.('');
    const line = new Promise<string>(done => { trainingLine.current = done; });
    setTraining({ view, turn: Date.now() }); debugLog('training.open', { view });
    return Promise.race([line, wait(8000).then(() => '')]);
  };
  const micTries = useRef(0);
  const activateVoice = useCallback(async () => {
    // Always try the phone's own prompt first (Android reports "can't ask" before it has ever asked).
    // Only if the phone still refuses after a real try do we offer Settings.
    try { await enableVoiceCommands(); } catch { /* declined */ }
    if (Platform.OS === 'android') try { const { requestRecordingPermissionsAsync } = await import('expo-audio'); await requestRecordingPermissionsAsync(); } catch { /* fine */ }
    let now = await voicePermission();
    if (now !== 'granted') { try { await enableVoiceCommands(); } catch { /* */ } now = await voicePermission(); }
    debugLog('voice.activate', { result: now });
    if (now !== 'granted' && micTries.current++ >= 1) {
      Alert.alert('Turn on the microphone', 'In Settings, tap Permissions → Microphone → Allow, then come back to Helux.',
        [{ text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } }]);
    }
    setVoiceGate(now);
    // Location for weather and "near me": asked once, right after voice.
    if (now === 'granted') try {
      const Location = await import('expo-location');
      const cur = await Location.getForegroundPermissionsAsync();
      if (cur.status !== 'granted' && cur.canAskAgain) await Location.requestForegroundPermissionsAsync();
    } catch { /* fine */ }
  }, [voiceGate]);
  // Thumb swipes left/right move between the main screens.
  const swipeTo = useRef<(dir: 1 | -1) => void>(() => undefined);
  // Helux's sound plays when the app opens — not when you swipe between screens.
  const quietUntil = useRef(0);
  const loud = () => Date.now() > quietUntil.current;
  const swiper = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dx) > 28 && Math.abs(g.dx) > Math.abs(g.dy) * 2.2,
    onPanResponderRelease: (_e, g) => { if (Math.abs(g.dx) > 70 && Math.abs(g.vx) > 0.15) swipeTo.current(g.dx < 0 ? 1 : -1); },
    onPanResponderTerminationRequest: () => true,
  })).current;

  useEffect(() => {
    if (loading || (online && !profile) || callOpen || tab !== 'home') return;
    const { openingSound, haptics } = soundPrefs.current;
    setIntro(true);
    if ((openingSound || haptics) && loud()) void playOpening(false, haptics) /* opening sound off while we test the mic */;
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
  // ───────── Contacts, organized: Favorites · Business · Personal · Customers ─────────
  const [book, setBook] = useState<Book>(loadBook);
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  /** Personal people are part of Lifestyle 6, so they open with the same code. Business, clients and the CRM don't need it. */
  const isPersonal = (category: Category) => category === 'personal' || category === 'favorites';
  // No category → the four category boxes. A category (e.g. "business contacts") → straight into it.
  const openContacts = (category: Category | null = null, adding = false) => {
    tourRun.current++;
    if ((adding || (category && isPersonal(category))) && !lifestyleOpen()) {
      void say(codeLine());
      void askCode().then(ok => { voiceOutput.stop(); if (ok) openContacts(category, adding); });
      return;
    }
    if (preferences.contactsLocked) {
      void LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock your contacts' }).then(result => {
        if (!result.success) return;
        setFlow({ kind: 'contacts', speed: 2, category, adding });
        void fetchPrephubCustomers().then(list => { if (list.length) setCustomers(list); });
      });
      return;
    }
    setFlow({ kind: 'contacts', speed: 2, category, adding });
    void fetchPrephubCustomers().then(list => { if (list.length) setCustomers(list); });
  };
  const categoryOf = (contactId: string): Category | undefined => book.tags[contactId];
  const contactRows = (category: Category): ContactRow[] => {
    const device = contacts.contacts.filter(c => c.phoneNumbers[0] && categoryOf(c.id) === category)
      .map(c => ({ id: c.id, name: c.displayName, phone: c.phoneNumbers[0]!.value, photo: photos[c.id] }));
    const own = book.own.filter(c => c.category === category).map(c => ({ id: c.id, name: c.name, phone: c.phone, photo: photos[c.id] }));
    // CRM | PREPHUB: fed live from the CRM; the group chosen behind its plus filters the feed.
    const group = flowRef.current?.kind === 'contacts' ? flowRef.current.crmGroup : undefined;
    const crm = category === 'crm' ? customers.filter(c => !group || c.groups?.[group] === true)
      .map(c => ({ id: `prephub-${c.id}`, name: c.name, phone: c.phone, tag: c.ready ? 'PREPHUB · DPA ready' : 'PREPHUB' })) : [];
    return [...device, ...own, ...crm];
  };
  const [convo, setConvo] = useState<{ phone: string; name: string; photo?: string } | null>(null);
  const [convoListening, setConvoListening] = useState(false);
  // Hold the H to talk: it presses in (with a tap you can feel), Helux listens while you hold, and answers on release.
  const [holdTalk, setHoldTalk] = useState(false);
  const holdRef = useRef(false);
  const holdWords = useRef('');
  const convoInto = useRef<((words: string, done: boolean) => void) | null>(null);
  const rowForPhone = (phone: string) => everyone().find(r => threadKey(r.phone) === threadKey(phone));
  const everyone = (): ContactRow[] => (['favorites', 'business', 'personal', 'customers', 'crm'] as Category[]).flatMap(contactRows);

  // ───────────────────────── TOUCHLESS HELUX ─────────────────────────
  // Helux works primarily by voice. "phone", "text", "email", "contacts", "call <name>", "stop",
  // "slow down", "speed it up", "send", "cancel", and "home"/"Helux" work hands-free on every screen.
  const [flow, setFlowState] = useState<Flow | null>(null);
  const flowRef = useRef<Flow | null>(null);
  const setFlow = (next: Flow | null | ((current: Flow | null) => Flow | null)) => {
    const value = typeof next === 'function' ? next(flowRef.current) : next;
    flowRef.current = value;
    setFlowState(value);
  };
  const [helping, setHelpingState] = useState<Helping | null>(null);
  const helpingRef = useRef<Helping | null>(null);
  const setHelping = (h: Helping | null | ((c: Helping | null) => Helping | null)) => {
    const v = typeof h === 'function' ? h(helpingRef.current) : h; helpingRef.current = v; setHelpingState(v);
  };
  const tourRun = useRef(0);
  const askingTour = useRef(false);
  const say = async (line: string) => {
    if (holdRef.current) return; // never talk while you're talking
    setThinking(false);
    saying.current = line;
    await voiceOutput.speak(line).catch(report);
  };
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const dictating = convoListening || (!!helping && helping.stage !== 'drafting') || Boolean(flow && !('demo' in flow && flow.demo) && (
    (flow.kind === 'text' && (flow.step === 'to' || flow.step === 'body'))
    || (flow.kind === 'email' && (flow.step === 'to' || flow.step === 'subject' || flow.step === 'body'))
    || flow.kind === 'phone'));

  const closeFlow = () => setFlow(null);
  const chatRef = useRef<GlassChatHandle>(null);
  // Disappearing mode: chosen from the plus menu; ends when the conversation closes.
  const [vanish, setVanish] = useState(false);
  useEffect(() => { if (flow?.kind !== 'text') setVanish(false); }, [flow?.kind]);
  // When the text (or email/call) glass closes, Helux takes the middle of the screen back — with his sound.
  const wasDocked = useRef(false);
  useEffect(() => {
    const docked = flow?.kind === 'text' || flow?.kind === 'email' || flow?.kind === 'phone' || flow?.kind === 'contacts';
    if (wasDocked.current && !docked && !callOpen && tab === 'home' && loud()) {
      const { openingSound, haptics } = soundPrefs.current;
      if (openingSound || haptics) void playOpening(false, haptics) /* opening sound off while we test the mic */;
    }
    wasDocked.current = docked;
  }, [flow?.kind, callOpen, tab]);
  // Voice-to-text mode: Helux reads their bubbles out loud; you answer by voice and it's sent as a text.
  const [voiceMode, setVoiceMode] = useState(false);
  const voiceModeRef = useRef(false);
  voiceModeRef.current = voiceMode;
  const [recordingMemo, setRecordingMemo] = useState(false);
  const [typing, setTyping] = useState(false);
  const [searching, setSearching] = useState(false);
  // "Helux, help me respond": 3 drafts; "something different" for new ones; "use the second one" to pick.
  const [drafts, setDrafts] = useState<string[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const seenDrafts = useRef<string[]>([]);
  // The help moment: Helux comes to the centre, frosts everything, asks how you want to come across, drafts 3.
  const helpReply = async (fresh: boolean) => {
    if (flowRef.current?.kind !== 'text' || !flowRef.current.to || !chatRef.current) { await say('Open a conversation first, then ask me to help you respond.'); return; }
    if (!fresh && helpingRef.current?.stage === 'drafts') { await draftWith(helpingRef.current.guide ?? ''); return; }
    seenDrafts.current = [];
    const { openingSound, haptics } = soundPrefs.current;
    if (openingSound || haptics) void playOpening(false, haptics) /* opening sound off while we test the mic */;
    const question = "Let me take a look. Tell me when I've read enough.";
    setHelping({ stage: 'reading', question, drafts: [] });
    await say(question);
    if (helpingRef.current?.stage !== 'reading') return;
    chatRef.current?.readBack();
    const run = helpRun.current = helpRun.current + 1;
    setTimeout(() => { if (helpRun.current === run && helpingRef.current?.stage === 'reading') void finishReading(); }, 45000);
  };
  const helpRun = useRef(0);
  const closeHelp = () => { chatRef.current?.stopReading(); helpRun.current++; setHelping(null); };
  // "Enough" — he stops, thinks, and comes back with a couple of replies.
  const finishReading = async () => {
    if (helpingRef.current?.stage !== 'reading' || !chatRef.current) return;
    const read = chatRef.current.stopReading() || chatRef.current.recent();
    setHelping({ stage: 'drafting', question: 'Okay. I read back through it.', read, drafts: [] });
    await say('Okay. Give me a second.');
    await draftWith('');
  };
  const draftWith = async (guide: string) => {
    if (!chatRef.current) return;
    const convo = helpingRef.current?.read || chatRef.current.recent();
    setHelping(h => h ? { ...h, stage: 'drafting', guide: guide || h.guide, live: undefined } : h);
    setDraftsLoading(true);
    const next = (await suggestReplies(convo, seenDrafts.current, guide)).slice(0, 2);
    setDraftsLoading(false);
    if (!helpingRef.current) return;
    if (!next.length) { setHelping(h => h ? { ...h, stage: 'drafts', drafts: [] } : h); await say("I couldn't come up with replies just now. Tell me how you feel and I'll try again."); return; }
    seenDrafts.current = [...seenDrafts.current, ...next];
    setHelping(h => h ? { ...h, stage: 'drafts', drafts: next } : h);
    await say(guide ? 'Got it. Try these.' : "Here are a couple I came up with. If these don't work, tell me how you feel.");
  };
  // While he's helping, what you say goes to him: "enough", "use the first one", "something different", or how you feel.
  const helpHeard = (text: string, final: boolean) => {
    const h = helpingRef.current; if (!h) return;
    const t = text.toLowerCase().trim();
    if (/^(cancel|never ?mind|close|stop helping|home|helux|helix)\b/.test(t) && final) { closeHelp(); return; }
    if (h.stage === 'reading') {
      if (/\b(enough|stop|okay|ok|that's it|thats it|done)\b/.test(t)) { setHelping(c => c ? { ...c, live: 'Enough' } : c); void finishReading(); }
      return;
    }
    if (h.stage === 'ask') { if (final) void draftWith(text); else setHelping(c => c ? { ...c, live: text } : c); return; }
    if (h.stage !== 'drafts') return;
    if (!final) { setHelping(c => c ? { ...c, live: text } : c); return; }
    const which = /\b(first|one|1)\b/.test(t) ? 0 : /\b(second|two|2)\b/.test(t) ? 1 : -1;
    if (which >= 0 && /\b(use|pick|go with|take|send|number|that|the)\b/.test(t)) { pickDraft(which); return; }
    if (/\b(something different|another|more|different ones?)\b/.test(t)) { void draftWith(h.guide ?? ''); return; }
    void draftWith(text); // how they feel
  };
  const pickDraft = (i: number) => {
    const d = helpingRef.current?.drafts[i];
    if (!d) return;
    setFlow(f => f?.kind === 'text' ? { ...f, body: d, step: 'confirm', live: '' } : f);
    setHelping(null);
    void say("Got it. Say send when you're ready.");
  };

  const autoSend = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // On the text and contacts screens Helux waits tiny at the top. When he's called on (text mode, talking,
  // drafting replies) he makes his sound and grows to help.
  // On the Categories landing Helux sits clear above the cards; inside a section (and on texts) he waits tiny, top-left.
  const categoriesLanding = flow?.kind === 'contacts' && !flow.category && !flow.adding && !flow.picked;
  const heluxWaiting = (flow?.kind === 'text' || (flow?.kind === 'contacts' && !categoriesLanding)) && !voiceMode && !voiceOutput.speaking && !draftsLoading && !helping;
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !heluxWaiting && (flow?.kind === 'text' || flow?.kind === 'contacts') && loud()) {
      const { openingSound, haptics } = soundPrefs.current;
      if (openingSound || haptics) void playOpening(false, haptics) /* opening sound off while we test the mic */;
    }
    wasWaiting.current = heluxWaiting;
  }, [heluxWaiting, flow?.kind]);
  const toggleVoiceMode = () => {
    const on = !voiceModeRef.current;
    setVoiceMode(on);
    if (on && flowRef.current?.kind === 'text') void (async () => {
      await say("Text mode's on. Talk to me and I'll put your words in the message. Say send when you like it, or redo it.");
      setFlow(f => f?.kind === 'text' ? { ...f, step: f.to ? 'body' : 'to', live: '' } : f);
    })();
    else if (!on) void say('Text mode off.');
  };
  const contactPhone = (spoken: string) => {
    const contact = findContact(contacts.contacts, spoken);
    if (contact?.phoneNumbers[0]) return { name: contact.displayName, phone: contact.phoneNumbers[0].value };
    const want = spoken.toLowerCase().trim();
    const other = everyone().find(r => r.name.toLowerCase() === want) ?? everyone().find(r => r.name.toLowerCase().startsWith(want) || want.startsWith(r.name.toLowerCase().split(' ')[0]!));
    if (other?.phone) return { name: other.name, phone: other.phone };
    const digits = spoken.replace(/\D/g, '');
    if (digits.length >= 10) return { name: spoken, phone: digits };
    return undefined;
  };
  const startText = async (to?: { name: string; phone: string }, body = '') => {
    tourRun.current++;
    setFlow({ kind: 'text', step: !to ? 'to' : body ? 'confirm' : 'body', to, body, live: '' });
    await say(!to ? "Who's it to?" : body ? 'Send it?' : 'What do you want to say?');
  };
  const startEmail = async () => {
    tourRun.current++;
    setFlow({ kind: 'email', step: 'to', to: '', subject: '', body: '', live: '' });
    await say("Who's the email to?");
  };
  const startPhone = async () => {
    tourRun.current++;
    setFlow({ kind: 'phone', live: '' });
    await say('Who do you want to call?');
  };
  const callByName = async (spoken: string) => {
    const target = contactPhone(spoken);
    if (!target) { await say(`I couldn't find ${spoken}.`); return; }
    closeFlow();
    dial(target.phone, 'voice', target.name);
  };
  const onDictated = async (words: string) => {
    const current = flowRef.current;
    if (!current) return;
    const plain = words.toLowerCase().replace(/[.!?,]/g, '').trim();
    if (/^(go )?(home|helux|helix)$/.test(plain)) { heard('home'); return; }
    if (/^(cancel|close|never ?mind)$/.test(plain)) { heard('cancel'); return; }
    if (current.kind === 'phone') { await callByName(words); return; }
    if (current.kind === 'text') {
      if (current.step === 'to') {
        const to = contactPhone(words);
        if (!to) { setFlow({ ...current, live: '' }); await say("I didn't catch that name. Who's it to?"); return; }
        setFlow({ ...current, to, step: 'body', live: '' });
        await say('What do you want to say?');
      } else if (current.step === 'body') {
        if (voiceModeRef.current) {
          // Text mode: your words land in the message. Say "send" when you like it, or "redo it".
          setFlow({ ...current, body: words, step: 'confirm', live: '', status: 'Say “send” — or “redo it”' });
          return;
        }
        setFlow({ ...current, body: words, step: 'confirm', live: '' });
        await say('Send it?');
      }
      return;
    }
    if (current.kind === 'email') {
      if (current.step === 'to') {
        const contact = findContact(contacts.contacts, words);
        const to = contact?.emailAddresses[0]?.value ?? (spokenEmail(words).includes('@') ? spokenEmail(words) : '');
        if (!to) { setFlow({ ...current, live: '' }); await say("I don't have an email for that name. Who's it to?"); return; }
        setFlow({ ...current, to, step: 'subject', live: '' });
        await say("What's the subject?");
      } else if (current.step === 'subject') {
        setFlow({ ...current, subject: words, step: 'body', live: '' });
        await say('And the message?');
      } else if (current.step === 'body') {
        setFlow({ ...current, body: words, step: 'confirm', live: '' });
        await say('Send it?');
      }
    }
  };
  const sendFlow = async () => {
    const current = flowRef.current;
    if (current?.kind === 'text' && current.to && chatRef.current) {
      const sent = await chatRef.current.send();
      if (sent) { setFlow(f => f?.kind === 'text' ? { ...f, step: 'chat', body: '', live: '', status: undefined } : f); await say('Sent.'); }
      else await say("That didn't go through.");
    } else if (current?.kind === 'email' && current.step === 'confirm') {
      const query = `to=${encodeURIComponent(current.to)}&subject=${encodeURIComponent(current.subject)}&body=${encodeURIComponent(current.body)}`;
      closeFlow();
      // Opens the email in Gmail, ready to go; falls back to the iPhone's Mail app.
      try { await Linking.openURL(`googlegmail://co?${query}`); }
      catch { await Linking.openURL(`mailto:${encodeURIComponent(current.to)}?subject=${encodeURIComponent(current.subject)}&body=${encodeURIComponent(current.body)}`); }
    }
  };

  // The one-time welcome and tour (runs once, right after sign-up, as Helux lands on Home).
  const runTour = async () => {
    const run = ++tourRun.current;
    const live = () => run === tourRun.current;
    await say('My name is Helux, and I work primarily by voice command. Whenever you want to make a call, just say phone. '
      + 'To send a text, just say text. And to send an email, just say email.');
    if (!live()) return;
    setFlow({ kind: 'text', step: 'body', to: { name: 'Mom', phone: '' }, body: '', live: '', demo: true });
    const sample = "Hey Mom, I'm on my way.";
    const typing = (async () => { for (let i = 1; i <= sample.length && live(); i++) {
      setFlow(f => f?.kind === 'text' && f.demo ? { ...f, live: sample.slice(0, i) } : f); await wait(55); } })();
    await say("Here's what a text looks like. Your words land right on the glass, and I send it when you say send.");
    await typing;
    if (!live()) return;
    setFlow(f => f?.kind === 'text' && f.demo ? { ...f, body: sample, live: '', step: 'confirm' } : f);
    await wait(900);
    if (!live()) return;
    setFlow(null);
    await say('Whenever you want your contacts, just say contacts.');
    if (!live()) return;
    setFlow({ kind: 'contacts', speed: 2, demo: true, category: 'favorites' });
    await say('Your contacts keep scrolling as they come in. Say stop to stop them.');
    if (!live()) return;
    setFlow({ kind: 'contacts', speed: 0, demo: true, category: 'favorites' });
    await say('Say slow down to go slower,');
    if (!live()) return;
    setFlow({ kind: 'contacts', speed: 1, demo: true, category: 'favorites' });
    await say('or speed it up to go faster.');
    if (!live()) return;
    setFlow({ kind: 'contacts', speed: 3, demo: true, category: 'favorites' });
    await wait(1200);
    setFlow({ kind: 'contacts', speed: 0, demo: true, category: 'favorites' });
    await say("Once they stop, say call and the person's name, and I'll make the call. You never have to touch a thing.");
    if (!live()) return;
    setFlow(null);
    await say("And wherever you are, say home, or say Helux, and I'll bring you right back here. I'm ready when you are.");
  };
  useEffect(() => {
    if (loading || !profile || callOpen || tab !== 'home' || preferences.toured) return;
    const timer = setTimeout(() => void (async () => {
      try { update({ toured: true }); } catch (problem) { report(problem); }
      await say("Hi, I'm Helux. Is it okay if I show you around?");
      askingTour.current = true;
      // No answer means yes.
      await wait(6000);
      if (!askingTour.current) return;
      askingTour.current = false;
      await say("I'll take that as a yes.");
      await runTour();
    })(), 1900);
    return () => clearTimeout(timer);
  }, [loading, profile, callOpen, tab, preferences.toured]);

  // ───────── Helux × PREPHUB: questions, Daisy's calls, transcripts, and a power dialer ─────────
  const crmContext = useRef<string[]>([]);
  const crmHistory = useRef<{ role: 'doug' | 'helux'; text: string }[]>([]);
  const followUntil = useRef(0);
  const dialQueue = useRef<{ id: string; name: string; phone: string }[]>([]);
  const reading = useRef(0);
  const readAloud = async (text: string) => {
    const run = ++reading.current;
    // Helux's voice reads long text in sentence-sized pieces; "stop" ends it.
    const pieces = text.match(/[^.!?…]+[.!?…]+|\S[^.!?…]*$/g) ?? [text];
    let chunk = '';
    for (const piece of pieces) {
      if (run !== reading.current) return;
      if ((chunk + piece).length > 480) { await say(chunk); chunk = ''; if (run !== reading.current) return; }
      chunk += piece;
    }
    if (chunk && run === reading.current) await say(chunk);
  };
  const dialNext = async () => {
    const next = dialQueue.current.shift();
    if (!next) return;
    await say(`Calling ${next.name}.`);
    dial(next.phone, 'voice', next.name);
  };
  // When a call from the list ends, the next one dials automatically.
  const wasOnCall = useRef(false);
  useEffect(() => {
    if (callOpen) { wasOnCall.current = true; return; }
    if (!wasOnCall.current) return;
    wasOnCall.current = false;
    if (dialQueue.current.length) {
      const timer = setTimeout(() => {
        void (async () => {
          await say(`${dialQueue.current.length} left. Next is ${dialQueue.current[0]!.name}.`);
          await wait(800);
          if (dialQueue.current.length) await dialNext();
        })();
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [callOpen]);
  // Two brains: PREPHUB (leads, Daisy, transcripts, dialing) and the world (anything you'd ask Google or ChatGPT —
  // restaurants, mechanics, hairstylists, directions, hours, weather). The world answers float up as boxes over Helux.
  const CRM = /\b(leads?|dpa|prep ?hub|daisy|transcripts?|customers?|clients?|pipeline|nurture|power ?dial|start calling|call (?:them|all|those))\b/i;
  const [places, setPlacesState] = useState<Places | null>(null);
  const placesRef = useRef<Places | null>(null);
  const setPlaces = (p: Places | null | ((c: Places | null) => Places | null)) => {
    const v = typeof p === 'function' ? p(placesRef.current) : p; placesRef.current = v; setPlacesState(v);
  };
  const worldState = useRef<unknown>(undefined);
  const where = async () => {
    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted' && (await Location.requestForegroundPermissionsAsync()).status !== 'granted') return undefined;
      const pos = await Location.getLastKnownPositionAsync()
        ?? await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), wait(3000).then(() => null)]);
      if (!pos) return undefined;
      const here = await Promise.race([Location.reverseGeocodeAsync(pos.coords).catch(() => []), wait(2000).then(() => [])]);
      const near = here[0] ? [here[0].district, here[0].city, here[0].region, here[0].country].filter(Boolean).join(', ') : undefined;
      debugLog('talk.where', { named: !!near });
      return { lat: pos.coords.latitude, lon: pos.coords.longitude, near };
    } catch { return undefined; }
  };
  const whereIfAllowed = async () => {
    try { return (await Location.getForegroundPermissionsAsync()).status === 'granted' ? await where() : undefined; } catch { return undefined; }
  };
  const pendingOrder = useRef<Order | null>(null);
  const pendingAt = useRef(0);
  const beforeOrder = useRef<Watched | null>(null); // the last call, put back if this one is cancelled
  /** An order waits for one yes, for two minutes at most. After that a stray "yes" can't send it. */
  const takeOrder = () => { const o = pendingOrder.current; pendingOrder.current = null; return o && Date.now() - pendingAt.current < (o.message.length > 420 ? 900000 : 120000) ? o : null; };
  const showOrder = (o: Order) => {
    pendingOrder.current = o; pendingAt.current = Date.now();
    if (o.kind === 'list' && o.list) { o.list = { ...o.list, id: o.list.id ?? randomUUID() }; openList({ stage: 'ready', plan: o.list }); return; }
    if (o.kind !== 'call') return;
    if (watchedRef.current?.status !== 'ready') beforeOrder.current = watchedRef.current;
    setWatched({ id: 'ready', name: o.name, startedAt: Date.now(), status: 'ready', lines: [], message: o.message }); openTranscript();
  };
  const dropOrder = () => { pendingOrder.current = null; if (listRef.current?.stage === 'ready') { setShowList(false); setList(null); void refreshLists(); } if (watchedRef.current?.status === 'ready') { setShowCall(false); setWatched(beforeOrder.current); } };
  /** People saved on this phone that fit "inspector fort lauderdale": name, company, job, city and your own groups all count. */
  const searchContacts = (query: string) => {
    const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !/^(?:the|in|at|my|from|for|of|and|contact|contacts)$/.test(w));
    if (!words.length) return { list: [], personal: false };
    const extra = new Map(contacts.contacts.map(c => [c.id, JSON.stringify(c).toLowerCase()]));
    // Phone contacts that were never placed in a group count as Personal.
    const loose = contacts.contacts.filter(c => c.phoneNumbers[0] && !categoryOf(c.id)).map(c => ({ id: c.id, name: c.displayName, phone: c.phoneNumbers[0]!.value }));
    const all = CATEGORIES.flatMap(({ key, label }) => key === 'crm' ? [] : [...contactRows(key), ...(key === 'personal' ? loose : [])].map(row => {
      const group = book.labels?.[key] || label;
      const about = `${row.name} ${group} ${extra.get(row.id) ?? ''}`.toLowerCase();
      return { name: row.name, group, phone: row.phone, personal: isPersonal(key), score: words.filter(w => about.includes(w)).length };
    })).filter(c => c.score > 0).sort((a, b) => b.score - a.score);
    // While Lifestyle 6 is closed only business people come back, unless a personal contact is the better match.
    const business = all.filter(c => !c.personal), better = all.some(c => c.personal && c.score > (business[0]?.score ?? 0));
    const use = lifestyleOpen() ? all : business;
    return { list: use.slice(0, 12).map(({ name, group, phone }) => ({ name, group, phone })), personal: lifestyleOpen() ? !!all[0]?.personal : better };
  };
  /** Helix remembers what really happened to an order, so he never says a call wasn't placed when it was, or was when it wasn't. */
  const noteOrder = (note: string) => {
    const last = (worldState.current as { history?: { role: string; content: string }[] } | undefined)?.history?.at(-1);
    if (last?.role === 'assistant' && typeof last.content === 'string') last.content += `\n(What happened, ${new Date().toLocaleTimeString()}: ${note})`;
  };
  // Daisy's call, followed from here: he can watch the words, and either way he is told how it ended.
  const [watched, setWatchedState] = useState<Watched | null>(null);
  const watchedRef = useRef<Watched | null>(null);
  const setWatched = (w: Watched | null) => { watchedRef.current = w; setWatchedState(w); };
  const [showCall, setShowCall] = useState(false);
  const [tabStays, setTabStays] = useState(''); // a finished call stays one tap away for two minutes
  const openTranscript = () => { if (flowRef.current) closeFlow(); setPlaces(null); setPane(null); setShowList(false); navigate('home'); setShowCall(true); };
  // Calls and texts that go out together. The server sends them; this only shows how they stand.
  const [list, setListState] = useState<ListView | null>(null);
  const listRef = useRef<ListView | null>(null);
  const setList = (v: ListView | null) => { listRef.current = v; setListState(v); };
  const [showList, setShowList] = useState(false);
  const openList = (v: ListView) => { setList(v); if (flowRef.current) closeFlow(); setPlaces(null); setPane(null); setShowCall(false); navigate('home'); setShowList(true); };
  const hideList = () => { setShowList(false); const v = listRef.current; if (v?.stage === 'saved' && v.list.status !== 'scheduled' && v.list.status !== 'running') { void listSeen(v.list.id).catch(() => undefined).then(() => refreshLists()); setList(null); } };
  /** Results open by themselves, once, when he comes back. A list still waiting stays as one small tab. */
  const refreshLists = async () => {
    if (listRef.current?.stage === 'ready') return;
    const open = await currentLists().catch(() => undefined);
    if (!open || (listRef.current as ListView | null)?.stage === 'ready') return; // couldn't check, or he started a new one meanwhile
    const old = listRef.current?.stage === 'saved' ? listRef.current.list : undefined, next = open.find(l => l.id === old?.id) ?? open[0];
    if (!next) { setShowList(false); setList(null); return; }
    setList({ stage: 'saved', list: next });
    if (next.status === 'done' && resultsShown.current !== next.id && !(watchedRef.current && !watchedRef.current.endedAt) && !flowRef.current && !busyTalking.current && !callIsOpen.current) { resultsShown.current = next.id; openList({ stage: 'saved', list: next }); }
  };
  const resultsShown = useRef('');
  const callIsOpen = useRef(false); callIsOpen.current = callOpen || !!incoming;
  const listMoving = list?.stage === 'saved' && (list.list.status === 'running' || (list.list.status === 'scheduled' && Date.parse(list.list.run_at) < Date.now() + 60000));
  const refreshRef = useRef(refreshLists); refreshRef.current = refreshLists;
  useEffect(() => {
    if (!profile) return;
    void refreshRef.current();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') void refreshRef.current(); });
    const slow = setInterval(() => { if (AppState.currentState === 'active' && listRef.current?.stage === 'saved') void refreshRef.current(); }, 45000);
    return () => { sub.remove(); clearInterval(slow); };
  }, [profile]);
  useEffect(() => { if (!listMoving) return; const t = setInterval(() => { if (AppState.currentState === 'active') void refreshRef.current(); }, 5000); return () => clearInterval(t); }, [listMoving]);
  const trimList = async (id: string, items?: string[]) => {
    try { const l: SentList = await stopList(id, items); if (l.status === 'cancelled') { setShowList(false); setList(null); void refreshLists(); } else setList({ stage: 'saved', list: l }); }
    catch (problem) { report(problem); }
  };
  const tryAgain = (plan: Plan) => { const v = listRef.current; if (v?.stage === 'saved') void listSeen(v.list.id).catch(() => undefined); showOrder({ kind: 'list', name: plan.label, phone: '', email: '', message: '', list: plan }); };
  const [savedCall, setSavedCall] = useState('');
  const readOffer = useRef(0); // when he asked "would you like me to read the message out loud?"
  const wrapUp = useRef<ReturnType<typeof afterCall>>(undefined); // asked for while the call was still going
  const keepCall = () => { const w = watchedRef.current; if (!w?.lines.length) return false; try { saveCall(w); setSavedCall(w.id); return true; } catch (problem) { report(problem); return false; } };
  /** "This was a business conversation": dates, times, key points and a summary, on screen and in his email. */
  const finishCall = async (want: NonNullable<ReturnType<typeof afterCall>>): Promise<string> => {
    const w = watchedRef.current;
    if (!w?.lines.length) return 'There was no conversation on that call to work from, sir.';
    if (!w.endedAt) { wrapUp.current = { ...wrapUp.current, ...want }; return want.notes ? "Understood, sir. I'll write it up as soon as the call ends." : "I'll save it when the call ends, sir."; }
    if (!want.notes) return keepCall() ? 'Saved, sir. It’s under Saved calls.' : "I couldn't save it just now.";
    setShowCall(false); setPlaces(null); setCallNotes('writing');
    try {
      const notes = await writeCallNotes(w);
      setSavedCall(w.id); setCallNotes(notes);
      if (!want.email) return 'Your notes are on the screen, sir.';
      const to = await mailNotes(notes).catch(() => null);
      return `${to ? 'Your notes are on the screen and in your email, sir.' : "The email didn't go through, sir, but your notes are on the screen and saved."}`;
    } catch (problem) { setCallNotes(null); report(problem); return "I couldn't write the notes just now, sir. The conversation is saved."; }
  };
  /** Tells him something he didn't just ask for: waits for a gap, then picks the conversation back up. */
  const announce = async (line: string, thenListen = false) => {
    for (let i = 0; i < 60 && (holdRef.current || busyTalking.current); i++) await wait(500);
    if (!onScreen.current) return;
    const talking = handsFreeRef.current, free = talking || thenListen, turn = ++talkTurn.current;
    if (talking) await closeMic().catch(() => undefined);
    await say(line);
    if (free && turn === talkTurn.current) { quietSince.current = Date.now(); void listenOn(); }
  };
  const followCall = async (id: string, name: string, startedAt = Date.now()) => {
    wrapUp.current = undefined;
    let w: Watched = { id, name, startedAt, status: 'queued', lines: [] }, misses = 0;
    setWatched(w);
    const mine = () => watchedRef.current?.id === id;
    while (!isOver(w.status) && Date.now() - w.startedAt < 35 * 60000) {
      await wait(misses > 5 ? 3000 : 1200);
      if (!mine()) return; // a newer call took the screen
      // One reading that never came back used to freeze this screen on "Live" after the call had ended. Each one now gets six seconds, then a fresh try.
      try { w = follow(w, await Promise.race([watchCall(id), wait(6000).then(() => { throw new Error('no answer'); })])); misses = 0; }
      catch (problem) { if (++misses === 2) debugLog('call.lost', { message: String(problem).slice(0, 120) }); if (misses >= 2) w = { ...w, shaky: true }; }
      if (!mine()) return;
      setWatched(w);
    }
    if (!isOver(w.status)) return;
    debugLog('call.over', { status: w.status, spoke: spoke(w), lines: w.lines.length });
    let summary: string | undefined;
    if (w.status === 'completed' && spoke(w)) for (let i = 0; i < 6 && !summary; i++) { summary = await callSummary(id).catch(() => undefined); if (!summary) await wait(2000); }
    const line = callReport(w, summary);
    noteOrder('The call is over. ' + line);
    if (mine()) { setWatched({ ...w, outcome: line }); setTabStays(id); setTimeout(() => setTabStays(t => t === id ? '' : t), 120000); }
    const later = mine() ? wrapUp.current : undefined; wrapUp.current = undefined;
    if (later && w.lines.length) { await announce(await finishCall(later), true); return; }
    // The words stay on the glass. Out loud he only says how it ended, and asks before reading anything.
    const ask = w.status === 'completed' && spoke(w);
    if (ask) readOffer.current = Date.now();
    await announce(ask ? offer(w) : line, true);
    if (ask) readOffer.current = Date.now();
  };
  /** "Helix, hang up." Already over: put the screen away. Still going: really end it, and say so only once the phone company confirms. */
  const endTheCall = async () => {
    const w = watchedRef.current;
    if (!w) return;
    const now = w.endedAt || w.id === 'placing' ? undefined : await Promise.race([watchCall(w.id).catch(() => undefined), wait(6000).then(() => undefined)]);
    if (w.endedAt || (now && isOver(now.status))) {
      if (now && watchedRef.current?.id === w.id) setWatched(follow(watchedRef.current, now));
      setShowCall(false); debugLog('call.closed', { live: false }); await say('That call is already over, sir. Nothing is running.'); return;
    }
    try { const reply = await orderDaisy('End the current call.', randomUUID()); debugLog('call.closed', { live: true, said: reply.answer.slice(0, 120) }); await say(/confirmed|canceled|have ended/i.test(reply.answer) ? 'The call is ended, sir.' : reply.answer.slice(0, 240)); }
    catch (problem) { debugLog('call.closed', { failed: String(problem).slice(0, 120) }); report(problem); await say("I couldn't confirm that the call ended."); }
  };
  /** Doug said yes to exactly what was read back. */
  const carryOut = async (o: Order) => {
    debugLog('order.go', { kind: o.kind });
    const placing = o.kind === 'call' ? Date.now() : 0;
    // The glass opens the moment he says yes, so he sees it dial, ring and connect.
    if (placing) { setWatched({ id: 'placing', name: o.name, startedAt: placing, status: 'queued', lines: [] }); openTranscript(); debugLog('glass.open'); }
    const placingOver = () => { if (watchedRef.current?.id === 'placing') { setShowCall(false); setWatched(null); } };
    try {
      if (o.kind === 'list' && o.list) {
        const saved = await saveList(o.list.id ?? randomUUID(), o.list); // the same id every time, so a yes and a tap together still make one list
        noteOrder(`Doug said yes; the list is saved (list_id ${saved.id}) and will go out ${o.list.run_at ?? 'now'}.`);
        openList({ stage: 'saved', list: saved });
        await say(savedLine(saved, !o.list.run_at)); return;
      }
      if (o.kind === 'connect') { noteOrder('Doug said yes; his phone is dialing them.'); await say(`Calling ${o.name}.`); dial(o.phone, 'voice', o.name); return; }
      if (o.kind === 'text') { await sendSpokenText(profile!, o.phone.startsWith('+') ? o.phone.replace(/[^+\d]/g, '') : normalizeForText(o.phone), o.message); noteOrder('Doug said yes; the text was sent.'); await say('Sent, sir.'); return; }
      const reply = await orderDaisy(o.kind === 'call' ? `Call ${o.name} at ${o.phone} and tell them: ${o.message}` : `Email ${o.name}${o.email ? ` at ${o.email}` : ''} and say: ${o.message}`, randomUUID());
      daisyDraft.current = reply.draftId ?? null;
      noteOrder(`Doug said yes; Daisy was given the order and answered: ${reply.answer.slice(0, 200)}`);
      if (placing && reply.callId) {
        void followCall(reply.callId, o.name, placing);
        await say(`Daisy is calling ${o.name} now, sir.`);
        return;
      }
      placingOver();
      // She answered without dialing. Say so plainly, instead of passing on a line that sounds like an answer.
      if (o.kind === 'call' && !reply.draftId) { debugLog('order.notplaced', { said: reply.answer.slice(0, 160) }); await say(`Daisy didn't place that call, sir. She said: ${reply.answer.slice(0, 240)}`); return; }
      await say(reply.answer.slice(0, 400));
      if (reply.draftId) await say('When it looks right, say send it.');
    } catch (problem) {
      placingOver(); if (listRef.current?.stage === 'ready') { setShowList(false); setList(null); void refreshLists(); }
      debugLog('order.failed', { kind: o.kind, message: String(problem).slice(0, 160) });
      noteOrder('Doug said yes, but it did NOT go through: ' + String(problem).slice(0, 120));
      report(problem); await say("That didn't go through. The reason is on your screen.");
    }
  };
  const normalizeForText = (phone: string) => { const d = phone.replace(/\D/g, ''); return d.length === 10 ? `+1${d}` : `+${d}`; };
  const SCRAP = /^(?:and|so|but|or|um+|uh+|well|i said|the|a|i)[\s.,…!?]*$/i; // the front of a sentence he was cut off on
  const GOODBYE = /^(?:(?:no|okay|ok|alright|all right|thanks|thank you)[,.!\s]+)*(?:that's all|that is all|that's it|that'll be all|goodbye|good bye|bye|good ?night|stop(?: listening)?|go to sleep|never ?mind|i'm done|we're done|thank you|thanks)(?:[,\s]+(?:helix|helux|sir|for now|now|thanks|thank you|bye))*[.!\s]*$/i;
  /** Talking: he starts speaking with his first sentence while the rest is still coming. */
  const talkWorld = async (input: { audio: string; open?: boolean } | { text: string }): Promise<'more' | 'miss' | 'bye' | 'stop'> => {
    const turn = talkTurn.current;
    const sent = Date.now();
    const live = () => turn === talkTurn.current && !holdRef.current;
    let question = 'text' in input ? input.text : '', order = '', life: 'yes' | 'no' | undefined, view: 'show' | 'hide' | 'confirm' | 'end' | undefined, showIt = false, wrap: ReturnType<typeof afterCall>, read: 'message' | 'all' | 'no' | undefined, ended: 'miss' | 'bye' | undefined, approved: Order | undefined, sendNow: Order | undefined, fit: ReturnType<typeof asksFitness>, dropped = false, spoke = false, failed: Error | undefined;
    let mouth: ReturnType<typeof voiceOutput.talk> | undefined;
    try {
      let here = await Promise.race([talkWhere.current ?? Promise.resolve(undefined), wait(600).then(() => undefined)]);
      if (!here && (await Location.getForegroundPermissionsAsync()).status === 'undetermined') here = await where(); // asked once
      let next: VoiceInput | undefined = input;
      let retried = false;
      for (let step = 0; next && step < 8; step++) {
      const asking: VoiceInput = next; next = undefined;
      let complete = false, prove = false, code = false;
      await talkToHelux(asking, worldState.current, here, ownerIsHere(), line => {
        if (!live()) return false;
        if (line.t === 'code') { code = complete = true; return false; } // Lifestyle 6: the 4-digit code first
        if (line.t === 'verify') { prove = complete = true; return false; } // private: a look at the phone first
        if (line.t === 'heard') {
          question = line.text || question;
          if (!question || isEcho(question) || SCRAP.test(question)) { ended = 'miss'; return false; } // just noise: keep listening, don't nag
          debugLog('talk.heard', { text: question.slice(0, 120), ms: Date.now() - sent, located: !!here });
          if (lifeAsk.current || (lifestyleUnlocked() && closesLifestyle(question))) {
            const answer = lifeAsk.current ? doneReply(question) : 'yes';
            lifeAsk.current = false;
            if (answer !== 'other') { life = answer; return false; }
            // He went on to something else: if the answer isn't about Lifestyle 6, it closes below.
          }
          if (isSleep(question)) { dropOrder(); ended = 'bye'; return false; } // he goes quiet on the spot: no goodbye, nothing sent
          if (!pendingOrder.current && (fit = asksFitness(question, !!trainingRef.current))) return false; // his own training: this phone opens it
          // "Yes" to what he just read back sends it; "no" drops it; anything else is a change, so he works it out again.
          const waitingOrder = takeOrder();
          if (!waitingOrder) dropOrder();
          if (waitingOrder) {
            showIt = waitingOrder.kind === 'call' && asksToSee(question);
            if (showIt && !withoutTranscript(question)) { showOrder(waitingOrder); view = 'confirm'; return false; } // he asked to see it but hasn't said yes to the call
            const answer = orderReply(showIt ? withoutTranscript(question) : question);
            if (answer === 'yes') { approved = waitingOrder; return false; }
            dropOrder();
            noteOrder('NOT sent: Doug did not say yes to this.');
            if (answer === 'no') { dropped = true; return false; }
          }
          if (watchedRef.current && watchedRef.current.status !== 'ready' && !waitingOrder && asksToEnd(question)) { view = 'end'; return false; }
          if (watchedRef.current && (asksToHide(question) || asksToSee(question))) { view = asksToHide(question) ? 'hide' : 'show'; return false; }
          if (watchedRef.current && !waitingOrder && (wrap = afterCall(question))) return false;
          const offeredRead = Date.now() - readOffer.current < 60000; readOffer.current = 0;
          if (watchedRef.current?.endedAt && !waitingOrder) {
            const answer = offeredRead ? orderReply(question) : 'other';
            read = asksToRead(question) ?? (answer === 'yes' ? 'message' : answer === 'no' ? 'no' : undefined);
            if (read) return false;
          }
          if (daisyDraft.current && /^(send it|go ahead|yes|do it|approve it?)\b/i.test(question)) { order = question; return false; }
          if (isStop(question) || GOODBYE.test(question)) { ended = 'bye'; return false; }
          if (placesRef.current) setPlaces(p => p ? { ...p, busy: true, live: question } : p);
        } else if (line.t === 'ignored') { ended = 'miss'; debugLog('talk.ignored'); setPlaces(p => p ? { ...p, busy: false, live: undefined } : p); return false; // you were talking to someone else
        } else if (line.t === 'order') { if (line.order.go) sendNow = line.order; else showOrder(line.order);
        } else if (line.t === 'contacts') {
          const found = (line.queries ?? [line.query]).map(searchContacts), personal = found.some(f => f.personal);
          if (personal && !lifestyleOpen()) { code = complete = true; return false; } // someone personal: the code first
          next = { resume: line.resume, contacts: found[0]!.list, groups: found.map(f => f.list), personal };
        } else if (line.t === 'lists_changed') { void refreshLists();
        } else if (line.t === 'say') {
          if (!line.audio) return true;
          if (!spoke) { spoke = true; setThinking(false); debugLog('talk.voice', { ms: Date.now() - sent }); mouth = voiceOutput.talk(); saying.current = ''; }
          saying.current += ' ' + line.text;
          mouth!.add(Uint8Array.from(atob(line.audio), c => c.charCodeAt(0)));
        } else if (line.t === 'done') {
          complete = true;
          if (line.life) { lifeAt.current = Date.now(); lifeKept.current = false; if (line.life_pass) keepLifestyle(line.life_pass); }
          else shutLife('another subject');
          worldState.current = line.state;
          // He remembers what's on the screen, so "which of these is best?" doesn't need another search.
          const last = (line.state as { history?: { role: string; content: string }[] } | undefined)?.history?.at(-1);
          if (last?.role === 'assistant' && line.cards.length) last.content += '\n(Shown to Doug: ' + line.cards.map((c, i) => `${i + 1}. ${c.title}: ${c.details.join(', ')}`).join('; ') + ')';
          if (line.cards.length) {
            if (flowRef.current) closeFlow();
            navigate('home');
            setPlaces(p => ({ question: p && !/^(?:find|show|search|look)/i.test(question) ? p.question : question, speech: line.speech, cards: line.cards }));
          } else setPlaces(p => p ? { ...p, busy: false, live: undefined, speech: line.speech } : p);
        } else { complete = true; failed = new Error(line.error); }
        return true;
      });
      if (code) {
        setThinking(false); await mouth?.end().catch(() => undefined); mouth = undefined;
        const line6 = codeLine(), right = askCode(); void say(line6);
        if (await right) { voiceOutput.stop(); if (live()) { spoke = false; setThinking(true); next = { text: question }; } }
        else { ended = 'bye'; voiceOutput.stop(); }
        continue;
      }
      if (prove) {
        setThinking(false); await mouth?.end().catch(() => undefined); mouth = undefined;
        if (await confirmOwner('Helix needs to know it’s you')) { if (live()) { spoke = false; setThinking(true); next = { text: question }; } }
        else { ended = 'bye'; if (live()) await say('I can only share that with Doug.'); }
        continue;
      }
      // The line dropped before he said anything: ask once more with the same words, instead of going silent on you.
      if (!complete && !next && !retried && !spoke && question && live() && !(order || life || fit || ended || approved || dropped || view || wrap || read)) {
        retried = true; debugLog('talk.retry'); next = { text: question };
      }
      }
    } catch (problem) { if (!order && !life && !fit && !ended && !approved && !dropped && !view && !wrap && !read) failed = problem instanceof Error ? problem : new Error(String(problem)); }
    if (!live()) return 'stop';
    if (ended) return ended;
    if (life === 'yes') { shutLife('he said so'); await say('Lifestyle 6 is closed, sir.'); return 'more'; }
    if (life === 'no') { lifeAt.current = Date.now(); lifeKept.current = true; await say('Very good, sir.'); return 'more'; } // one more minute; if it stays quiet it closes without asking again
    if (fit === 'close') { const open = !!trainingRef.current; shutLife('closed training'); await say(open ? 'Closed, sir.' : 'Your training isn’t open, sir.'); return 'more'; }
    if (fit) { const line = await openTraining(fit); if (line === undefined) return 'bye'; if (live() && line) await say(line); return 'more'; }
    if (dropped) { await say('Okay, I won’t.'); return 'more'; }
    // While Daisy is on the phone he answers only to his name, so he doesn't mistake the call in the room for you.
    if (approved) { await carryOut(approved); return watchedRef.current && !watchedRef.current.endedAt ? 'bye' : 'more'; }
    if (read) {
      const w = watchedRef.current;
      await say(read === 'no' || !w ? 'Very good, sir.' : read === 'all' ? conversation(w).replace(/\n/g, '. ').slice(0, 1800) : (w.outcome ?? callReport(w)).replace(/^Daisy's call with .*? is done, sir\. /, ''));
      return 'more';
    }
    if (wrap) { if (wrap.notes && watchedRef.current?.endedAt) await say('Let me write that up.'); const line = await finishCall(wrap); if (live()) await say(line); return 'more'; }
    if (view === 'show') { openTranscript(); return 'more'; }
    if (view === 'hide') { setShowCall(false); return 'more'; }
    if (view === 'end') { await endTheCall(); return 'more'; }
    if (view === 'confirm') { await say(`I'll show it as it happens. Say yes and Daisy will call ${pendingOrder.current?.name ?? 'them'}.`); return 'more'; }
    if (order) { await askHelux(order); return 'more'; }
    await mouth?.end();
    // "Send that to Daisy and have her call": he has heard the words and said go. "Stop" while he says so still calls it off.
    if (sendNow) { if (!live()) return 'stop'; await carryOut(sendNow); return watchedRef.current && !watchedRef.current.endedAt ? 'bye' : 'more'; }
    if (failed && live()) {
      debugLog('brain.error', { message: failed.message });
      setPlaces(p => p ? { ...p, busy: false, live: undefined } : p);
      report(failed);
      if (!spoke) await say("I couldn't get that just now.");
      return 'stop';
    }
    return 'more';
  };
  const askWorld = async (question: string, audio?: string) => {
    const turn = talkTurn.current;
    if (placesRef.current) setPlaces(p => p ? { ...p, busy: true, live: question || 'Listening…' } : p);
    try {
      const reply = await askHelixWorld(question, worldState.current, await where(), audio);
      if (turn !== talkTurn.current) { debugLog('talk.replaced'); return; }
      if (audio) {
        question = reply.heard || ''; debugLog('talk.heard', { text: question.slice(0, 120) });
        // Orders for Daisy, PREPHUB questions and "send it" go down the same path as typed or always-on commands.
        if (question && (daisyDraft.current || DAISY.test(question) || (!placesRef.current && CRM.test(question)))) {
          await askHelux(question); return;
        }
      }
      worldState.current = reply.state;
      if (reply.cards.length) {
        if (flowRef.current) closeFlow();
        navigate('home');
        setPlaces(p => ({ question: p && !/^(?:find|show|search|look)/i.test(question) ? p.question : question, speech: reply.speech, cards: reply.cards }));
      } else setPlaces(p => p ? { ...p, busy: false, live: undefined, speech: reply.speech } : p);
      await say(reply.speech);
    } catch (problem) {
      if (turn !== talkTurn.current) return;
      setPlaces(p => p ? { ...p, busy: false, live: undefined } : p);
      debugLog('brain.error', { message: problem instanceof Error ? problem.message : String(problem) });
      if (audio) report(problem); // show the reason on screen, not only out loud
      await say("I couldn't look that up just now.");
    } finally {
      followUntil.current = Date.now() + 25000;
    }
  };
  // "Helux, have Daisy call / email / text Maria" — Daisy works the CRM; Helux passes the order and reports back.
  const daisyConvo = useRef(randomUUID());
  const daisyDraft = useRef<string | null>(null);
  const DAISY = /\b(?:have|tell|ask|get|let)\s+daisy\s+(?:to\s+)?(call|e-?mail|text|message)\s+(.+)/i;
  const askDaisy = async (verb: string, rest: string) => {
    if (/^(text|message)$/i.test(verb)) {
      const want = rest.replace(/\b(and|saying|to say|that)\b.*$/i, '').trim().toLowerCase();
      const who = everyone().find(r => r.name.toLowerCase().includes(want) || want.includes(r.name.toLowerCase().split(' ')[0] ?? ''));
      if (!who) { await say(`Daisy can't text clients yet, and I couldn't find ${rest} in your categories.`); return; }
      setFlow({ kind: 'text', step: 'body', to: { name: who.name, phone: who.phone }, body: '', live: '' });
      await say(`Daisy can't text clients yet, so I'll text ${who.name.split(' ')[0]} from your phone. What should it say?`);
      return;
    }
    try {
      const reply = await orderDaisy(`${/mail/i.test(verb) ? 'Email' : 'Call'} ${rest}`, daisyConvo.current);
      daisyDraft.current = reply.draftId ?? null;
      if (reply.callId) { void followCall(reply.callId, rest.split(/\s+(?:and|to|at)\s+/i)[0]!.slice(0, 40)); openTranscript(); await say('Daisy is calling now, sir.'); return; }
      await say(reply.answer.length > 400 ? reply.answer.slice(0, 400) : reply.answer);
      if (reply.draftId) await say("When it looks right, say “send it”.");
    } catch (problem) {
      report(problem); await say("I couldn't reach Daisy just now.");
    } finally { followUntil.current = Date.now() + 25000; }
  };
  const askHelux = async (question: string) => {
    if (daisyDraft.current && /^(send it|go ahead|yes|do it|approve it?)\b/i.test(question.trim())) {
      const id = daisyDraft.current; daisyDraft.current = null; await say(await approveDaisy(id)); return;
    }
    const daisy = question.match(DAISY);
    if (daisy?.[1] && daisy[2]) { await askDaisy(daisy[1], daisy[2]); return; }
    if (placesRef.current && /^(close|done|that's all|never ?mind|go back)\b/i.test(question.trim())) { setPlaces(null); return; }
    if (placesRef.current || !CRM.test(question)) { await askWorld(question); return; }
    if (/^(stop|stop calling|stop dialing|cancel the calls)$/i.test(question)) { dialQueue.current = []; reading.current++; voiceOutput.stop(); return; }
    crmHistory.current = [...crmHistory.current, { role: 'doug' as const, text: question }].slice(-6);
    try {
      const reply = await askHeluxCrm(question, crmContext.current, crmHistory.current);
      crmContext.current = reply.context;
      crmHistory.current = [...crmHistory.current, { role: 'helux' as const, text: reply.speech }].slice(-6);
      await say(reply.speech);
      if (reply.read) await readAloud(reply.read);
      if (reply.dial.length) { dialQueue.current = [...reply.dial]; await dialNext(); }
    } catch (problem) {
      report(problem); await say("I couldn't reach PREPHUB just now.");
    } finally {
      followUntil.current = Date.now() + 25000;
    }
  };

  const heard = (command: Heard) => {
    if (holdRef.current && typeof command === 'object' && ('partial' in command || 'dictated' in command || 'loose' in command || 'ask' in command)) {
      const w = 'partial' in command ? command.partial : 'dictated' in command ? command.dictated : 'loose' in command ? command.loose : command.ask;
      if (w.trim()) holdWords.current = w.trim();
      return;
    }
    if (typeof command === 'object') {
      setSpeechMenu(false);
      if ('ask' in command) { void askHelux(command.ask); return; }
      if ('pick' in command) { pickDraft(command.pick); return; }
      if ('contacts' in command) { openContacts(spokenCategory(command.contacts)); return; }
      if ('loose' in command) { if (Date.now() < followUntil.current) void askHelux(command.loose); return; }
      if (helpingRef.current && ('partial' in command || 'dictated' in command)) {
        helpHeard('partial' in command ? command.partial : command.dictated, 'dictated' in command);
        return;
      }
      if (convoInto.current && ('partial' in command || 'dictated' in command)) {
        const done = 'dictated' in command;
        convoInto.current('partial' in command ? command.partial : command.dictated, done);
        if (done) { convoInto.current = null; setConvoListening(false); }
        return;
      }
      if ('partial' in command) { setFlow(f => f && 'live' in f ? { ...f, live: command.partial } as Flow : f); return; }
      if ('dictated' in command) { void onDictated(command.dictated); return; }
      if ('call' in command) { void callByName(command.call); return; }
      if ('text' in command) {
        // "text Mom I'm on my way"
        const contact = [...contacts.contacts].sort((a, b) => b.displayName.length - a.displayName.length)
          .find(c => c.phoneNumbers[0] && [c.displayName, c.givenName].some(n => n && command.text.toLowerCase().startsWith(n.toLowerCase() + ' ')));
        if (contact) {
          const alias = [contact.displayName, contact.givenName].find(n => n && command.text.toLowerCase().startsWith(n.toLowerCase() + ' '))!;
          void startText({ name: contact.displayName, phone: contact.phoneNumbers[0]!.value }, command.text.slice(alias.length).trim());
        } else composeFromSpeech(command.text);
      }
      return;
    }
    if (command === 'yes' || command === 'no') {
      if (askingTour.current) {
        askingTour.current = false;
        if (command === 'yes') void runTour(); else void say('No problem. Whenever you need me, just say Helux.');
        return;
      }
      if (command === 'yes') void sendFlow(); else if (flowRef.current) { closeFlow(); void say('Okay, cancelled.'); }
      return;
    }
    switch (command) {
      case 'send': void sendFlow(); return;
      case 'voiceMode': toggleVoiceMode(); return;
      case 'searchMessages': setSearching(true); return;
      case 'commands': setPane('tutorial'); return;
      case 'helpReply': void helpReply(true); return;
      case 'moreDrafts': void helpReply(false); return;
      case 'textMode': if (!voiceModeRef.current) toggleVoiceMode(); return;
      case 'redo': clearTimeout(autoSend.current); setFlow(f => f?.kind === 'text' && f.to ? { ...f, body: '', live: '', step: 'body', status: undefined } : f); return;
      case 'cancel': if (helpingRef.current) { closeHelp(); return; } clearTimeout(autoSend.current); tourRun.current++; if (flowRef.current) { closeFlow(); void say('Okay, cancelled.'); } return;
      case 'phone': void startPhone(); return;
      case 'compose': void startText(); return;
      case 'email': void startEmail(); return;
      case 'contacts': openContacts(); return;
      case 'addContact': openContacts(undefined, true); return;
      case 'stop':
        if (paneRef.current === 'tutorial') { setCmdSpeed(0); return; }
        if (flowRef.current?.kind === 'contacts') { setFlow(f => f?.kind === 'contacts' ? { ...f, speed: 0 } : f); return; }
        reading.current++; dialQueue.current = []; voiceOutput.stop(); return;
      case 'slower': if (paneRef.current === 'tutorial') { setCmdSpeed(c => (c <= 1 ? 1 : c - 1) as 1 | 2); return; } setFlow(f => f?.kind === 'contacts' ? { ...f, speed: f.speed <= 1 ? 1 : (f.speed - 1) as 1 | 2 } : f); return;
      case 'faster': if (paneRef.current === 'tutorial') { setCmdSpeed(c => (c >= 3 ? 3 : c + 1) as 2 | 3); return; } setFlow(f => f?.kind === 'contacts' ? { ...f, speed: f.speed >= 3 ? 3 : (f.speed + 1) as 2 | 3 } : f); return;
      case 'home': setPlaces(null); tourRun.current++; askingTour.current = false; voiceOutput.stop(); closeFlow(); navigate('home'); return;
      case 'answer': if (incoming) run(() => controller.acceptCall()); return;
      case 'decline': if (incoming) run(() => controller.declineCall()); return;
      default: closeFlow(); navigate(command);
    }
  };
  // Helux listens hands-free on every screen. He pauses while he's talking (so he doesn't hear himself)
  // and during calls (the call owns the mic). While a text/email/call is being spoken, he takes dictation.
  const voice = useVoiceCommands(incoming ? (preferences.voiceCommands ? 'incoming' : null)
    : callOpen || voiceOutput.speaking || recordingMemo ? null
    : dictating ? 'dictate' : speechMenu ? 'menu' : null, // always-on listening paused: hold the H to talk
    heard, () => setSpeechMenu(false));
  const lock = useOwnerLock(Boolean(profile), callOpen || incoming, () => { talkTurn.current++; voiceOutput.stop(); endRef.current('locked'); shutLife('locked'); lifeBefore.current = false; endCode(false); setPane(null); closeFlow(); });
  // Say his name any time Helux is open and he isn't busy. "Voice commands" in Settings turns this off.
  busyTalking.current = thinking || voiceOutput.speaking; onScreen.current = !callOpen && !incoming;
  talkFree.current = !lock.locked && !codePad && !callOpen && !incoming && !dictating && !speechMenu && !recordingMemo && !flow && !helping && Boolean(profile);
  // Talk over him: "Helix, stop", "Helix, that's enough", "Helix, as you were" and he goes silent on the spot.
  // The microphone opens while he is thinking, so his voice is the same loudness from his first word to his last.
  useTalkOver((thinking || voiceOutput.speaking || voiceOutput.preparing || talkedOver) && talkFree.current && preferences.voiceCommands && voiceGate === 'granted' && !holdTalk && Platform.OS === 'ios',
    () => saying.current,
    () => { voiceOutput.stop(); talkTurn.current++; reading.current++; dialQueue.current = []; setThinking(false); setTalkedOver(true); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); },
    what => {
      setTalkedOver(false);
      if (what === 'stop') { stayDown(); dropOrder(); if (handsFreeRef.current) goHandsFree(false); return; } // asleep until he hears his name
      quietSince.current = Date.now(); goHandsFree(true); talkWhere.current = whereIfAllowed();
      if (/\w+\s+\w+/.test(what.ask) || (pendingOrder.current && orderReply(what.ask) !== 'other')) void askAloud({ text: what.ask }); else void listenOn();
    }, words => !!pendingOrder.current && orderReply(words) === 'yes');
  const waiting = talkFree.current && preferences.voiceCommands && voiceGate === 'granted'
    && !holdTalk && !handsFree && !thinking && !voiceOutput.speaking && !voiceOutput.preparing && !talkedOver;
  const waitingNow = useRef(false); waitingNow.current = waiting;
  const lifeTick = useRef(() => undefined as void);
  lifeTick.current = () => {
    if (!lifestyleUnlocked() || codePad || lock.locked) return;
    if (trainingRef.current || flowRef.current?.kind === 'contacts') { lifeAt.current = Date.now(); return; } // he's in his contacts right now
    if (!lifeStale() || lifeAsk.current) return;
    if (lifeKept.current) { if (!thinking && !handsFreeRef.current) shutLife('quiet'); return; }
    if (waitingNow.current && !pendingOrder.current && !(watchedRef.current && !watchedRef.current.endedAt)) void askDone();
    else if (Date.now() - lifeAt.current > 120000 && !thinking && !handsFreeRef.current) shutLife('left open'); // on a call or in another screen: closed quietly
  };
  const inContacts = flow?.kind === 'contacts', wasInContacts = useRef(false);
  useEffect(() => { if (wasInContacts.current && !inContacts) shutLife('left contacts'); wasInContacts.current = inContacts; }, [inContacts]);
  useEffect(() => { const t = setInterval(() => lifeTick.current(), 3000); return () => clearInterval(t); }, []);
  const callLive = !!watched && watched.status !== 'ready' && !watched.endedAt;
  useEffect(() => { callIsLive(callLive); return () => callIsLive(false); }, [callLive]);
  useWakeName(waiting, wakeUp);
  // Updates download by themselves and start the next time he's opened. He never restarts while open.
  const freshness = useSelfUpdate(Boolean(profile));
  // The iPhone stops hearing him once the screen locks, so keep it on while he's waiting or talking with you.
  const stayOn = waiting || handsFree;
  useEffect(() => {
    if (!stayOn) return;
    const screen = requireOptionalNativeModule<{ activate(tag: string): Promise<void>; deactivate(tag: string): Promise<void> }>('ExpoKeepAwake');
    if (!screen) return;
    void screen.activate('helux-voice').catch(() => undefined);
    return () => { void screen.deactivate('helux-voice').catch(() => undefined); };
  }, [stayOn]);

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
  // Which plus menu to show: the screen you're on decides.
  const [menuKind, setMenuKind] = useState<'home' | 'text' | 'categories' | 'commands'>('home');
  const openMenu = () => {
    setMenuKind(paneRef.current === 'tutorial' ? 'commands' : flowRef.current?.kind === 'text' ? 'text'
      : flowRef.current?.kind === 'contacts' ? 'categories' : 'home');
    setPane('menu');
  };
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
  // (Hooks must stay above the early returns below, or the app crashes on open.)
  useEffect(() => {
    const connected = callOpen && !translated && active.status === 'connected' && !!callId && !!profile;
    if (!connected || !preferences.aiCalls || aiOn) return;
    aiPeer.current = active.remoteLabel || 'the other person';
    setAiOn(true); setAiStarting(true);
    startListening(callId!, profile!.deviceId, preferences.preferredName || profile!.firstName || 'Me', aiPeer.current)
      .catch(problem => { setAiOn(false); report(problem); })
      .finally(() => setAiStarting(false));
  }, [callOpen, translated, active.status, callId, profile, preferences.aiCalls, aiOn]);
  useEffect(() => {
    if (!aiOn) return;
    if (callOpen) {
      const t = setInterval(() => { void pollLive().then(l => { if (l) setAiLive(l); }); }, 6000);
      return () => clearInterval(t);
    }
    // The call ended: Helux writes it up.
    setAiOn(false); setAiLive(null); setCallNotes('writing');
    void stopListening(aiPeer.current).then(n => {
      if (n) setCallNotes(n); else { setCallNotes(null); void say("I didn't catch enough of that call to write notes."); }
    });
  }, [aiOn, callOpen]);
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
    screen = <HomeScreen key={homeVisit} glance={{ timeZone: preferences.timeZone, hour24: preferences.hour24, hidden: preferences.glanceHidden,
      onHidden: glanceHidden => { try { update({ glanceHidden }); tap(); } catch (problem) { report(problem); } } }} docked={codePad || showCall || showList || flow?.kind === 'email' || flow?.kind === 'phone' || flow?.kind === 'text' || flow?.kind === 'contacts'}
      small={heluxWaiting} away={!!helping} holdDocked={!codePad && (showCall || showList)} dockAt={showCall || showList || codePad ? CALL_DOCK : categoriesLanding ? { y: 190, scale: 0.8 } : undefined}
      intro={intro} mic={speechMenu || holdTalk || thinking || handsFree} speaking={voiceOutput.speaking} pressed={holdTalk} onHold={holdH}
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
    screen = <SettingsScreen version={versionLine(freshness)} openMenu={openMenu} listening={voice > .05} profile={profile} preferences={preferences} profilePhoto={photos.profile} disabled={busy} onImportPhoto={() => pickPhoto('profile')}
      update={changes => { try { update(changes); tap(); } catch (problem) { report(problem); } }}
      onProfile={() => { setNickname(preferences.preferredName); setPane('profile'); }}
      onMemory={() => setPane('memory')} onTutorial={() => setPane('tutorial')} onVoice={() => Alert.alert('Helux voice', 'Cedar')}
      onLanguage={() => setPane('languages')} onClock={() => setPane('clock')}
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
  // Swipe order: Home → Text → Categories → Recents → Commands (and back).
  const SCREENS = ['home', 'text', 'categories', 'recents', 'commands'] as const;
  const here: typeof SCREENS[number] = pane === 'tutorial' ? 'commands' : flow?.kind === 'text' || pane === 'inbox' ? 'text'
    : flow?.kind === 'contacts' ? 'categories' : tab === 'recents' ? 'recents' : 'home';
  swipeTo.current = dir => {
    if (callOpen || helping || searching || typing || recordingMemo || trainingRef.current) return;
    const next = SCREENS[(SCREENS.indexOf(here) + dir + SCREENS.length) % SCREENS.length];
    quietUntil.current = Date.now() + 4000;
    setPane(null); setPlaces(null); if (flowRef.current) closeFlow();
    if (next === 'home') navigate('home');
    else if (next === 'text') { navigate('home'); setFlow({ kind: 'text', step: 'to', body: '', live: '' }); }
    else if (next === 'categories') { navigate('home'); openContacts(); }
    else if (next === 'recents') navigate('recents');
    else { navigate('home'); setPane('tutorial'); }
  };
  return <View style={{ flex: 1 }} {...swiper.panHandlers}>
    {screen}
    {training && <TrainingScreen view={training.view} turn={training.turn} hidden={codePad || callOpen || !!incoming || lock.locked}
      onOpened={line => { trainingLine.current?.(line); trainingLine.current = undefined; }} onSay={line => { if (!busyTalking.current) void announce(line); }}
      onClose={() => { tap(); shutLife('closed training'); }}
      onLocked={() => { const { view } = training; shutLife('code ran out'); void openTraining(view); }} />}
    {places && !codePad && !callOpen && <PlacesGlass listening={handsFree && !thinking && !voiceOutput.speaking} places={places} onClose={() => setPlaces(null)} />}
    {showCall && watched && !codePad && !callOpen && tab === 'home' && !flow && !places && <CallGlass key={watched.startedAt} call={watched} onClose={() => setShowCall(false)} saved={savedCall === watched.id}
      onSave={() => { if (keepCall()) tap(); }} onNotes={() => { tap(); void finishCall({ notes: true, email: true }).then(line => announce(line)); }}
      onCancel={() => { tap(); voiceOutput.stop(); talkTurn.current++; dropOrder(); noteOrder('NOT sent: Doug tapped Cancel.'); endConversation('cancel'); }}
      onGo={() => { tap(); const o = takeOrder(); voiceOutput.stop(); talkTurn.current++; setThinking(false); endConversation('tapped call'); if (o) void carryOut(o); else dropOrder(); }} />}
    {watched && !showCall && !codePad && !callOpen && !incoming && !callNotes && !savedList && tab === 'home' && !flow && !places && pane !== 'menu' && (!watched.endedAt || tabStays === watched.id) && <CallTab call={watched} onOpen={openTranscript} />}
    {showList && list && !codePad && !callOpen && tab === 'home' && !flow && !places && !callNotes && <ListGlass view={list} onClose={() => { tap(); hideList(); }}
      onYes={() => { tap(); const plan = list.stage === 'ready' ? list.plan : undefined; pendingOrder.current = null; voiceOutput.stop(); talkTurn.current++; setThinking(false); endConversation('tapped list'); if (plan) void carryOut({ kind: 'list', name: plan.label, phone: '', email: '', message: '', list: plan }); }}
      onCancel={() => { tap(); if (list.stage === 'ready') { voiceOutput.stop(); talkTurn.current++; dropOrder(); noteOrder('NOT scheduled: Doug tapped Cancel.'); endConversation('cancel'); } else void trimList(list.list.id); }}
      onTakeOff={item => { tap(); if (list.stage === 'saved') void trimList(list.list.id, [item.id]); }} onAgain={plan => { tap(); tryAgain(plan); }} />}
    {list?.stage === 'saved' && !codePad && !showList && !showCall && !callOpen && !incoming && !callNotes && !savedList && tab === 'home' && !flow && !places && pane !== 'menu' && !(watched && (!watched.endedAt || tabStays === watched.id))
      && inList(list.list).length > 0 && <ListTab view={list} onOpen={() => openList(list)} />}
    {helping && !callOpen && <HelpGlass helping={helping} onGuide={g => { void draftWith(g); }} onPick={pickDraft}
      onMore={() => { void draftWith(helpingRef.current?.guide ?? ''); }} onClose={closeHelp} />}
    {searching && profile && <SearchGlass profile={profile} nameFor={phone => rowForPhone(phone)?.name}
      onClose={() => setSearching(false)}
      onOpen={(phone, label) => { setSearching(false); setFlow({ kind: 'text', step: 'chat', to: { name: label, phone }, body: '', live: '' }); }} />}
    {!callOpen && flow?.kind === 'text' && profile && <GlassChat ref={chatRef} profile={profile} to={flow.to} draft={flow.body}
      live={flow.step === 'to' || flow.step === 'body' ? flow.live : ''} status={flow.status} normalize={dialingNumber}
      hint={flow.step === 'to' ? 'Who is it to?' : undefined}
      onDraft={text => setFlow(f => f?.kind === 'text' ? { ...f, body: text, step: f.step === 'to' ? 'to' : 'chat', live: '' } : f)}
      onSent={() => setFlow(f => f?.kind === 'text' ? { ...f, step: 'chat', body: '', live: '' } : f)}
      onListen={() => setFlow(f => f?.kind === 'text' ? { ...f, step: 'body', live: '' } : f)}
      voiceMode={voiceMode} onVoiceMode={toggleVoiceMode} onRecording={setRecordingMemo} onKeyboard={setTyping} onSearch={() => setSearching(true)}
      drafts={[]} draftsLoading={false} onPickDraft={pickDraft} paused={!!helping} helpRead={helping?.stage === 'reading'} vanish={vanish} onHelp={() => { void helpReply(true); }}
      onIncoming={texts => {
        if (!voiceModeRef.current) return;
        const who = flowRef.current?.kind === 'text' ? flowRef.current.to?.name.split(' ')[0] ?? 'They' : 'They';
        void (async () => {
          await say(`${who} says: ${texts.join(' ')}`);
          setFlow(f => f?.kind === 'text' ? { ...f, step: 'body', live: '', status: undefined } : f);
        })();
      }}
      onClose={() => { tourRun.current++; clearTimeout(autoSend.current); setVoiceMode(false); closeHelp(); closeFlow(); }} />}
    {!callOpen && flow?.kind === 'email' && <EmailGlass flow={flow} onClose={closeFlow} />}
    {!callOpen && flow?.kind === 'phone' && <PhoneGlass flow={flow} onClose={closeFlow} />}
    {!callOpen && flow?.kind === 'contacts' && <ContactsReel speed={flow.adding || flow.picked ? 0 : flow.speed} category={flow.category}
      labels={book.labels ?? {}}
      onRename={category => Alert.prompt?.('Rename section', 'Give this section your own name. Leave it empty to go back to the original.', name => {
        try { setBook(current => rename(current, category, name ?? '')); } catch (problem) { report(problem); }
      }, 'plain-text', book.labels?.[category] ?? '')}
      counts={{ favorites: contactRows('favorites').length, business: contactRows('business').length,
        personal: contactRows('personal').length, customers: contactRows('customers').length, crm: customers.length }}
      crmGroup={flow.crmGroup}
      onCrmGroup={g => setFlow(f => f?.kind === 'contacts' ? { ...f, category: 'crm', crmGroup: g, picked: undefined, speed: 2 } : f)}
      rows={flow.demo && contacts.contacts.length < 6 ? DEMO_CONTACTS.map((d, i) => ({ id: `demo-${i}`, ...d })) : flow.category ? contactRows(flow.category) : []}
      onCategory={category => category && isPersonal(category) && !lifestyleOpen() ? openContacts(category) : setFlow(f => f?.kind === 'contacts' ? { ...f, category, crmGroup: category === 'crm' ? f.crmGroup : undefined, picked: undefined, speed: 2 } : f)}
      onAdd={category => !lifestyleOpen() ? openContacts(category, true) : setFlow(f => f?.kind === 'contacts' ? { ...f, adding: true, addTo: category } : f)}
      onPick={row => setFlow(f => f?.kind === 'contacts' ? { ...f, picked: row } : f)}
      onClose={closeFlow} />}
    {!callOpen && flow?.kind === 'contacts' && flow.adding && <AddContactGlass initial={flow.addTo ?? flow.category ?? 'favorites'}
      phoneContacts={contacts.contacts.filter(c => c.phoneNumbers[0]).map(c => ({ id: c.id, name: c.displayName, phone: c.phoneNumbers[0]!.value }))}
      onPlace={(row, category) => {
        try { setBook(current => place(current, row.id, category)); } catch (problem) { report(problem); }
        setFlow(f => f?.kind === 'contacts' ? { ...f, adding: false, category } : f);
        tap();
      }}
      onClose={() => setFlow(f => f?.kind === 'contacts' ? { ...f, adding: false } : f)}
      onSave={entry => {
        try { setBook(current => addOwn(current, { name: entry.name, phone: entry.phone, email: entry.email || undefined, category: entry.category })); }
        catch (problem) { report(problem); }
        setFlow(f => f?.kind === 'contacts' ? { ...f, adding: false, category: entry.category } : f);
        tap();
      }} />}
    {!callOpen && flow?.kind === 'contacts' && flow.picked && <ContactCard row={flow.picked}
      category={flow.picked.id.startsWith('prephub-') ? 'crm' : flow.picked.id.startsWith('helux-')
        ? book.own.find(c => c.id === flow.picked!.id)?.category ?? 'personal' : categoryOf(flow.picked.id) ?? flow.category ?? 'personal'}
      onClose={() => setFlow(f => f?.kind === 'contacts' ? { ...f, picked: undefined } : f)}
      onCall={() => { const row = flow.picked!; closeFlow(); dial(row.phone, 'voice', row.name); }}
      onText={() => { const row = flow.picked!; setFlow({ kind: 'text', step: 'chat', to: { name: row.name, phone: row.phone }, body: '', live: '' }); }}
      onPlace={category => {
        const row = flow.picked!;
        if (row.id.startsWith('prephub-') || row.id.startsWith('demo-')) return;
        try { setBook(current => place(current, row.id, category)); } catch (problem) { report(problem); }
        tap();
      }} />}
    {message && <View accessibilityRole="alert" pointerEvents="none" style={{
      position: 'absolute', top: safe.top + 3, left: 16, right: 16, borderRadius: 12,
      backgroundColor: '#141827F2', padding: 8,
    }}><Copy size={12}>{message}</Copy></View>}
    {switchStage === 'incoming' && <Sheet title="Switch to translation?" onClose={() => ClassicTranslationSwitch.decline()}>
      <Action onPress={() => run(() => ClassicTranslationSwitch.accept())}>Accept translation</Action>
      <Action onPress={() => ClassicTranslationSwitch.decline()}>Decline translation</Action>
    </Sheet>}
    {aiOn && callOpen && <AiCallStrip live={aiLive} starting={aiStarting} peer={aiPeer.current} />}
    {callNotes && !callOpen && <CallNotesGlass notes={callNotes} onClose={() => setCallNotes(null)} />}
    {savedList && !callNotes && !callOpen && <SavedCallsGlass onOpen={setCallNotes} onClose={() => setSavedList(false)} />}
    {/* The plus is the way around the phone: same spot, on top of every screen. */}
    {!callOpen && !codePad && <HeluxPlus onPress={openMenu} />}
    {false && !callOpen && (voiceGate === 'ask' || voiceGate === 'settings') && <VoiceButton settings={voiceGate === 'settings'} onPress={() => { void activateVoice(); }} />}
    {/* The plus menu changes with the screen you're on; Home is always first. */}
    {pane === 'menu' && <Sheet title={menuKind === 'text' ? 'Texts' : menuKind === 'categories' ? 'Categories' : menuKind === 'commands' ? 'Command center' : 'Helux'} onClose={close}>
      <Action onPress={() => { close(); setVanish(false); closeFlow(); setPlaces(null); navigate('home'); }}>Home</Action>
      {menuKind === 'text' && <>
        <Action onPress={() => { setVanish(v => !v); close(); }}>{vanish ? 'Disappearing mode: on — turn off' : 'Disappear — my messages'}</Action>
        <Action onPress={() => { close(); setSearching(true); }}>Search messages</Action>
        <Action onPress={() => { close(); void helpReply(true); }}>Help me respond</Action>
        <Action onPress={() => { close(); toggleVoiceMode(); }}>{voiceMode ? 'Text mode: on — turn off' : 'Helux text mode'}</Action>
      </>}
      {menuKind === 'categories' && <>
        <Action disabled={!canCall || !keypad.number} onPress={() => setPane('dial')}>Translator call</Action>
        <Action onPress={() => { try { update({ aiCalls: !preferences.aiCalls }); } catch (problem) { report(problem); } close(); }}>{preferences.aiCalls ? 'AI-assisted calls: on — turn off' : 'AI-assisted calls'}</Action>
        <Action onPress={() => { close(); openContacts(flowRef.current?.kind === 'contacts' ? flowRef.current.category ?? 'favorites' : 'favorites', true); }}>Add contact</Action>
      </>}
      {menuKind === 'commands' && <>
        <Action onPress={() => setPane('tutorial')}>Make your own command</Action>
      </>}
      {menuKind === 'home' && <>
        <Action onPress={() => { close(); openContacts(); }}>Categories</Action>
        <Action onPress={() => navigate('agents')}>Calls · Texts · Email</Action>
        <Action onPress={() => navigate('recents')}>Recents</Action>
        <Action onPress={() => navigate('keypad')}>Keypad</Action>
        <Action onPress={() => setPane('tutorial')}>Commands</Action>
        <Action onPress={() => { close(); setSavedList(true); }}>Saved calls</Action>
        <Action onPress={() => { close(); setSearching(true); }}>Search messages</Action>
        <Action onPress={listen}>Speak a command</Action>
        <Action onPress={() => navigate('settings')}>Settings</Action>
        <Action onPress={() => setPane('sounds')}>Sounds</Action>
        <Action onPress={() => setPane('clock')}>Clock & alarms</Action>
      </>}
    </Sheet>}
    {pane === 'clock' && <Sheet title="Clock & alarms" onClose={close}><ClockPanel preferences={preferences}
      update={changes => { try { update(changes); tap(); } catch (problem) { report(problem); } }} report={report} /></Sheet>}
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
    {pane === 'inbox' && profile && <Messages deviceId={profile.deviceId} onClose={close} onSwipe={dir => swipeTo.current(dir)}
      nameFor={phone => rowForPhone(phone)?.name} photoFor={phone => rowForPhone(phone)?.photo}
      onOpen={(phone, label) => { close(); setFlow({ kind: 'text', step: 'chat', to: { name: label, phone }, body: '', live: '' }); }}
      onNew={() => { close(); openContacts(); }} />}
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
    {pane === 'tutorial' && <CommandsGlass speed={cmdSpeed} onSpeed={setCmdSpeed} onClose={close} voiceOn={preferences.voiceCommands}
      onVoice={() => run(async () => { if (!preferences.voiceCommands) await enableVoiceCommands(); update({ voiceCommands: !preferences.voiceCommands }); })}
      onNotice={() => Alert.alert('Helux AI notice', AI_NOTICE)} />}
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
    {codePad && !callOpen && !lock.shut && <CodePad onDone={endCode} />}
    {lock.shut && <LockScreen onUnlock={() => { void lock.unlock(); }} />}
  </View>;
}

/** Time zone, 12/24-hour clock and simple daily alarms — basic phone stuff, inside the plus. */
function ClockPanel({ preferences, update, report }: {
  preferences: Preferences; update: (changes: Partial<Preferences>) => void; report: (problem: unknown) => void;
}) {
  const [alarms, setAlarms] = useState<Alarm[]>(loadAlarms);
  const [hour, setHour] = useState(7);
  const [minute, setMinute] = useState(0);
  const [label, setLabel] = useState('');
  const fmt = (h: number, m: number) => preferences.hour24 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  return <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
    <Copy medium style={{ marginTop: 4, marginBottom: 8 }}>Alarms</Copy>
    {alarms.map(a => <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
      <View style={{ flex: 1 }}>
        <Copy title size={28} color={a.on ? '#FFF' : muted}>{fmt(a.hour, a.minute)}</Copy>
        {!!a.label && <Copy size={13} color={muted}>{a.label}</Copy>}
      </View>
      <Action onPress={() => { void toggleAlarm(a.id).then(setAlarms).catch(report); }}>{a.on ? 'On' : 'Off'}</Action>
      <Action onPress={() => { void removeAlarm(a.id).then(setAlarms).catch(report); }}>Delete</Action>
    </View>)}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 }}>
      <Action onPress={() => setHour(h => (h + 23) % 24)}>−</Action>
      <Copy title size={30}>{fmt(hour, minute)}</Copy>
      <Action onPress={() => setHour(h => (h + 1) % 24)}>+</Action>
      <Action onPress={() => setMinute(m => (m + 5) % 60)}>+5 min</Action>
    </View>
    <TextInput value={label} onChangeText={setLabel} placeholder="Label (optional)" placeholderTextColor={muted}
      style={{ height: 46, borderRadius: 14, backgroundColor: glass, color: '#FFF', paddingHorizontal: 14, marginVertical: 8 }} />
    <Action onPress={() => { void addAlarm(hour, minute, label.trim()).then(next => { setAlarms(next); setLabel(''); }).catch(report); }}>Add alarm</Action>
    <Copy medium style={{ marginTop: 18, marginBottom: 8 }}>Clock</Copy>
    <Action onPress={() => update({ hour24: !preferences.hour24 })}>{preferences.hour24 ? '24-hour time ✓' : '12-hour time ✓  (tap for 24-hour)'}</Action>
    <Copy medium style={{ marginTop: 18, marginBottom: 8 }}>Time zone</Copy>
    {ZONES.map(([zone, name]) => <Action key={zone} onPress={() => update({ timeZone: zone })}>
      {name}{preferences.timeZone === zone ? '  ✓' : ''}</Action>)}
  </ScrollView>;
}
