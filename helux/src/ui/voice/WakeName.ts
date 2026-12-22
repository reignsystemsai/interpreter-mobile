import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { ExpoSpeechRecognitionModule as Speech } from 'expo-speech-recognition';
import { debugLog } from './debugLog';
import { overHim } from './interrupt';

// The iPhone often writes his name a little differently.
const NAME = /\b(?:(?:hey|hi|okay|ok|yo)\s+)?(?:helux|helix|he\s?lux|he\s?lix|felix|heelix|hellix|helics|heliks|hilux|hey\s?lux|hey\s?lix|hello\s?lux)\b[,.!?\s]*/gi;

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
    let onPhone = false;
    let settle: ReturnType<typeof setTimeout> | undefined, retry: ReturnType<typeof setTimeout> | undefined;
    try { onPhone = speech.supportsOnDeviceRecognition(); } catch { /* use regular recognition */ }

    const start = async () => {
      if (closed || running || starting || AppState.currentState !== 'active') return;
      starting = true;
      try {
        if (!(await speech.getPermissionsAsync()).granted || closed || AppState.currentState !== 'active') return;
        running = true;
        speech.start({
          lang: 'en-US', continuous: true, interimResults: true, requiresOnDeviceRecognition: onPhone,
          contextualStrings: ['Helix', 'Hey Helix', 'Helux', 'Daisy', 'PREPHUB'],
          iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth', 'mixWithOthers'], mode: 'default' },
        });
      } catch { running = false; failures++; again(); } finally { starting = false; }
    };
    const again = () => { clearTimeout(retry); if (!closed) retry = setTimeout(() => { void start(); }, Math.min(400 + failures * 600, 5000)); };
    const woke = (rest: string) => {
      if (closed) return;
      closed = true;
      clearTimeout(settle);
      debugLog('wake.heard', { more: rest.length > 0, onPhone });
      speech.abort();
      wake.current(rest);
    };
    const subscriptions = [
      speech.addListener('result', ({ isFinal, results }) => {
        failures = 0;
        const rest = afterName(results[0]?.transcript ?? '');
        if (rest === undefined || closed) return;
        // Give him a beat to finish the sentence: "Helix, what time is it?"
        clearTimeout(settle);
        if (isFinal) woke(rest); else settle = setTimeout(() => woke(rest), rest ? 1000 : 750);
      }),
      speech.addListener('error', ({ error, message }) => {
        if (closed || error === 'aborted' || error === 'no-speech' || error === 'speech-timeout') return;
        if (failures++ < 3) debugLog('wake.error', { error, message, onPhone });
        if (onPhone) onPhone = false;
      }),
      speech.addListener('end', () => { running = false; again(); }),
      AppState.addEventListener('change', state => { if (state === 'active') void start(); else if (running) speech.abort(); }),
    ];
    void start();
    return () => {
      closed = true;
      clearTimeout(settle); clearTimeout(retry);
      subscriptions.forEach(s => s.remove());
      if (running) speech.abort();
    };
  }, [on]);
}

/**
 * While `on` (he is talking) the phone keeps listening through his voice; the iPhone cancels his own sound out.
 * `hush` fires the moment his name or a stop command is heard; `done` follows with 'stop' or the words after his name.
 */
export function useTalkOver(on: boolean, saying: () => string, hush: () => void, done: (what: 'stop' | { ask: string }) => void) {
  const calls = useRef({ saying, hush, done });
  calls.current = { saying, hush, done };
  useEffect(() => {
    if (!on || !requireOptionalNativeModule('ExpoSpeechRecognition')) return;
    const speech = (require('expo-speech-recognition') as { ExpoSpeechRecognitionModule: typeof Speech }).ExpoSpeechRecognitionModule;
    let closed = false, running = false, hushed = false, tries = 0, onPhone = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    try { onPhone = speech.supportsOnDeviceRecognition(); } catch { /* use regular recognition */ }
    const finish = (what: 'stop' | { ask: string }) => {
      if (closed) return;
      closed = true; clearTimeout(settle);
      debugLog('talk.over', { stop: what === 'stop', more: what !== 'stop' && what.ask.length > 0 });
      if (running) speech.abort();
      calls.current.done(what);
    };
    const start = async () => {
      try {
        if (closed || running || !(await speech.getPermissionsAsync()).granted || closed) return;
        running = true;
        speech.start({
          lang: 'en-US', continuous: true, interimResults: true, requiresOnDeviceRecognition: onPhone, iosVoiceProcessingEnabled: true,
          contextualStrings: ['Helix', 'Helix stop', "Helix that's enough", 'Helix as you were'],
          iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth', 'mixWithOthers'], mode: 'default' },
        });
      } catch (problem) { running = false; debugLog('talk.over.error', { message: String(problem).slice(0, 120) }); }
    };
    const subscriptions = [
      speech.addListener('result', ({ isFinal, results }) => {
        if (closed) return;
        const what = overHim(results[0]?.transcript ?? '', calls.current.saying());
        if (!what) return;
        if (!hushed) { hushed = true; calls.current.hush(); }
        clearTimeout(settle);
        if ('stop' in what) { finish('stop'); return; }
        if (isFinal && what.ask) finish(what); else settle = setTimeout(() => finish(what), what.ask ? 1000 : 1200);
      }),
      speech.addListener('error', ({ error, message }) => {
        if (closed || error === 'aborted' || error === 'no-speech' || error === 'speech-timeout') return;
        debugLog('talk.over.error', { error, message });
      }),
      speech.addListener('end', () => { running = false; if (hushed) { clearTimeout(settle); settle = setTimeout(() => finish({ ask: '' }), 300); } else if (!closed && tries++ < 6) settle = setTimeout(() => { void start(); }, 300); }),
    ];
    const first = setTimeout(() => { void start(); }, 350); // a two-word answer is over before anyone could interrupt it
    return () => {
      closed = true; clearTimeout(first); clearTimeout(settle);
      subscriptions.forEach(x => x.remove());
      if (running) speech.abort();
    };
  }, [on]);
}

/** Hears when you start and stop talking, from the microphone level (dB) sampled about every 80 ms. */
export function speechGate() {
  let floor = -50, peak = -160, loud = 0, startedAt = 0, quietSince = 0;
  return (level: number, now: number): 'waiting' | 'talking' | 'finished' => {
    const bar = Math.min(-28, Math.max(-44, floor + 12));
    if (!startedAt) {
      if (level > bar) { if (++loud >= 2) { startedAt = now; peak = level; } } else { loud = 0; floor += (Math.max(-70, level) - floor) * 0.12; }
      return startedAt ? 'talking' : 'waiting';
    }
    peak = Math.max(peak - 0.05, level);
    if (level > Math.max(bar - 3, peak - 22)) { quietSince = 0; return 'talking'; }
    quietSince ||= now;
    return now - quietSince >= 950 ? 'finished' : 'talking';
  };
}
