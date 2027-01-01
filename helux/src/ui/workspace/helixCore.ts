import { getSupabase } from '@reign/phone-engine/src/services/supabase';
import { randomUUID } from 'expo-crypto';
import { fetch as streamingFetch } from 'expo/fetch';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import type { LiveCall } from '../voice/callWatch';
import type { Plan, SentList } from '../voice/callList';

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

/** This phone isn't one of the owner's phones, so the brain won't answer it. */
export class PhoneNotConnected extends Error {}

/**
 * No sign-on: the phone was registered when Helux was set up, and that registration is what connects it.
 * helux-phone-session recognizes the owner's phones and hands back the session; it then stays on the phone.
 */
let connecting: Promise<string> | undefined;
async function connectPhone(): Promise<string> {
  const { data: { session: phone } } = await getSupabase().auth.getSession();
  if (!phone) throw new Error('Finish setting up Helux on this phone first.');
  const response = await fetch(url + '/functions/v1/helux-phone-session', {
    method: 'POST', headers: { Authorization: `Bearer ${phone.access_token}` },
  });
  const data = await response.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; error?: string };
  if (response.status === 401 || response.status === 403) throw new PhoneNotConnected(data.error || "This phone isn't connected to Helux's brain.");
  if (!response.ok || !data.access_token || !data.refresh_token) throw new Error(data.error || 'Helux could not connect right now.');
  const { error } = await auth!.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  if (error) throw error;
  return data.access_token;
}

async function ownerAuth() {
  if (!auth) throw new Error('Helux could not connect in this build.');
  const { data: { session } } = await auth.getSession();
  if (session) return session.access_token;
  connecting ??= connectPhone().finally(() => { connecting = undefined; });
  return connecting;
}

/** Called when Helux opens so the first question doesn't wait. Failures show when you actually talk to him. */
let warmedAt = 0;
/** Opens the line to his brain while you're still talking, so the answer doesn't wait for a sign-in check. */
export function warmUpHelux() {
  if (Date.now() - warmedAt < 45000) return;
  warmedAt = Date.now();
  void ownerAuth().then(token => fetch(url + '/functions/v1/helux-voice', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: '{"warm":true}' }))
    .catch(() => { warmedAt = 0; });
}

/** Lifestyle 6 stays open for ten minutes after the right code. Kept only in memory, and dropped when Helux locks. */
let lifePass = '', codeOff = false;
export function closeLifestyle() { lifePass = ''; }
export function keepLifestyle(pass: string) { if (lifePass) lifePass = pass; }
/** Open with the code, or the code is switched off on the server. */
export const lifestyleOpen = () => codeOff || Number(lifePass.split('.')[0]) > Date.now();
/** Open because he typed the code, so Helix checks whether he's done. */
export const lifestyleUnlocked = () => !codeOff && Number(lifePass.split('.')[0]) > Date.now();
export async function submitLifeCode(code: string): Promise<{ ok: true } | { ok: false; note: string }> {
  try {
    const token = await ownerAuth();
    const response = await fetch(url + '/functions/v1/helux-voice', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ life_code: code }) });
    const said = await response.json() as { ok?: boolean; pass?: string; left?: number; wait?: number };
    if (said.ok && said.pass) { lifePass = said.pass; return { ok: true }; }
    return { ok: false, note: said.wait ? `Too many tries. Try again in ${said.wait} minute${said.wait === 1 ? '' : 's'}.` : said.left ? `That’s not it. ${said.left} ${said.left === 1 ? 'try' : 'tries'} left.` : 'Check connection' };
  } catch { return { ok: false, note: 'Check connection' }; }
}

/** Lifestyle 6 needs the 4-digit code again. */
export class LifestyleLocked extends Error {}
/** The training screen's entries and photos on Lifestyle 6. Each answer keeps the code's pass fresh while he's in it. */
export async function fitnessCall<T = unknown>(body: Record<string, unknown>): Promise<T> {
  const stop = new AbortController(), limit = setTimeout(() => stop.abort(), 30000);
  try {
    const token = await ownerAuth();
    const response = await fetch(url + '/functions/v1/helux-fitness', { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ ...body, life_pass: lifePass || undefined }) });
    const said = await response.json().catch(() => ({})) as { pass?: string; locked?: boolean };
    if (said.pass) keepLifestyle(said.pass);
    if (said.locked) throw new LifestyleLocked('code');
    if (!response.ok) throw new Error('Check connection');
    return said as T;
  } finally { clearTimeout(limit); }
}

/** Is the Face ID lock switched on? undefined when the server can't be reached. */
export async function lockSwitch(): Promise<boolean | undefined> {
  const stop = new AbortController(), limit = setTimeout(() => stop.abort(), 7000);
  try {
    const token = await ownerAuth();
    const response = await fetch(url + '/functions/v1/helux-voice', { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: '{"warm":true}' });
    const all = response.ok ? await response.json() as { lock?: boolean; code?: boolean } : {};
    if (typeof all.code === 'boolean') codeOff = !all.code;
    const said = all.lock;
    return typeof said === 'boolean' ? said : undefined;
  } catch { return undefined; } finally { clearTimeout(limit); }
}

export async function signOutOfHelixCore() {
  if (!auth) return;
  const { error } = await auth.signOut({ scope: 'local' });
  if (error) throw error;
}

async function coreRequest(body: Record<string, unknown>, token: string) {
  const response = await fetch(url + '/functions/v1/helix-core', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (response.status === 401 || response.status === 403) {
    throw new PhoneNotConnected("This phone isn't connected to Helux's brain.");
  }
  if (!response.ok) throw new Error('Check connection');
  return response;
}

export async function sendPlainText(to: string, body: string) {
  if (!/^\+1\d{10}$/.test(to)) throw new Error('Texts only go to US numbers.');
  if (body.length > 900) throw new Error('SMS must be 900 characters or fewer.');
  // The composer invokes this only after the user sees and confirms the exact recipient and message.
  await lists({ action: 'text', to, message: body });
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
  if (response.status === 401 || response.status === 403) throw new PhoneNotConnected("This phone isn't connected to Helux's brain.");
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
export async function askHelixWorld(question: string, state: unknown, location?: { lat: number; lon: number; near?: string }, audio?: string): Promise<WorldReply> {
  const token = await ownerAuth();
  const local_time = new Date().toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  // Helux's own brain (Claude, read-only: web search only).
  const response = await fetch(url + '/functions/v1/helux-brain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: question, state, location, local_time, audio }),
  });
  if (response.status === 401 || response.status === 403) throw new PhoneNotConnected("This phone isn't connected to Helux's brain.");
  if (!response.ok) {
    const why = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(`${why.error || 'Helux could not look that up right now.'} (${response.status})`);
  }
  const data = await response.json() as { speech?: string; cards?: PlaceCard[]; state?: unknown; heard?: string };
  const cards = (data.cards ?? []).filter(c => c && c.title).slice(0, 4);
  return { speech: data.speech || (cards.length ? 'Here’s what I found.' : 'I couldn’t find that.'), cards, state: data.state ?? state, heard: (data as { heard?: string }).heard };
}

/** One call, text or email he has prepared. Nothing goes out until Doug says yes. */
export type Order = { kind: 'call' | 'connect' | 'text' | 'email' | 'list'; name: string; phone: string; email: string; message: string; list?: Plan; /** He told Helix to send it, so it goes without another yes. */ go?: boolean };
type Found = { name: string; group: string; phone: string }[];
export type VoiceInput = { audio: string } | { text: string } | { resume: unknown; contacts: Found; groups: Found[]; personal?: boolean };
type VoiceLine = { t: 'heard'; text: string } | { t: 'order'; order: Order } | { t: 'contacts'; query: string; queries?: string[]; resume: unknown } | { t: 'lists_changed' } | { t: 'say'; text: string; audio: string } | { t: 'error'; error: string }
  | { t: 'ignored' } | { t: 'verify' } | { t: 'code' }
  | { t: 'done'; speech: string; cards: PlaceCard[]; state: unknown; /** This answer was about Lifestyle 6 or a personal contact. */ life?: boolean; life_pass?: string };

/**
 * Talking to Helux: sends what you said and hands back each line the moment it's ready, so he starts speaking while the
 * rest of the answer is still being worked out. Return false from `onLine` to hang up.
 */
export async function talkToHelux(input: VoiceInput, state: unknown, location: { lat: number; lon: number; near?: string } | undefined,
  ownerHere: boolean, onLine: (line: VoiceLine) => boolean): Promise<void> {
  const token = await ownerAuth();
  const local_time = new Date().toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const hangUp = new AbortController();
  const limit = setTimeout(() => hangUp.abort(), 75000);
  try {
    const response = await streamingFetch(url + '/functions/v1/helux-voice', {
      method: 'POST', signal: hangUp.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...input, state, location, local_time, lists: true, scripts: true, lock: true, owner_here: ownerHere, code_lock: true, life_pass: lifePass || undefined, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
    if (response.status === 401 || response.status === 403) throw new PhoneNotConnected("This phone isn't connected to Helux's brain.");
    if (!response.ok || !response.body) throw new Error('Check connection');
    const reader = response.body.getReader();
    let text = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      // The server sends plain ASCII, so bytes turn straight into letters.
      for (let i = 0; i < value.length; i += 4096) text += String.fromCharCode(...value.subarray(i, i + 4096));
      let end: number;
      while ((end = text.indexOf('\n')) >= 0) {
        const line = text.slice(0, end); text = text.slice(end + 1);
        if (line && !onLine(JSON.parse(line) as VoiceLine)) { hangUp.abort(); return; }
      }
    }
  } finally { clearTimeout(limit); }
}

/** Calls and texts that go out together, now or at a set time. The server sends them, so this phone can be off. */
async function lists<T>(body: Record<string, unknown>): Promise<T> {
  const token = await ownerAuth(), stop = new AbortController(), limit = setTimeout(() => stop.abort(), 30000);
  try {
    const response = await fetch(url + '/functions/v1/helix-lists', { method: 'POST', signal: stop.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new Error(data.error || 'Your lists are unavailable right now.');
    return data;
  } finally { clearTimeout(limit); }
}
export async function saveList(id: string, plan: Plan) { return (await lists<{ list: SentList }>({ action: 'create', list: { ...plan, id } })).list; }
export async function currentLists() { return (await lists<{ lists: SentList[] }>({ action: 'current' })).lists; }
export async function stopList(id: string, items?: string[]) { return (await lists<{ list: SentList }>(items ? { action: 'remove', list_id: id, item_ids: items } : { action: 'cancel', list_id: id })).list; }
export async function listSeen(id: string) { await lists({ action: 'seen', list_id: id }); }

export type DaisyReply = { answer: string; draftId?: string; draftKind?: string; callId?: string };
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
  if (response.status === 401 || response.status === 403) throw new PhoneNotConnected("This phone isn't connected to Helux's brain.");
  const data = await response.json().catch(() => ({})) as { answer?: string; error?: string; action_drafts?: { id: string; kind: string; status: string }[] };
  if (!response.ok) throw new Error(data.error || 'Daisy is unavailable right now.');
  const draft = (data.action_drafts ?? []).find(d => d.status === 'draft');
  const placed = (data.action_drafts ?? []).find(d => d.kind === 'call' && d.status === 'submitted');
  return { answer: data.answer || 'Daisy has it.', draftId: draft?.id, draftKind: draft?.kind, callId: placed?.id };
}
async function daisyCall<T>(action: 'call_live' | 'action_details', actionId: string): Promise<T> {
  const token = await ownerAuth(), stop = new AbortController(), limit = setTimeout(() => stop.abort(), 9000);
  try {
    const response = await fetch(url + '/functions/v1/manager-daisy', { method: 'POST', signal: stop.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, action_id: actionId }) });
    if (!response.ok) throw new Error(`Daisy's call could not be read. (${response.status})`);
    return await response.json() as T;
  } finally { clearTimeout(limit); }
}
/** One of Daisy's calls as it happens: status and every word so far. */
export async function watchCall(actionId: string) { return (await daisyCall<{ call: LiveCall }>('call_live', actionId)).call; }
/** What came out of a finished call, once Daisy has written it up. */
export async function callSummary(actionId: string): Promise<string | undefined> {
  const { action } = await daisyCall<{ action?: { result?: { summary?: string } } }>('action_details', actionId);
  const summary = action?.result?.summary?.trim();
  return summary && summary !== 'Call queued' ? summary : undefined;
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
