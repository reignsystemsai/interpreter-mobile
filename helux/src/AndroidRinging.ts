import { useEffect } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { CallService, TranslatorCallService, getLocalCallableIdentity } from '@reign/phone-engine';
import { getSupabase, phoneRpc } from '@reign/phone-engine/src/services/supabase';

import phone from '../phone.config';

const incoming = NativeModules.PhoneIncoming as {
  prepareChannel(): Promise<void>;
  updateTelecomCall(callId: string, connected: boolean): void;
  takeTelecomEnd(): Promise<string | null>;
} | undefined;

export function useAndroidRinging() {
  useEffect(() => {
    if (Platform.OS !== 'android' || !incoming) return;
    const native = incoming;
    let mounted = true;
    let registering = false;
    let registeredDevice: string | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;

    function schedule(delay: number) {
      if (!mounted) return;
      if (retry) clearTimeout(retry);
      retry = setTimeout(() => void register(), delay);
    }

    async function register() {
      if (!mounted || registering || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      registering = true;
      try {
        const profile = await getLocalCallableIdentity();
        if (!profile) {
          // A new sign-in can finish before the local calling identity is saved.
          schedule(3000);
          return;
        }
        if (!mounted || registeredDevice === profile.deviceId) return;
        await native.prepareChannel();
        const token = await Notifications.getExpoPushTokenAsync({ projectId: phone.expo.projectId });
        if (!mounted) return;
        const { error } = await phoneRpc('register_push_device', {
          p_device_id: profile.deviceId, p_platform: 'android', p_provider: 'expo', p_token: token.data,
        });
        if (error) throw error;
        registeredDevice = profile.deviceId;
      } catch {
        schedule(30_000);
      } finally {
        registering = false;
      }
    }

    const auth = getSupabase().auth.onAuthStateChange(event => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') schedule(1000);
    });
    const state = AppState.addEventListener('change', status => {
      if (status === 'active') schedule(1000);
    });
    const tokens = Notifications.addPushTokenListener(() => {
      registeredDevice = undefined;
      schedule(1000);
    });
    const controllers = [CallService, TranslatorCallService];
    const subscriptions = controllers.map(controller => controller.subscribe(() => {
      const call = controller.getState();
      if (!call.callId || call.role !== 'recipient') return;
      if (call.status === 'connected') native.updateTelecomCall(call.callId, true);
      if (call.status === 'ended') native.updateTelecomCall(call.callId, false);
    }));
    const telecomActions = setInterval(async () => {
      try {
        const callId = await native.takeTelecomEnd();
        if (callId) await controllers.find(controller => controller.getState().callId === callId)?.endCall();
      } catch {
        // Telecom has already dismissed the system UI.
      }
    }, 1000);
    schedule(0);
    return () => {
      mounted = false;
      if (retry) clearTimeout(retry);
      clearInterval(telecomActions);
      subscriptions.forEach(unsubscribe => unsubscribe());
      auth.data.subscription.unsubscribe();
      state.remove();
      tokens.remove();
    };
  }, []);
}
