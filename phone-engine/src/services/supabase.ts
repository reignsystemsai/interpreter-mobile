import * as SecureStore from 'expo-secure-store';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { getPhoneConfiguration } from '../config/runtime';

let client: SupabaseClient | undefined;

export function getSupabase() {
  if (client) return client;
  const { appId, supabaseUrl, supabasePublishableKey } = getPhoneConfiguration();
  if (!supabaseUrl || !supabasePublishableKey) throw new Error('The shared phone backend is not configured.');
  client = createClient(supabaseUrl, supabasePublishableKey, {
    global: { headers: { 'X-Phone-App-Id': appId } },
    auth: {
      storageKey: `phone.${appId}.session`,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      persistSession: true,
      storage: {
        getItem: SecureStore.getItemAsync,
        removeItem: SecureStore.deleteItemAsync,
        setItem: SecureStore.setItemAsync,
      },
    },
  });
  return client;
}

export function phoneRpc(name: string, parameters: Record<string, unknown>) {
  return getSupabase().rpc(`phone_${name}`, {
    ...parameters,
    p_app_id: getPhoneConfiguration().appId,
  });
}

export function scopedCalls() {
  return getSupabase().from('app_calls')
    .select('app_id, id, caller_device_id, recipient_device_id, status, media_kind')
    .eq('app_id', getPhoneConfiguration().appId);
}
