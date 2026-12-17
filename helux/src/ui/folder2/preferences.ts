import { CALL_LANGUAGES, type CallingProfile } from '@reign/phone-engine';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import type { CallDetail, Preferences } from './PhoneTabs';

const defaults: Preferences = {
  color: 'blue', openingSound: true, haptics: true, voiceCommands: true, voiceAsked: false, preferredName: '', language: 'Spanish', toured: false, timeZone: 'auto', hour24: false, glanceHidden: false, contactsLocked: false, aiCalls: false,
};

function preferenceFile() {
  return new File(Paths.document, 'helux-appearance.json');
}

function write(file: File, data: unknown) {
  if (!file.exists) file.create();
  file.write(JSON.stringify(data));
}

export function loadPreferences(): Preferences {
  try {
    const value = JSON.parse(preferenceFile().textSync()) as Partial<Preferences>;
    return {
      color: value.color === 'red' ? 'red' : defaults.color,
      openingSound: typeof value.openingSound === 'boolean' ? value.openingSound : defaults.openingSound,
      haptics: typeof value.haptics === 'boolean' ? value.haptics : defaults.haptics,
      voiceCommands: typeof value.voiceCommands === 'boolean' ? value.voiceCommands : defaults.voiceCommands,
      voiceAsked: value.voiceAsked === true,
      language: value.language && CALL_LANGUAGES.includes(value.language) ? value.language : defaults.language,
      preferredName: '',
      toured: value.toured === true,
      timeZone: typeof value.timeZone === 'string' ? value.timeZone : defaults.timeZone,
      hour24: value.hour24 === true,
      glanceHidden: value.glanceHidden === true,
      contactsLocked: value.contactsLocked === true,
      aiCalls: value.aiCalls === true,
    };
  } catch {
    return defaults;
  }
}

export function savePreferences({ preferredName: _preferredName, ...value }: Preferences) {
  write(preferenceFile(), value);
}

const nicknameKey = (profile: CallingProfile) => `helux.${profile.userId}.preferred-name`;
export const readNickname = (profile: CallingProfile) => SecureStore.getItemAsync(nicknameKey(profile));
export const saveNickname = (profile: CallingProfile, name: string) =>
  name ? SecureStore.setItemAsync(nicknameKey(profile), name) : SecureStore.deleteItemAsync(nicknameKey(profile));

function historyFile(profile: CallingProfile) {
  return new File(Paths.document, `helux-call-detail-${profile.userId}.json`);
}

export function loadDetails(profile: CallingProfile): Record<string, CallDetail> {
  try {
    const data = JSON.parse(historyFile(profile).textSync());
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

export function saveDetails(profile: CallingProfile, details: Record<string, CallDetail>) {
  write(historyFile(profile), details);
}

