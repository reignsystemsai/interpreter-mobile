import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { ExpoSpeechRecognitionModule as Speech } from 'expo-speech-recognition';

type Command = 'answer' | 'decline' | 'recents' | 'keypad' | 'settings';

function speechModule(): typeof Speech | undefined {
  if (!requireOptionalNativeModule('ExpoSpeechRecognition')) return;
  return (require('expo-speech-recognition') as typeof import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
}

export async function enableVoiceCommands() {
  const speech = speechModule();
  if (!speech?.supportsOnDeviceRecognition()) throw new Error('On-device speech recognition is unavailable.');
  if (!(await speech.requestPermissionsAsync()).granted) throw new Error('Allow speech recognition and microphone access in device Settings.');
}

export function useVoiceCommands(mode: 'incoming' | 'menu' | null, onCommand: (command: Command) => void, onEnd: () => void) {
  const [level, setLevel] = useState(false);
  const command = useRef(onCommand);
  const end = useRef(onEnd);
  command.current = onCommand;
  end.current = onEnd;

  useEffect(() => {
    if (!mode) { setLevel(false); return; }
    const speech = speechModule();
    if (!speech?.supportsOnDeviceRecognition()) {
      if (mode === 'menu') end.current();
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
          if (!disposed && mode === 'menu') end.current();
          return;
        }
        running = true;
        speech.start({
          lang: 'en-US', requiresOnDeviceRecognition: true, continuous: mode === 'incoming',
          interimResults: false, volumeChangeEventOptions: { enabled: true, intervalMillis: 90 },
        });
      } catch {
        running = false;
        if (!disposed && mode === 'menu') end.current();
      } finally {
        starting = false;
      }
    };
    const subscriptions = [
      speech.addListener('result', ({ isFinal, results }) => {
        if (!isFinal || handled || AppState.currentState !== 'active') return;
        const text = results[0]?.transcript.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/^helux\s+/, '');
        if (mode === 'incoming' ? text === 'answer' || text === 'decline'
          : text === 'recents' || text === 'keypad' || text === 'settings') {
          handled = true;
          speech.abort();
          command.current(text as Command);
        }
      }),
      speech.addListener('volumechange', ({ value }) => setLevel(value > 2)),
      speech.addListener('error', ({ error }) => {
        canRetry = error === 'no-speech' || error === 'speech-timeout' || error === 'aborted';
      }),
      speech.addListener('end', () => {
        running = false;
        setLevel(false);
        if (handled || disposed) return;
        if (mode === 'menu') end.current();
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
