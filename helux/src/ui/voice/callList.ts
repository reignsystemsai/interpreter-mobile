/** A list of calls and texts that go out together: what each line and the top of the glass should say. */
export type PlanItem = { kind: 'call' | 'text'; name: string; phone: string; message: string };
export type Plan = { id?: string; label: string; run_at: string | null; tz: string; items: PlanItem[]; replaces?: string };
export type SentItem = PlanItem & { id: string; pos: number; status: 'waiting' | 'claimed' | 'calling' | 'done' | 'no_answer' | 'failed' | 'unsure' | 'removed'; result?: string | null };
export type SentList = { id: string; label: string; run_at: string; tz: string; status: 'scheduled' | 'running' | 'done' | 'cancelled'; items: SentItem[] };
/** What's on the glass: one he hasn't approved yet, or one the server has. */
export type ListView = { stage: 'ready'; plan: Plan } | { stage: 'saved'; list: SentList };

/** Daisy finishes one call before she starts the next, so later times are a guess: about three minutes a call. */
const EACH = 3 * 60000;
export const placeOf = (tz: string) => tz === 'America/New_York' ? 'Miami' : tz.split('/').pop()!.replace(/_/g, ' ');
const dayOf = (t: number, tz: string) => new Date(t).toLocaleDateString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' });
export const timeOf = (t: number, tz: string) => new Date(t).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
export function whenOf(runAt: string | null, tz: string, now = Date.now()): string {
  if (!runAt) return 'As soon as you say yes';
  const t = Date.parse(runAt), day = dayOf(t, tz);
  return `${day === dayOf(now, tz) ? 'Today' : day === dayOf(now + 86400000, tz) ? 'Tomorrow' : day}, ${timeOf(t, tz)} ${placeOf(tz)}`;
}
/** The time beside each name. Texts go at the set time; calls after the first are "about". */
export function times(runAt: string | null, tz: string, items: { kind: 'call' | 'text' }[]): string[] {
  let calls = 0;
  return items.map(i => {
    const n = i.kind === 'call' ? calls++ : 0;
    return !runAt ? '' : (n ? 'about ' : '') + timeOf(Date.parse(runAt) + n * EACH, tz);
  });
}
export const inList = (l: SentList) => l.items.filter(i => i.status !== 'removed').sort((a, b) => a.pos - b.pos);
export const isOut = (i: SentItem) => i.status !== 'waiting' && i.status !== 'removed';
export function headline(v: ListView): string {
  if (v.stage === 'ready') return v.plan.run_at ? 'Ready' : 'Ready to send';
  return { scheduled: 'Scheduled', running: 'Going out now', done: 'Done', cancelled: 'Cancelled' }[v.list.status];
}
export function subline(v: ListView): string {
  if (v.stage === 'ready') return whenOf(v.plan.run_at, v.plan.tz);
  const all = inList(v.list);
  if (v.list.status === 'scheduled') return whenOf(v.list.run_at, v.list.tz);
  if (v.list.status === 'running') return `${all.filter(i => !['waiting', 'claimed', 'calling'].includes(i.status)).length} of ${all.length} finished`;
  return v.list.status === 'done' ? `${all.filter(i => i.status === 'done').length} of ${all.length} went through` : '';
}
/** What a line says once the list is on its way: progress, then the result. */
export function progress(i: SentItem): string {
  if (i.status === 'waiting') return i.message;
  if (i.status === 'claimed') return i.kind === 'call' ? 'Dialing…' : 'Sending…';
  return i.status === 'calling' ? 'Daisy is on this call now…' : i.result || 'Done.';
}
export const wentWrong = (i: SentItem) => ['no_answer', 'failed', 'unsure'].includes(i.status);
/** The ones that never got through, as a fresh list he still has to approve. Ones I'm not sure about are left out. */
export function again(l: SentList): Plan | undefined {
  const items = inList(l).filter(i => i.status === 'no_answer' || i.status === 'failed').map(({ kind, name, phone, message }) => ({ kind, name, phone, message }));
  return items.length ? { label: 'Try again', run_at: null, tz: l.tz, items } : undefined;
}
export function againLabel(p: Plan): string {
  if (p.items.length > 1) return `Try those ${p.items.length} again`;
  const [i] = p.items; return `${i!.kind === 'call' ? 'Call' : 'Text'} ${i!.name} again`;
}
/** Said when a saved list is confirmed. */
export const savedLine = (l: SentList, now: boolean) => { const n = inList(l).length;
  return now ? "They're going out now, sir." : `Scheduled, sir. ${n === 1 ? 'It goes' : `All ${n} go`} out ${whenOf(l.run_at, l.tz).replace(/^Today,/, 'today at').replace(/^Tomorrow,/, 'tomorrow at').replace(/,(?= \d+:)/, ' at').replace(/:00 /, ' ')} time.`; };
