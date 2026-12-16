import { normalizePhone, type CallingProfile } from '@reign/phone-engine';
import { getSupabase, phoneRpc } from '@reign/phone-engine/src/services/supabase';
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import phone from '../../../phone.config';

type Registration = Pick<CallingProfile, 'firstName' | 'lastName' | 'email'> & { phone: string };

async function installationCredentials() {
  const key = `phone.${phone.appId}.installation`;
  const saved = await SecureStore.getItemAsync(key);
  if (saved) return JSON.parse(saved) as { installationId: string; password: string };
  const credentials = {
    installationId: randomUUID(),
    password: (randomUUID() + randomUUID()).replaceAll('-', ''),
  };
  await SecureStore.setItemAsync(key, JSON.stringify(credentials));
  return credentials;
}

// Same no-SMS session and device registration used by helux/app. The review branch
// still vendors an engine that predates registerPhone, so this adapter stays in Helux.
export async function registerHeluxPhone(input: Registration): Promise<CallingProfile> {
  const phoneE164 = normalizePhone(input.phone);
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const email = input.email.trim().toLowerCase();
  if (!firstName || !lastName || !/^\S+@\S+\.\S+$/.test(email)) {
    throw new Error('Enter your first name, last name and a valid email.');
  }

  const auth = getSupabase().auth;
  const session = await auth.getSession();
  if (session.error) throw session.error;
  let user = session.data.session?.user;
  if (!user) {
    const url = new URL(`${phone.apiBaseUrl.replace(/\/+$/, '')}/api/phone/v1/pilot-sessions`);
    url.searchParams.set('appId', phone.appId);
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Phone-App-Id': phone.appId },
      body: JSON.stringify({ ...await installationCredentials(), email, phone: phoneE164 }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || typeof data?.accessToken !== 'string' || typeof data?.refreshToken !== 'string') {
      throw new Error(typeof data?.error === 'string' ? data.error : 'Unable to start registration.');
    }
    const result = await auth.setSession({ access_token: data.accessToken, refresh_token: data.refreshToken });
    if (result.error || !result.data.user) throw result.error ?? new Error('Unable to start registration.');
    user = result.data.user;
  }

  const { data, error } = await phoneRpc('register_calling_profile', {
    p_email: email, p_first_name: firstName, p_last_name: lastName, p_phone_e164: phoneE164,
  });
  if (error || typeof data?.device_id !== 'string' || data.app_id !== phone.appId) {
    throw new Error(error?.message || 'Unable to save the phone profile.');
  }
  const profile = {
    appId: phone.appId, userId: user.id, deviceId: data.device_id,
    displayName: `${firstName} ${lastName}`, firstName, lastName, email, phoneE164,
  };
  await SecureStore.setItemAsync(`phone.${phone.appId}.profile`, JSON.stringify(profile));
  return profile;
}

export async function signOutHelux() {
  const { error } = await getSupabase().auth.signOut({ scope: 'local' });
  if (error) throw error;
  await SecureStore.deleteItemAsync(`phone.${phone.appId}.profile`);
}
