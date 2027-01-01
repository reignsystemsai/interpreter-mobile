import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { setAudioModeAsync, setIsAudioActiveAsync } from 'expo-audio';
import type { ExpoSpeechRecognitionModule as Speech } from 'expo-speech-recognition';
import { debugLog } from './debugLog';
import { aboutHim, overHim, sendsOff } from './interrupt';

// The iPhone often writes his name a little differently.
const NAME = /\b(?:(?:hey|hi|okay|ok|yo)\s+)?(?:helux|helix|helixs?|helex|healix|helicks|hilix|halix|he\s?licks|he\s?lux|he\s?lix|felix|heelix|hellix|helics|heliks|hilux|hey\s?lux|hey\s?lix|hello\s?lux)\b[,.!?\s]*/gi;

/** The speech engine takes a moment to let go of the microphone. Whoever opens the mic next waits for that, or it opens deaf. */
let letGo: Promise<void> = Promise.resolve();
export const micFree = () => letGo;
function release(speech: typeof Speech) {
  letGo = new Promise(resolve => {
    const over = () => { clearTimeout(limit); ended.remove(); setTimeout(resolve, 60); };
    const limit = setTimeout(over, 900);
    const ended = speech.addListener('end', over);
    speech.abort();
  });
}

// The iPhone refuses to play his voice while this app is still listening for his name, so his ears close before he speaks.
let closeEars: (() => void) | undefined;

/** The iPhone's sound can jam (after a call, another app, or a cut-off). Switch it off and on so he can hear and speak again. */
export async function freshSound() {
  try { await setIsAudioActiveAsync(false); } catch { /* already off */ }
  await new Promise(resolve => setTimeout(resolve, 150));
  try { await setIsAudioActiveAsync(true); } catch { /* the next try switches it on */ }
  try { await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'mixWithOthers' }); } catch { /* same */ }
}

// Listening through his own voice. The microphone opens while he is still thinking, BEFORE his first word, and stays open until his last one.
// Opening it in the middle of a sentence is what made his voice drop.
let through: { open: boolean; ready: Promise<boolean>; settle: (open: boolean) => void } | undefined, greeting = false;
/** A hello is over in a second: nothing to interrupt, and it should come out at once. */
export const greet = (on: boolean) => { greeting = on; };
/** True once the phone can hear you over him. Waits a moment for it so his first word and his last are equally loud. */
export async function hearsThrough() {
  if (!through) return false;
  return through.open || Promise.race([through.ready, new Promise<boolean>(resolve => setTimeout(() => resolve(false), 1500))]);
}
export const hearingThrough = () => !!through?.open;
export async function earsClosed() { closeEars?.(); await letGo; }

/** Told to stop, he stays down for a moment, so the end of "that'll be enough, Helix" doesn't wake him again. */
let downUntil = 0;
export const stayDown = () => { downUntil = Date.now() + 1800; };

/** While one of Daisy's calls is on, he may be talking to HER and mention Helix. Then only a real order to Helix wakes him. */
let onCall = false;
export const callIsLive = (on: boolean) => { onCall = on; };
const ORDER = /^(?:please |can you |could you )?(?:hang|end|stop|close|finish|disconnect|save|show|hide|open|read|what|how|is|are|did|tell|call|text|send|pull|brief)\b/i;

function beforeName(said: string) { const last = [...said.matchAll(NAME)].pop(); return last ? said.slice(0, last.index!).trim() : ''; }
/** What was said after his name, or undefined if his name wasn't said. */
export function afterName(said: string): string | undefined {
  const last = [...said.matchAll(NAME)].pop();
  return last && said.slice(last.index! + last[0].length).trim();
}

/**
 * While `on`, the phone's own speech recognition waits for his name (kept on the phone when it supports that).
 * Nothing said before his name is saved, logged or sent anywhere. `onWake` gets the words that followed it, if any.
 */
export function useWakeName(on: boolean, onWake: (rest: string) => void) {
  const wake = useRef(onWake);
  wake.current = onWake;
  useEffect(() => {
    if (!on || !requireOptionalNativeModule('ExpoSpeechRecognition')) return;
    const speech = (require('expo-speech-recognition') as { ExpoSpeechRecognitionModule: typeof Speech }).ExpoSpeechRecognitionModule;
    let closed = false, running = false, starting = false, failures = 0;
    let heldUntil = 0, jams = 0;
    let onPhone = false, lastSound = 0, lastLevel = 0, moving = 0;
    let settle: ReturnType<typeof setTimeout> | undefined, retry: ReturnType<typeof setTimeout> | undefined;
    try { onPhone = speech.supportsOnDeviceRecognition(); } catch { /* use regular recognition */ }

    const start = async () => {
      if (closed || running || starting || Date.now() < Math.max(heldUntil, downUntil) || AppState.currentState !== 'active') return;
      starting = true;
      try {
        await micFree();
        if (Date.now() < heldUntil) return;
        if (jams >= 2) { debugLog('wake.reset', { jams }); jams = 0; await freshSound(); if (closed || Date.now() < heldUntil) return; }
        if (!(await speech.getPermissionsAsync()).granted || closed || AppState.currentState !== 'active') return;
        running = true; lastSound = moving = Date.now();
        speech.start({
          lang: 'en-US', continuous: true, interimResults: true, requiresOnDeviceRecognition: onPhone,
          volumeChangeEventOptions: { enabled: true, intervalMillis: 400 },
          contextualStrings: ['Helix', 'Hey Helix', 'Helux', 'Daisy', 'PREPHUB'],
          iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth', 'mixWithOthers'], mode: 'default' },
        });
      } catch { running = false; failures++; again(); } finally { starting = false; }
    };
    const again = () => { clearTimeout(retry); if (!closed) retry = setTimeout(() => { void start(); }, Math.min(400 + failures * 400, 2000)); };
    const woke = (rest: string) => {
      if (closed) return;
      closed = true;
      clearTimeout(settle);
      debugLog('wake.heard', { more: rest.length > 0, onPhone });
      running = false; release(speech);
      wake.current(rest);
    };
    const subscriptions = [
      speech.addListener('result', ({ isFinal, results }) => {
        failures = 0; jams = 0;
        const said = results[0]?.transcript ?? '', rest = afterName(said);
        if (rest === undefined || closed) return;
        // Give him a beat to finish the sentence: "Helix, what time is it?"
        clearTimeout(settle);
        const before = beforeName(said);
        if (sendsOff(before, rest) || aboutHim(before, rest) || (onCall && before && !ORDER.test(rest))) return;
        if (isFinal) woke(rest); else settle = setTimeout(() => woke(rest), rest ? 900 : before.split(/\s+/).length > 2 ? 1000 : 450);
      }),
      speech.addListener('error', ({ error, message }) => {
        if (closed || error === 'aborted' || error === 'no-speech' || error === 'speech-timeout') return;
        if (failures++ < 3) debugLog('wake.error', { error, message, onPhone });
        if (error === 'audio-capture') jams++; // the microphone, not his hearing: keep listening on the phone
        else if (onPhone) onPhone = false;
      }),
      speech.addListener('end', () => { running = false; again(); }),
      speech.addListener('volumechange', ({ value }) => { lastSound = Date.now(); if (value !== lastLevel) { lastLevel = value; moving = lastSound; } }),
      AppState.addEventListener('change', state => { if (state === 'active') void start(); else if (running) speech.abort(); }),
    ];
    const hold = () => { heldUntil = Date.now() + 8000; clearTimeout(settle); if (running) { running = false; release(speech); } };
    closeEars = hold;
    void start();
    // Another sound (his entrance, a video) can leave the engine "listening" to nothing. No sound coming in means start over.
    const pulse = setInterval(() => {
      if (closed || AppState.currentState !== 'active') return;
      if (!running) { if (!starting) void start(); return; }
      const now = Date.now();
      if (now - lastSound < 2500 && now - moving < 6000) return;
      debugLog('wake.deaf', { silentMs: now - lastSound, flatMs: now - moving });
      running = false; release(speech); again();
    }, 1000);
    return () => {
      closed = true;
      if (closeEars === hold) closeEars = undefined;
      clearInterval(pulse); clearTimeout(settle); clearTimeout(retry);
      subscriptions.forEach(s => s.remove());
      if (running) release(speech);
    };
  }, [on]);
}

/**
 * While `on` (he is talking) the phone keeps listening through his voice; the iPhone cancels his own sound out.
 * `hush` fires the moment his name or a stop command is heard; `done` follows with 'stop' or the words after his name.
 */
export function useTalkOver(on: boolean, saying: () => string, hush: () => void, done: (what: 'stop' | { ask: string }) => void, isYes?: (words: string) => boolean) {
  const calls = useRef({ saying, hush, done, isYes });
  calls.current = { saying, hush, done, isYes };
  useEffect(() => {
    if (!on || !requireOptionalNativeModule('ExpoSpeechRecognition')) return;
    const speech = (require('expo-speech-recognition') as { ExpoSpeechRecognitionModule: typeof Speech }).ExpoSpeechRecognitionModule;
    if (greeting) return;
    let closed = false, running = false, hushed = false, tries = 0, onPhone = false;
    let settleReady: (open: boolean) => void = () => undefined;
    const mine = { open: false, ready: new Promise<boolean>(resolve => { settleReady = resolve; }), settle: (open: boolean) => { mine.open = open; settleReady(open); } };
    through = mine;
    let settle: ReturnType<typeof setTimeout> | undefined;
    try { onPhone = speech.supportsOnDeviceRecognition(); } catch { /* use regular recognition */ }
    const finish = (what: 'stop' | { ask: string }) => {
      if (closed) return;
      closed = true; clearTimeout(settle);
      debugLog('talk.over', { stop: what === 'stop', more: what !== 'stop' && what.ask.length > 0 });
      if (running) { running = false; release(speech); }
      calls.current.done(what);
    };
    const start = async () => {
      try {
        await micFree();
        if (closed || running || !(await speech.getPermissionsAsync()).granted || closed) return;
        running = true;
        speech.start({
          lang: 'en-US', continuous: true, interimResults: true, requiresOnDeviceRecognition: onPhone, iosVoiceProcessingEnabled: true,
          contextualStrings: ['Helix', 'Helix stop', 'stop', 'enough', 'I said stop', 'I said enough', "that'll be enough", "that's enough", 'thanks Helix', 'Helix as you were'],
          iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth', 'mixWithOthers'], mode: 'default' },
        });
      } catch (problem) { running = false; mine.settle(false); debugLog('talk.over.error', { message: String(problem).slice(0, 120) }); }
    };
    const subscriptions = [
      ...(['start', 'audiostart'] as const).map(name => speech.addListener(name, () => { if (closed || !running) return; if (!mine.open) debugLog('talk.through', { ms: Date.now() - asked, late: calls.current.saying().length > 0 }); mine.settle(true); })),
      speech.addListener('result', ({ isFinal, results }) => {
        if (closed) return;
        const what = overHim(results[0]?.transcript ?? '', calls.current.saying(), calls.current.isYes);
        if (!what) return;
        if (!hushed) { hushed = true; calls.current.hush(); }
        clearTimeout(settle);
        if ('stop' in what) { finish('stop'); return; }
        if (isFinal && what.ask) finish(what); else settle = setTimeout(() => finish(what), what.ask ? 1000 : 1200);
      }),
      speech.addListener('error', ({ error, message }) => {
        if (closed || error === 'aborted' || error === 'no-speech' || error === 'speech-timeout') return;
        debugLog('talk.over.error', { error, message });
        mine.settle(false);
      }),
      speech.addListener('end', () => { running = false; mine.open = false; if (hushed) { clearTimeout(settle); settle = setTimeout(() => finish({ ask: '' }), 300); } else if (!closed && tries++ < 12) settle = setTimeout(() => { void start(); }, 300); }),
    ];
    const asked = Date.now();
    void start();
    return () => {
      closed = true; clearTimeout(settle);
      mine.settle(false); if (through === mine) through = undefined;
      subscriptions.forEach(x => x.remove());
      if (running) release(speech);
    };
  }, [on]);
}

/** Hears when you start and stop talking, from the microphone level (dB) sampled about every 80 ms. */
export function speechGate() {
  let floor = -50, peak = -160, loud = 0, startedAt = 0, quietSince = 0;
  // Talking goes up and down all the time. A fan, traffic or a crowd stays level, so a level stretch means you've stopped.
  const recent: { at: number; level: number }[] = [];
  const spread = (now: number, ms: number) => {
    if (now - startedAt < ms) return undefined;
    const part = recent.filter(r => r.at >= now - ms).map(r => r.level);
    return { range: Math.max(...part) - Math.min(...part), top: Math.max(...part) };
  };
  return (level: number, now: number): 'waiting' | 'talking' | 'finished' => {
    const bar = Math.min(-28, Math.max(-44, floor + 12));
    if (!startedAt) {
      if (level > bar) { if (++loud >= 2) { startedAt = now; peak = level; } } else { loud = 0; floor += (Math.max(-70, level) - floor) * 0.12; }
      return startedAt ? 'talking' : 'waiting';
    }
    peak = Math.max(peak - 0.05, level);
    recent.push({ at: now, level }); while (recent[0] && recent[0].at < now - 2600) recent.shift();
    const short = spread(now, 1200), long = spread(now, 2500);
    if ((short && short.range < 7 && short.top < peak - 8) || (long && long.range < 6)) return 'finished';
    if (level > Math.max(bar - 3, peak - 22)) { quietSince = 0; return 'talking'; }
    quietSince ||= now;
    return now - quietSince >= 800 ? 'finished' : 'talking';
  };
}
