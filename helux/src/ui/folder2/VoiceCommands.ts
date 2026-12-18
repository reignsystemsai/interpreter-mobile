import { debugLog } from '../voice/debugLog';
import { myCommandFor } from '../voice/myCommands';
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { ExpoSpeechRecognitionModule as Speech } from 'expo-speech-recognition';

export type Command = 'answer' | 'decline' | 'yes' | 'no' | 'home' | 'phone' | 'compose' | 'email' | 'contacts'
  | 'stop' | 'slower' | 'faster' | 'send' | 'cancel' | 'addContact' | 'voiceMode' | 'searchMessages' | 'helpReply' | 'moreDrafts' | 'textMode' | 'redo' | 'commands' | 'recents' | 'keypad' | 'settings' | 'agents';

function speechModule(): typeof Speech | undefined {
  if (!requireOptionalNativeModule('ExpoSpeechRecognition')) return;
  return (require('expo-speech-recognition') as typeof import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
}

/** 'granted' | 'ask' (iPhone/Android will show its one-time prompt) | 'settings' (already declined: only Settings can change it) | 'none'. */
export async function voicePermission(): Promise<'granted' | 'ask' | 'settings' | 'none'> {
  const speech = speechModule();
  if (!speech) return 'none';
  try {
    const p = await speech.getPermissionsAsync();
    debugLog('voice.status', { granted: p.granted, status: p.status, canAskAgain: p.canAskAgain });
    return p.granted ? 'granted' : p.canAskAgain === false ? 'settings' : 'ask';
  } catch { return 'ask'; }
}

export async function enableVoiceCommands() {
  const speech = speechModule();
  debugLog('voice.enable', { module: !!speech });
  if (!speech) throw new Error('Speech recognition is unavailable.');
  const asked = await speech.requestPermissionsAsync();
  debugLog('voice.permission', { granted: asked.granted, status: asked.status });
  if (!asked.granted) throw new Error('Allow speech recognition and microphone access in device Settings.');
}

export type Heard = Command | { text: string } | { name: string } | { call: string } | { partial: string } | { dictated: string }
  | { ask: string } | { loose: string } | { contacts: string } | { pick: number };
export type ListenMode = 'incoming' | 'menu' | 'always' | 'dictate' | 'name' | null;

/**
 * 'always'  — hands-free on every screen: home/Helux, phone, text, email, contacts, stop, slow down,
 *             speed it up, call <name>, send, cancel, yes/no, recents/keypad/settings/agents, "text Mom …".
 * 'dictate' — free speech for a text/email/name; the words stream back live ({partial}) and then whole ({dictated}).
 */
export function useVoiceCommands(mode: ListenMode, onCommand: (command: Heard) => void, onEnd: () => void) {
  const [level, setLevel] = useState(0);
  const command = useRef(onCommand);
  const end = useRef(onEnd);
  command.current = onCommand;
  end.current = onEnd;

  useEffect(() => {
    if (!mode) { setLevel(0); return; }
    const speech = speechModule();
    // Listen whenever speech recognition exists — on-device or not (it used to stop here on phones without on-device speech).
    if (!speech) {
      if (mode !== 'incoming') end.current();
      return;
    }

    let disposed = false;
    let running = false;
    let starting = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let handled = false;
    let canRetry = true;
    let waits = 0;
    // Use Apple/Google on-device speech when it's there; otherwise regular speech recognition.
    // Apple/Google's regular (network) recognition: the most reliable at hearing you; on-device was missing speech.
    let onDevice = false;
    const start = async () => {
      if (starting || running || disposed || AppState.currentState !== 'active') return;
      starting = true;
      try {
        const perm = await speech.getPermissionsAsync();
        if (waits === 0) debugLog('listen.start', { mode, granted: perm.granted, status: perm.status, onDevice });
        if (!perm.granted || disposed || AppState.currentState !== 'active') {
          // Permission may still be on screen: keep checking for a minute, then start the moment it's allowed.
          if (!disposed && (mode === 'always' || mode === 'dictate') && waits++ < 30) { retry = setTimeout(() => { void start(); }, 2000); return; }
          if (!disposed && mode !== 'incoming') end.current();
          return;
        }
        waits = 0;
        running = true;
        speech.start({
          lang: 'en-US', requiresOnDeviceRecognition: onDevice, continuous: mode === 'incoming' || mode === 'always',
          // Keep the mic working next to Helux's own sounds and voice.
          iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth', 'mixWithOthers'], mode: 'default' },
          interimResults: mode === 'dictate', volumeChangeEventOptions: { enabled: true, intervalMillis: 45 },
        });
      } catch {
        running = false;
        if (!disposed && mode !== 'incoming') end.current();
      } finally {
        starting = false;
      }
    };
    const subscriptions = [
      speech.addListener('result', ({ isFinal, results }) => {
        if (isFinal) debugLog('listen.heard', { mode, text: String(results[0]?.transcript ?? '').slice(0, 80) });
        if (handled || AppState.currentState !== 'active') return;
        if (mode === 'dictate') {
          const words = results[0]?.transcript.trim() ?? '';
          if (!isFinal) { if (words) command.current({ partial: words }); return; }
          if (!words) return;
          handled = true;
          command.current({ dictated: words });
          return;
        }
        if (!isFinal) return;
        const raw = results[0]?.transcript.trim() ?? '';
        // His name can be anywhere in what you said, and phones often mishear it (Felix, Hilux, Hey Lux…).
        const WAKE = /\b(?:(?:hey|hi|okay|ok|yo)\s+)?(?:helux|helix|he\s?lux|he\s?lix|felix|heelix|hellix|helics|heliks|hilux|hey\s?lux|hey\s?lix|hello\s?lux)\b[,.!?\s]*/gi;
        const wakes = [...raw.matchAll(WAKE)];
        const last = wakes[wakes.length - 1];
        const woke = !!last && raw.slice(last.index! + last[0].length).trim().length > 0;
        let original = woke ? raw.slice(last!.index! + last![0].length).trim() : raw;
        if (woke) debugLog('listen.wake', { said: original.slice(0, 80) });
        // Your own commands ("When I say ___, Helux does ___") turn into the command they stand for.
        const yours = mode === 'always' || mode === 'menu' ? myCommandFor(original) : undefined;
        if (yours) original = yours;
        const text = original.toLowerCase().replace(/[.!?]+$/, '');
        if (mode === 'name' && original) {
          handled = true;
          speech.abort();
          command.current({ name: original.replace(/^(my name is|i am|i['’]m)\s+/i, '').replace(/[.!?]+$/, '') });
          return;
        }
        if ((mode === 'menu' || mode === 'always') && /^(text|message)\s+/i.test(original)) {
          handled = true;
          speech.abort();
          command.current({ text: original.replace(/^(text|message)\s+/i, '') });
          return;
        }
        // Yes / no — used when Helux asks a question (e.g. "Is it okay if I show you around?").
        if (mode === 'always' && /^(yes|yeah|yep|yup|sure|ok|okay|go ahead|please|of course|absolutely)\b/.test(text)) {
          handled = true; speech.abort(); command.current('yes'); return;
        }
        if (mode === 'always' && /^(no|nope|not now|later|no thanks|maybe later)\b/.test(text)) {
          handled = true; speech.abort(); command.current('no'); return;
        }
        if (mode === 'always') {
          const spoken: [RegExp, Command][] = [
            [/^(phone|call|make a call)$/, 'phone'],
            [/^(text|send a text|new text|message)$/, 'compose'],
            [/^(e-?mail|send an e-?mail|new e-?mail)$/, 'email'],
            [/^(contacts?|categories|show (me )?my (contacts|categories))$/, 'contacts'],
            [/^(stop|hold|hold on|wait)$/, 'stop'],
            [/^(slow down|slower|go slower|slow it down)$/, 'slower'],
            [/^(speed it up|speed up|faster|go faster)$/, 'faster'],
            [/^(send|send it)$/, 'send'],
            [/^(cancel|never ?mind|forget it)$/, 'cancel'],
            [/^(add|new) (a )?(new )?contact$|^add (a )?contact$/, 'addContact'],
            [/^(search|find) (my )?(messages|texts)$/, 'searchMessages'],
            [/^help me (respond|reply|answer|write back)( to (this|them|her|him))?$/, 'helpReply'],
            [/^(give me |show me )?(something|some(thing)?|ones?) (different|else)$|^(different ones|try again|more options)$/, 'moreDrafts'],
            [/^text mode( on)?$/, 'textMode'],
            [/^(commands|command list|what can i say|help)$/, 'commands'],
            [/^(redo( it)?|do it again|start over|say it again)$/, 'redo'],
            [/^(voice|talk|voice to text|hands free) mode( on| off)?$|^read (them|my texts) to me$/, 'voiceMode'],
          ];
          const hit = spoken.find(([pattern]) => pattern.test(text));
          if (hit) { handled = true; speech.abort(); command.current(hit[1]); return; }
          const pick = text.match(/^(use|send|pick|go with) (the )?(first|second|third|one|two|three|number (one|two|three|1|2|3))( one)?$/);
          if (pick) { handled = true; speech.abort(); command.current({ pick: /first|one|1/.test(pick[3]!) ? 0 : /second|two|2/.test(pick[3]!) ? 1 : 2 }); return; }
          if (/^(my )?(favou?rites|(business|work|personal|family|customer|client)s? contacts|customers|clients)$/.test(text)) {
            handled = true; speech.abort(); command.current({ contacts: text }); return;
          }
          const call = original.match(/^call\s+(.+?)[.!?]*$/i);
          if (call) { handled = true; speech.abort(); command.current({ call: call[1] ?? "" }); return; }
        }
        // "Home", "Helix" or "Helux" (and "go home") take you back to the Helux home screen.
        if (mode !== 'incoming' && /^(go\s+)?(home|helix|helux|he\s?lux|he\s?lix)$/.test(text)) {
          handled = true;
          speech.abort();
          command.current('home');
          return;
        }
        // Anything else said to Helux by name ("Helux, how many DPA ready leads do we have?") is a question for him.
        // Without his name it's only used as a follow-up right after he answered (the app decides).
        if (mode === 'always' && original && !/^(answer|decline|recents|keypad|settings|agents|agents report)$/.test(text)) {
          handled = true; speech.abort();
          command.current(woke ? { ask: original } : { loose: original });
          return;
        }
        if (mode === 'incoming' ? text === 'answer' || text === 'decline'
          : text === 'recents' || text === 'keypad' || text === 'settings' || /^(agents|agents report)$/.test(text)) {
          handled = true;
          speech.abort();
          command.current(text === 'agents report' ? 'agents' : text as Command);
        }
      }),
      speech.addListener('volumechange', ({ value }) => setLevel(Math.max(0, Math.min(1, (value + 2) / 12)))),
      speech.addListener('error', ({ error, message }) => {
        debugLog('listen.error', { mode, error, message, onDevice });
        // On-device speech not available on this phone: switch to regular recognition and keep going.
        if (onDevice && (error === 'language-not-supported' || error === 'service-not-allowed' || error === 'not-allowed')) onDevice = false;
        canRetry = error === 'no-speech' || error === 'speech-timeout' || error === 'aborted';
      }),
      speech.addListener('end', () => {
        running = false;
        setLevel(0);
        if (disposed) return;
        // 'always' / 'dictate': keep listening — after a command, a pause or a finished sentence, listening restarts.
        if (mode === 'always' || mode === 'dictate') { handled = false; retry = setTimeout(() => { void start(); }, 450); return; }
        if (handled) return;
        if (mode !== 'incoming') end.current();
        else if (canRetry) retry = setTimeout(() => { void start(); }, 450);
      }),
      AppState.addEventListener('change', next => {
        if (next === 'active') void start();
        else if (running) speech.abort();
      }),
    ];
    void start();
    return () => {
      disposed = true;
      clearTimeout(retry);
      subscriptions.forEach(subscription => subscription.remove());
      if (running) speech.abort();
    };
  }, [mode]);

  return level;
}
