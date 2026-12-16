import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { CallService } from './features/calling/CallService';
import { ClassicTranslationSwitch } from './features/calling/ClassicTranslationSwitch';
import type { CallingProfile } from './features/calling/CallableIdentity';
import { TranslatorCallService } from './features/calling/TranslatorCallService';
import { getRecentCalls, loadRecentCalls, subscribeRecentCalls } from './features/phone/PhoneActivityStore';
import { dismissNativeCall, listenForIncomingCallPush, releaseNativeCallLockScreen } from './services/notifications';
import { getSupabase } from './services/supabase';

const subscribeClassic = (listener: () => void) => CallService.subscribe(listener);
const subscribeTranslator = (listener: () => void) => TranslatorCallService.subscribe(listener);
const classicSnapshot = () => CallService.getState();
const translatorSnapshot = () => TranslatorCallService.getState();

export function usePhoneCalls(profile: CallingProfile | null, onError: (error: unknown) => void) {
  const classic = useSyncExternalStore(subscribeClassic, classicSnapshot);
  const translator = useSyncExternalStore(subscribeTranslator, translatorSnapshot);
  const switchStage = useSyncExternalStore(ClassicTranslationSwitch.subscribe, ClassicTranslationSwitch.getStage);
  const switchNotice = useSyncExternalStore(ClassicTranslationSwitch.subscribe, ClassicTranslationSwitch.getNotice);
  const room = CallService.getTranslationHandoffRoom(classic.callId);
  const callId = classic.callId;

  useEffect(() => {
    loadRecentCalls(profile?.userId);
    if (!profile) return;
    const auth = getSupabase().auth;
    const refresh = (state: string) => {
      if (state === 'active') void auth.startAutoRefresh();
      else void auth.stopAutoRefresh();
    };
    refresh(AppState.currentState);
    const appState = AppState.addEventListener('change', refresh);
    const stopClassic = CallService.startPolling(() => TranslatorCallService.getState().status !== 'idle');
    const stopTranslator = TranslatorCallService.startPolling(
      () => ClassicTranslationSwitch.isPreparing() || CallService.getState().status !== 'idle',
    );
    const stopPush = listenForIncomingCallPush(onError);
    return () => {
      appState.remove();
      void auth.stopAutoRefresh();
      stopClassic();
      stopTranslator();
      stopPush();
    };
  }, [profile?.userId, profile?.deviceId, onError]);

  useEffect(() => {
    if (room && callId) return ClassicTranslationSwitch.bind(room, callId);
  }, [room, callId]);
  useEffect(() => {
    for (const state of [classic, translator]) {
      if (state.callId && state.role === 'recipient' && state.status !== 'ringing') dismissNativeCall(state.callId);
      if (state.status === 'ended') releaseNativeCallLockScreen();
    }
  }, [classic.callId, classic.status, translator.callId, translator.status]);
  return { classic, translator, switchStage, switchNotice };
}

export function useCallHistory() {
  return useSyncExternalStore(subscribeRecentCalls, getRecentCalls);
}

export const DIAL_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#', '+'] as const;

export function useKeypad() {
  const [number, setNumber] = useState('');
  return {
    number,
    setNumber,
    pressKey: (key: typeof DIAL_KEYS[number]) => setNumber((previous) => previous + key),
    backspace: () => setNumber((previous) => previous.slice(0, -1)),
  };
}
