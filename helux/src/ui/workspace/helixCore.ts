import { randomUUID } from 'expo-crypto';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

const url = process.env.EXPO_PUBLIC_HELIX_SUPABASE_URL || 'https://fklchtsxahepzfzgcqdp.supabase.co';
// Publishable (public) key — safe in the app; fallback so Android builds (production env) have it too.
const publicKey = process.env.EXPO_PUBLIC_HELIX_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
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

/** True once the owner has signed in on this phone (Helux's brain and voice both need it). */
export async function ownerSignedIn() {
  try { await ownerAuth(); return true; } catch (problem) { return !(problem instanceof OwnerSessionRequired); }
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
export type CrmCustomer = { id: string; name: string; phone: string; ready: boolean; groups?: Record<string, boolean | null> };
export async function fetchPrephubCustomers(): Promise<CrmCustomer[]> {
  try {
    const token = await ownerAuth();
    const response = await fetch(url + '/functions/v1/helux-crm', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'customers' }),
    });
    if (!response.ok) return [];
    return ((await response.json()) as { customers?: CrmCustomer[] }).customers ?? [];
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
export type WorldReply = { speech: string; cards: PlaceCard[]; state: unknown; heard?: string };

/**
 * Anything you'd ask Google or ChatGPT — restaurants, mechanics, hairstylists, directions, hours, weather, news.
 * Goes to Helix Core's brain (live web search + Google Maps links, same brain Speak Telly used). It keeps the
 * conversation in `state`, so "only four stars and up" or "directions to the first one" follow on naturally.
 */
export async function askHelixWorld(question: string, state: unknown, location?: { lat: number; lon: number }, audio?: string): Promise<WorldReply> {
  const token = await ownerAuth();
  const local_time = new Date().toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  // Helux's own brain (Claude, read-only: web search only).
  const response = await fetch(url + '/functions/v1/helux-brain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: question, state, location, local_time, audio }),
  });
  if (response.status === 401 || response.status === 403) throw new OwnerSessionRequired('Sign in to Helix Core so Helux can look things up.');
  if (!response.ok) {
    const why = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(`${why.error || 'Helux could not look that up right now.'} (${response.status})`);
  }
  const data = await response.json() as { speech?: string; cards?: PlaceCard[]; state?: unknown; heard?: string };
  const cards = (data.cards ?? []).filter(c => c && c.title).slice(0, 4);
  return { speech: data.speech || (cards.length ? 'Here’s what I found.' : 'I couldn’t find that.'), cards, state: data.state ?? state, heard: (data as { heard?: string }).heard };
}

export type DaisyReply = { answer: string; draftId?: string; draftKind?: string };
/**
 * "Helux, have Daisy call / email Maria" — the order goes to Daisy in PREPHUB (manager-daisy), with Doug's owner
 * sign-in. Daisy's own rules apply (contact hours, do-not-call, script review). A call she can place goes out;
 * an email comes back as a draft that waits for Doug's "send it".
 */
export async function orderDaisy(question: string, conversationId: string): Promise<DaisyReply> {
  const token = await ownerAuth();
  const response = await fetch(url + '/functions/v1/manager-daisy', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'report', question, request_id: randomUUID(), conversation_id: conversationId }),
  });
  if (response.status === 401 || response.status === 403) throw new OwnerSessionRequired('Sign in to Helix Core so Helux can reach Daisy.');
  const data = await response.json().catch(() => ({})) as { answer?: string; error?: string; action_drafts?: { id: string; kind: string; status: string }[] };
  if (!response.ok) throw new Error(data.error || 'Daisy is unavailable right now.');
  const draft = (data.action_drafts ?? []).find(d => d.status === 'draft');
  return { answer: data.answer || 'Daisy has it.', draftId: draft?.id, draftKind: draft?.kind };
}
/** Doug's "send it" / "go ahead" for a draft Daisy prepared. */
export async function approveDaisy(actionId: string): Promise<string> {
  const token = await ownerAuth();
  const response = await fetch(url + '/functions/v1/manager-daisy', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'execute_action', action_id: actionId }),
  });
  const data = await response.json().catch(() => ({})) as { ok?: boolean; error?: string; reason?: string };
  if (!response.ok || data.ok === false) return data.error || data.reason || "Daisy couldn't send that one. Check it in the Manager.";
  return 'Done. Daisy sent it.';
}

/** For the AI-assisted call listener: the Helux brain's address and a fresh owner sign-in. */
export const heluxCrmUrl = url + '/functions/v1/helux-crm';
export async function ownerToken() { return ownerAuth(); }
/** Emails call notes (and the PDF) to the owner's email. */
export async function emailCallNotes(subject: string, html: string, pdf: string, filename: string) {
  const token = await ownerAuth();
  const response = await fetch(heluxCrmUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'call_email', subject, html, pdf, filename }) });
  const data = await response.json().catch(() => ({})) as { ok?: boolean; to?: string };
  return data.ok ? data.to ?? 'your email' : null;
}
