/** Following one of Daisy's calls from this phone: what Doug asks for, what is happening, and what to tell him after. */
export type CallLine = { role: string; text: string; at?: string };
export type LiveCall = { status: string; transcript: CallLine[]; result?: { duration_seconds?: number } };
export type Watched = { id: string; name: string; startedAt: number; answeredAt?: number; endedAt?: number; status: string; lines: CallLine[]; outcome?: string; shaky?: boolean; heardAt?: number; message?: string };

const OVER = ['completed', 'no-answer', 'busy', 'failed', 'canceled'];
export const isOver = (status: string) => OVER.includes(status);

const words = (said: string) => said.trim().split(/\s+/).filter(Boolean).length;
const TRANSCRIPT = /\btranscripts?\b/i;
/** "Show me the transcript" (short, about the call he's on), not "find me the transcript from Jimmy's call last week". */
export const asksToSee = (said: string) => /\b(?:don't|do not|can't|cannot|didn't|did not|where's|where is)\b[^.!?]{0,30}\btranscripts?\b/i.test(said.replace(/[’]/g, "'")) && !/\b(?:want|need)\b[^.!?]{0,14}\btranscripts?\b/i.test(said)
  || said.split(/(?<=[.!?])\s+/).some(seeing); // he may be talking to someone else in the same breath
const seeing = (said: string) => TRANSCRIPT.test(said) && words(said) <= 11 && !asksToHide(said)
  && !/\b(?:don't|do not|no|without|last|yesterday|earlier|from|with \w+'s)\b/i.test(said)
  && /\b(?:show|see|open|pull|watch|bring|put|want|with|let|give|yes|yeah|follow|read)\b|^(?:the )?(?:live )?transcript[.!]?$/i.test(said);
export const asksToHide = (said: string) => TRANSCRIPT.test(said) && words(said) <= 8 && /\b(?:hide|close|shrink|dismiss|remove|turn off|put away|get rid of)\b/i.test(said);
/** "Helix, hang up", "end the call", "we can close this call now". Only about the call on his screen. */
export const asksToEnd = (said: string) => { const t = said.replace(/[’]/g, "'"); return words(t) <= 18 && !/\b(?:don't|do not|not|never|before|after|when|if)\b/i.test(t) && /\bhang (?:it |that |this )?up\b|\b(?:end|stop|close|finish|disconnect|kill|drop) (?:(?:the|this|that|her|daisy's|live|phone)\s+)*(?:call|live)\b/i.test(t); };
/** "Yes, and show me the transcript" is a yes with a request attached. Gives back what is left to judge as yes or no. */
export const withoutTranscript = (said: string) => said
  .replace(/[,.;]?\s*(?:and|but|also|with)?\s*(?:please\s+)?(?:(?:i|i'd|i’d)\s+(?:want|would like|like|wanna)\s+to\s+(?:see|watch|follow)|i\s+want|(?:show|give)\s+me|let\s+me\s+(?:see|watch)|open(?:\s+up)?|pull\s+up|bring\s+up|put\s+up|show|with|see)?\s*(?:the|a|that)?\s*(?:live\s+)?transcripts?(?:\s+(?:too|please|sir|on (?:the |my )?screen))?/i, '').trim();

/** What the top of the bubble says right now. */
export function stage(w: Watched): string {
  if (w.status === 'ready') return 'Ready to call';
  if (w.status === 'completed') return 'Call ended';
  if (w.status === 'no-answer') return 'No answer';
  if (w.status === 'busy') return 'Line busy';
  if (w.status === 'failed' || w.status === 'canceled') return "Didn't go through";
  if (w.shaky) return 'Checking'; // no fresh news from the call: never claim it is still live
  if (w.answeredAt) return 'Live';
  return w.status === 'ringing' ? 'Ringing' : 'Dialing';
}
/** Fold the newest reading into what we have. Old or missing readings never erase words already on the screen. */
export function follow(w: Watched, live: LiveCall, now = Date.now()): Watched {
  if (w.endedAt) return w;
  const heard = (live.transcript ?? []).filter(l => (l.role === 'daisy' || l.role === 'client') && l.text?.trim());
  const lines = heard.length >= w.lines.length ? heard : w.lines;
  const status = live.status || w.status;
  const answered = lines.length > 0 || ['in-progress', 'answered', 'connected'].includes(status) || status === 'completed';
  const answeredAt = w.answeredAt ?? (answered ? now : undefined), ran = live.result?.duration_seconds;
  return { ...w, status, lines, shaky: false, heardAt: now, answeredAt, endedAt: isOver(status) ? (ran && answeredAt ? Math.min(now, answeredAt + ran * 1000) : now) : undefined };
}
export const spoke = (w: Watched) => w.lines.some(l => l.role === 'client');
/** Said out loud when the call is over, whether or not he watched it. Never claims more than the call shows. */
export function report(w: Watched, summary?: string): string {
  const who = /\d{4}/.test(w.name) ? 'that number' : w.name;
  if (w.status === 'no-answer') return `No answer from ${who}, sir. It rang and nobody picked up.`;
  if (w.status === 'busy') return `${who === 'that number' ? 'That number' : who}'s line was busy, sir. The message did not get through.`;
  if (w.status !== 'completed') return `The call to ${who} didn't go through, sir.`;
  if (!spoke(w)) return `Someone or something picked up for ${who}, but nobody spoke, sir. I can't confirm they got the message.`;
  return `Daisy's call with ${who} is done, sir. ${summary?.trim() || 'They answered and she finished the call.'}`.slice(0, 420);
}
/** Said when a call ends. The message itself is only read out if he says yes. */
export const offer = (w: Watched) => `Your call with ${/\d{4}/.test(w.name) ? 'that number' : w.name} is done, sir. Would you like me to read the message out loud?`;
/** "Read me the message", "read the transcript": only about the call he just had. */
export function asksToRead(said: string): 'message' | 'all' | undefined {
  if (words(said) > 9 || !/\bread\b/i.test(said) || /\b(?:don't|do not|no|text|email|yesterday|last)\b/i.test(said.replace(/[’]/g, "'"))) return;
  return /\b(?:transcript|conversation|whole|everything|word for word)\b/i.test(said) ? 'all' : /\b(?:message|it|that|(?:she|he|they) said|out loud)\b/i.test(said) ? 'message' : undefined;
}
export const clock = (from?: number, to = Date.now()) => { const s = from ? Math.max(0, Math.floor((to - from) / 1000)) : 0; return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export const conversation = (w: Watched) => w.lines.map(l => `${l.role === 'daisy' ? 'Daisy' : w.name}: ${l.text}`).join('\n');
/** What he wants done with the call he's on or just had. Only short orders about that call; everything else is a normal question. */
export function afterCall(said: string): { save?: boolean; notes?: boolean; email?: boolean } | undefined {
  const t = said.replace(/[’]/g, "'"), n = words(t);
  if (n > 60 || /\b(?:have|tell|ask|get|let)\s+daisy\b|\b(?:last week|yesterday|this morning)\b/i.test(t)) return;
  const about = /\b(?:conversation|call|transcript|discussion)\b/i.test(t);
  const business = /\bbusiness\s+(?:conversation|call|meeting|discussion)\b/i.test(t) && !/\b(?:not|wasn't|isn't)\s+(?:a\s+)?business\b/i.test(t);
  const wants = /\b(?:summar\w+|key points?|important (?:dates?|points?|times?)|call notes|take notes|scan)\b/i.test(t);
  const mail = /\b(?:e-?mail|send)\b/i.test(t);
  if (business || (about && wants) || (about && mail && /\b(?:e-?mail|send)\s+(?:me|it to me|this to me|that to me)\b/i.test(t))) return { notes: true, email: mail || business };
  return about && n <= 9 && /^(?:\W*(?:okay|ok|yes|please|helix|helux|can you|could you|go ahead and)\W+)*(?:save|keep)\b/i.test(t) ? { save: true } : undefined;
}
