import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { ExpoSpeechRecognitionModule as Speech } from 'expo-speech-recognition';

type Command = 'answer' | 'decline' | 'recents' | 'keypad' | 'settings' | 'agents';

function speechModule(): typeof Speech | undefined {
  if (!requireOptionalNativeModule('ExpoSpeechRecognition')) return;
  return (require('expo-speech-recognition') as typeof import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
}

export async function enableVoiceCommands() {
  const speech = speechModule();
  if (!speech?.supportsOnDeviceRecognition()) throw new Error('On-device speech recognition is unavailable.');
  if (!(await speech.requestPermissionsAsync()).granted) throw new Error('Allow speech recognition and microphone access in device Settings.');
}

export function useVoiceCommands(mode: 'incoming' | 'menu' | 'name' | null, onCommand: (command: Command | { text: string } | { name: string }) => void, onEnd: () => void) {
  const [level, setLevel] = useState(0);
  const command = useRef(onCommand);
  const end = useRef(onEnd);
  command.current = onCommand;
  end.current = onEnd;

  useEffect(() => {
    if (!mode) { setLevel(0); return; }
    const speech = speechModule();
    if (!speech?.supportsOnDeviceRecognition()) {
      if (mode !== 'incoming') end.current();
      return;
    }

    let disposed = false;
    let running = false;
    let starting = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let handled = false;
    let canRetry = true;
    const start = async () => {
      if (starting || running || disposed || AppState.currentState !== 'active') return;
      starting = true;
      try {
        if (!(await speech.getPermissionsAsync()).granted || disposed || AppState.currentState !== 'active') {
          if (!disposed && mode !== 'incoming') end.current();
          return;
        }
        running = true;
        speech.start({
          lang: 'en-US', requiresOnDeviceRecognition: true, continuous: mode === 'incoming',
          interimResults: false, volumeChangeEventOptions: { enabled: true, intervalMillis: 45 },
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
        if (!isFinal || handled || AppState.currentState !== 'active') return;
        const original = results[0]?.transcript.trim().replace(/^helux[,\s]+/i, '') ?? '';
        const text = original.toLowerCase().replace(/[.!?]+$/, '');
        if (mode === 'name' && original) {
          handled = true;
          speech.abort();
          command.current({ name: original.replace(/^(my name is|i am|i['’]m)\s+/i, '').replace(/[.!?]+$/, '') });
          return;
        }
        if (mode === 'menu' && /^(text|message)\s+/i.test(original)) {
          handled = true;
          speech.abort();
          command.current({ text: original.replace(/^(text|message)\s+/i, '') });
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
      speech.addListener('error', ({ error }) => {
        canRetry = error === 'no-speech' || error === 'speech-timeout' || error === 'aborted';
      }),
      speech.addListener('end', () => {
        running = false;
        setLevel(0);
        if (handled || disposed) return;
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
