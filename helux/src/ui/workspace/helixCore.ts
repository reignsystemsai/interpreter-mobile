import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

const url = process.env.EXPO_PUBLIC_HELIX_SUPABASE_URL || 'https://fklchtsxahepzfzgcqdp.supabase.co';
const publicKey = process.env.EXPO_PUBLIC_HELIX_SUPABASE_PUBLISHABLE_KEY;
const key = publicKey?.startsWith('sb_publishable_') ? publicKey : undefined;

const auth = key ? createClient(url, key, {
  auth: {
    storageKey: 'helux.helix-core.owner-session',
    storage: { getItem: SecureStore.getItemAsync, setItem: SecureStore.setItemAsync, removeItem: SecureStore.deleteItemAsync },
    autoRefreshToken: false,
    persistSession: true,
    detectSessionInUrl: false,
  },
}).auth : undefined;

export const plainTextConfigured = Boolean(auth);

export class OwnerSessionRequired extends Error {}

async function ownerAuth() {
  if (!auth) throw new Error('Helix Core sign-in is unavailable in this build.');
  const { data: { session } } = await auth.getSession();
  if (!session) throw new OwnerSessionRequired('Sign in to Helix Core to send an SMS.');
  return session.access_token;
}

export async function signInToHelixCore(email: string, password: string) {
  if (!auth) throw new Error('Helix Core sign-in is unavailable in this build.');
  const { error } = await auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error('Helix Core could not sign you in. Check your owner account email and password.');
}

export async function signOutOfHelixCore() {
  if (!auth) return;
  const { error } = await auth.signOut({ scope: 'local' });
  if (error) throw error;
}

type SmsRequest = { to: string; body: string };
type SmsReply = { state?: { sms?: SmsRequest | null }; speech?: string };

async function coreRequest(body: Record<string, unknown>, token: string) {
  const response = await fetch(url + '/functions/v1/helix-core', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (response.status === 401 || response.status === 403) {
    throw new OwnerSessionRequired('An approved Helix Core owner account is required for SMS.');
  }
  if (!response.ok) throw new Error('Helix Core could not complete the request.');
  return response;
}

export async function sendPlainText(to: string, body: string) {
  if (!/^\+1\d{10}$/.test(to)) throw new Error('Helix Core currently sends SMS to North American numbers.');
  if (body.length > 900) throw new Error('SMS must be 900 characters or fewer.');
  const token = await ownerAuth();
  const prepared = await (await coreRequest({ action: 'text_prepare', to, message: body, state: {} }, token)).json() as SmsReply;
  if (prepared.state?.sms?.to !== to || prepared.state.sms.body !== body) {
    throw new Error(prepared.speech || 'Helix Core did not prepare this message.');
  }
  // The composer invokes this only after the user sees and confirms the exact recipient and message.
  const sent = await (await coreRequest({
    action: 'turn', text: 'confirmed', confidence: 1, in_window: true, state: prepared.state,
  }, token)).json() as SmsReply;
  if (sent.speech !== 'Sent, sir.') throw new Error(sent.speech || 'Helix Core did not confirm delivery.');
}

export async function fetchHeluxVoice(text: string) {
  const token = await ownerAuth();
  return coreRequest({ action: 'speak', text }, token);
}

export type CrmReply = { speech: string; context: string[]; dial: { id: string; name: string; phone: string }[]; read: string };

/** Ask Helux's business brain about PREPHUB (leads, Daisy's calls, transcripts, call lists). Owner only. */
export async function askHeluxCrm(question: string, context: string[], history: { role: 'doug' | 'helux'; text: string }[]): Promise<CrmReply> {
  const token = await ownerAuth();
  const response = await fetch(url + '/functions/v1/helux-crm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question, context, history }),
  });
  if (response.status === 401 || response.status === 403) throw new OwnerSessionRequired('Sign in to Helix Core so Helux can reach PREPHUB.');
  if (!response.ok) throw new Error('PREPHUB is unavailable right now.');
  const data = await response.json() as Partial<CrmReply>;
  return { speech: data.speech || 'Done.', context: data.context ?? [], dial: data.dial ?? [], read: data.read ?? '' };
}

/** PREPHUB customers (leads with a phone) for Contacts → Customers. Owner only; empty if not signed in. */
export async function fetchPrephubCustomers(): Promise<{ id: string; name: string; phone: string; ready: boolean }[]> {
  try {
    const token = await ownerAuth();
    const response = await fetch(url + '/functions/v1/helux-crm', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'customers' }),
    });
    if (!response.ok) return [];
    return ((await response.json()) as { customers?: { id: string; name: string; phone: string; ready: boolean }[] }).customers ?? [];
  } catch { return []; }
}

/** Magic Compose ('magic') or Translate ('translate:Spanish') for a text draft. Returns the draft unchanged on failure. */
export async function rewriteText(text: string, mode: string): Promise<string> {
  try {
    const token = await ownerAuth();
    const response = await fetch(url + '/functions/v1/helux-crm', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'rewrite', text, mode }),
    });
    if (!response.ok) return text;
    return ((await response.json()) as { text?: string }).text || text;
  } catch { return text; }
}

/** "Helux, help me respond": three reply drafts for this conversation (Me/Them lines). */
export async function suggestReplies(conversation: string, avoid: string[], guide = ''): Promise<string[]> {
  if (guide.trim()) conversation += `\n\n[How Me wants to come across / what to say: ${guide.trim()}]`;
  try {
    const token = await ownerAuth();
    const response = await fetch(url + '/functions/v1/helux-crm', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'suggest', conversation, avoid }),
    });
    if (!response.ok) return [];
    return ((await response.json()) as { drafts?: string[] }).drafts ?? [];
  } catch { return []; }
}

export type PlaceCard = { title: string; details: string[]; place: string; url: string };
export type WorldReply = { speech: string; cards: PlaceCard[]; state: unknown };

/**
 * Anything you'd ask Google or ChatGPT — restaurants, mechanics, hairstylists, directions, hours, weather, news.
 * Goes to Helix Core's brain (live web search + Google Maps links, same brain Speak Telly used). It keeps the
 * conversation in `state`, so "only four stars and up" or "directions to the first one" follow on naturally.
 */
export async function askHelixWorld(question: string, state: unknown, location?: { lat: number; lon: number }): Promise<WorldReply> {
  const token = await ownerAuth();
  const local_time = new Date().toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const response = await fetch(url + '/functions/v1/helix-core', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'ask', text: question, state, location, local_time }),
  });
  if (response.status === 401 || response.status === 403) throw new OwnerSessionRequired('Sign in to Helix Core so Helux can look things up.');
  if (!response.ok) throw new Error('Helux could not look that up right now.');
  const data = await response.json() as { speech?: string; cards?: PlaceCard[]; state?: unknown };
  const cards = (data.cards ?? []).filter(c => c && c.title).slice(0, 4);
  return { speech: data.speech || (cards.length ? 'Here’s what I found.' : 'I couldn’t find that.'), cards, state: data.state ?? state };
}
