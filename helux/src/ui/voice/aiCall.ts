import { phoneRpc } from '@reign/phone-engine/src/services/supabase';
import { File, Paths } from 'expo-file-system';
import { heluxCrmUrl, ownerToken } from '../workspace/helixCore';
import { conversation, type Watched } from './callWatch';

/**
 * AI-assisted business calls (skeleton). When it's on, Helux asks for a listen-only pass to the call, hands it
 * to the Helux call listener, shows one coaching tip + dates to add to your calendar during the call, and saves
 * the call notes (summary, key points, dates, notes, next steps) on the phone when it ends.
 */
const LISTENER = process.env.EXPO_PUBLIC_HELUX_LISTENER_URL || 'https://helux-call-listener.onrender.com';
export type CallDate = { title: string; when: string };
export type Live = { tip: string; dates: CallDate[]; points: string[]; lines: number };
export type CallNotes = { id: string; at: string; with: string; summary: string; key_points: string[]; dates: CallDate[];
  notes: string[]; next_steps: string[]; tips?: string[]; transcript?: string };

let session: { callId: string; key: string } | null = null;

async function post(path: string, body: Record<string, unknown>) {
  const r = await fetch(LISTENER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('listener ' + r.status);
  return r.json();
}

export async function startListening(callId: string, deviceId: string, myName: string, peerName: string) {
  if (session?.callId === callId) return true;
  const { data, error } = await phoneRpc('issue_listener_token', { p_call_id: callId, p_device_id: deviceId });
  if (error || !data?.participant_token) throw new Error('Helux couldn’t join this call to listen.');
  // The free listener may be asleep; the first call can take up to a minute to wake it.
  const started = await post('/start', { callId, livekitUrl: data.server_url, livekitToken: data.participant_token,
    crmUrl: heluxCrmUrl, crmToken: await ownerToken(), me: deviceId, myName, peerName });
  session = { callId, key: started.key };
  return true;
}
export async function pollLive(): Promise<Live | null> {
  if (!session) return null;
  try { return await post('/live', { ...session, crmToken: await ownerToken() }); } catch { return null; }
}
export async function stopListening(peerName: string): Promise<CallNotes | null> {
  if (!session) return null;
  const s = session; session = null;
  try {
    const { notes } = await post('/stop', { ...s, crmToken: await ownerToken() }) as { notes?: Partial<CallNotes> };
    if (!notes || (!notes.summary && !notes.transcript)) return null;
    const saved: CallNotes = { id: s.callId, at: new Date().toISOString(), with: peerName, summary: notes.summary ?? '',
      key_points: notes.key_points ?? [], dates: notes.dates ?? [], notes: notes.notes ?? [], next_steps: notes.next_steps ?? [],
      tips: notes.tips ?? [], transcript: notes.transcript ?? '' };
    saveNotes([saved, ...loadNotes().filter(n => n.id !== saved.id)].slice(0, 200));
    return saved;
  } catch { return null; }
}

const file = () => new File(Paths.document, 'helux-call-notes.json');
export function loadNotes(): CallNotes[] { try { const f = file(); return f.exists ? JSON.parse(f.textSync()) as CallNotes[] : []; } catch { return []; } }
function saveNotes(list: CallNotes[]) { const f = file(); if (!f.exists) f.create(); f.write(JSON.stringify(list)); }

const keep = (n: CallNotes) => saveNotes([n, ...loadNotes().filter(x => x.id !== n.id)].slice(0, 200));
/** Keeps one of Daisy's calls on this phone, word for word. Notes already written for it stay. */
export function saveCall(w: Watched): CallNotes {
  const was = loadNotes().find(n => n.id === w.id);
  const saved: CallNotes = { id: w.id, at: new Date(w.answeredAt ?? w.startedAt).toISOString(), with: w.name, summary: was?.summary || w.outcome || '',
    key_points: was?.key_points ?? [], dates: was?.dates ?? [], notes: was?.notes ?? [], next_steps: was?.next_steps ?? [], transcript: conversation(w) };
  keep(saved); return saved;
}
/** Reads the finished call for dates, times, key points and next steps, and keeps the result with the conversation. */
export async function writeCallNotes(w: Watched): Promise<CallNotes> {
  const saved = saveCall(w); // the words are safe even if the write-up fails
  const response = await fetch(heluxCrmUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await ownerToken()}` },
    body: JSON.stringify({ action: 'call_summary', transcript: saved.transcript, names: `Daisy (calling for Doug) and ${w.name}` }) });
  const found = await response.json().catch(() => ({})) as Partial<CallNotes>;
  if (!response.ok || !found.summary) throw new Error('The notes could not be written just now. The conversation is saved.');
  const notes: CallNotes = { ...saved, summary: found.summary, key_points: found.key_points ?? [], dates: found.dates ?? [], notes: found.notes ?? [], next_steps: found.next_steps ?? [] };
  keep(notes); return notes;
}

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export function notesHtml(n: CallNotes) {
  const list = (title: string, items: string[]) => items.length ? `<h3>${title}</h3><ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
  const when = (d: CallDate) => { const t = new Date(d.when); return isNaN(+t) ? d.when : t.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }); };
  return `<html><body style="font-family:-apple-system,Helvetica,Arial;color:#0B1430;padding:28px;max-width:680px">
<div style="font-size:12px;letter-spacing:3px;color:#2F6BFF;font-weight:700">HELUX · CALL NOTES</div>
<h1 style="margin:6px 0 2px;font-size:24px">Call with ${esc(n.with)}</h1>
<div style="color:#667;font-size:13px">${new Date(n.at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}</div>
<h3>Summary</h3><p>${esc(n.summary)}</p>
${list('Key points', n.key_points)}${list('Dates', n.dates.map(d => `${d.title} — ${when(d)}`))}
${list('Notes', n.notes)}${list('Next steps', n.next_steps)}
${n.transcript ? `<h3>Full conversation</h3>${n.transcript.split('\n').map(l => `<p style="margin:0 0 8px">${esc(l)}</p>`).join('')}` : ''}
<p style="color:#99a;font-size:11px;margin-top:28px">Written by Helux AI from the call. AI can be wrong — check anything important.</p></body></html>`;
}
