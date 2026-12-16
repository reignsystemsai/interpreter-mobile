import { useEffect } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getLocalCallableIdentity } from '@reign/phone-engine';
import { getSupabase, phoneRpc } from '@reign/phone-engine/src/services/supabase';

import phone from '../phone.config';

const incoming = NativeModules.PhoneIncoming as { prepareChannel(): Promise<void> } | undefined;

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
    schedule(0);
    return () => {
      mounted = false;
      if (retry) clearTimeout(retry);
      auth.data.subscription.unsubscribe();
      state.remove();
      tokens.remove();
    };
  }, []);
}
