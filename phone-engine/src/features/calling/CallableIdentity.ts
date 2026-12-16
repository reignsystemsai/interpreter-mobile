import { parsePhoneNumberFromString } from 'libphonenumber-js';
import * as SecureStore from 'expo-secure-store';

import { getPhoneConfiguration } from '../../config/runtime';
import { getSupabase, phoneRpc } from '../../services/supabase';

export type CallingProfile = {
  appId: string;
  userId: string;
  deviceId: string;
  displayName: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneE164: string;
};

function profileKey() {
  return `phone.${getPhoneConfiguration().appId}.profile`;
}

export function normalizePhone(phone: string) {
  const parsed = parsePhoneNumberFromString(phone);
  if (!parsed || !parsed.isValid()) throw new Error('Enter a valid phone number with country code.');
  return parsed.number;
}

export async function getLocalCallableIdentity(): Promise<CallingProfile | null> {
  const json = await SecureStore.getItemAsync(profileKey());
  if (!json) return null;
  try {
    const profile = JSON.parse(json) as CallingProfile;
    const { data: { session } } = await getSupabase().auth.getSession();
    return session && profile.userId === session.user.id && profile.appId === getPhoneConfiguration().appId
      ? profile : null;
  } catch {
    return null;
  }
}

export async function requestPhoneRegistrationCode(phone: string) {
  const phoneE164 = normalizePhone(phone);
  const { error } = await getSupabase().auth.signInWithOtp({ phone: phoneE164 });
  if (error) throw error;
}

export async function confirmPhoneRegistration(input: {
  firstName: string; lastName: string; phone: string; email: string; code: string;
}): Promise<CallingProfile> {
  const phoneE164 = normalizePhone(input.phone);
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const email = input.email.trim().toLowerCase();
  if (!firstName || !lastName || !/^\S+@\S+\.\S+$/.test(email)) {
    throw new Error('Enter your first name, last name and a valid email.');
  }
  const auth = getSupabase().auth;
  const current = (await auth.getSession()).data.session?.user;
  const verifiedPhone = current?.phone ? `+${current.phone.replace(/^\+/, '')}` : null;
  let user = verifiedPhone === phoneE164 ? current : undefined;
  if (!user) {
    const { data, error } = await auth.verifyOtp({ phone: phoneE164, token: input.code.trim(), type: 'sms' });
    if (error || !data.user) throw error ?? new Error('Unable to verify this number.');
    user = data.user;
  }
  const { data, error } = await phoneRpc('register_calling_profile', {
    p_email: email,
    p_first_name: firstName,
    p_last_name: lastName,
    p_phone_e164: phoneE164,
  });
  const appId = getPhoneConfiguration().appId;
  if (error || typeof data?.device_id !== 'string' || data.app_id !== appId) {
    throw new Error(error?.message || 'Unable to save the phone profile.');
  }
  const profile: CallingProfile = {
    appId, userId: user.id, deviceId: data.device_id,
    displayName: `${firstName} ${lastName}`, firstName, lastName, email, phoneE164,
  };
  await SecureStore.setItemAsync(profileKey(), JSON.stringify(profile));
  return profile;
}

export async function ensureCallableIdentity() {
  const identity = await getLocalCallableIdentity();
  if (!identity) throw new Error('Verify your phone number first.');
  return identity;
}
