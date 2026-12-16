import { File, Paths } from 'expo-file-system';

/** Per-conversation settings kept on the phone: starred, theme, archived, blocked, spam, notes, regular-SMS log. */
export type LocalMessage = { id: string; body: string; at: string; mine: boolean; kind?: 'sms' };
export type ThreadPrefs = {
  starred: string[]; theme?: string; archived?: boolean; blocked?: boolean; spam?: boolean; deletedBefore?: string;
  notes: string[]; sms: LocalMessage[]; scheduled: { id: string; body: string; at: string }[];
  /** Disappearing messages: hours a message stays on this phone (off when unset). */
  disappearHours?: number;
  /** Disappearing-mode messages already shown and gone from this phone (ids only). */
  gone?: string[];
  /** Newest message time seen with this conversation open (for Unread). */
  lastSeen?: string;
};
type Store = Record<string, ThreadPrefs>;
const file = () => new File(Paths.document, 'helux-threads.json');
const blank = (): ThreadPrefs => ({ starred: [], notes: [], sms: [], scheduled: [] });

function read(): Store {
  try { const f = file(); return f.exists ? JSON.parse(f.textSync()) as Store : {}; } catch { return {}; }
}
function write(store: Store) { const f = file(); if (!f.exists) f.create(); f.write(JSON.stringify(store)); }

export const threadKey = (phone: string) => phone.replace(/\D/g, '').slice(-10);
export function loadThread(phone: string): ThreadPrefs { return { ...blank(), ...read()[threadKey(phone)] }; }
export function saveThread(phone: string, prefs: ThreadPrefs) { const s = read(); s[threadKey(phone)] = prefs; write(s); }
export function allThreads(): Store { return read(); }
