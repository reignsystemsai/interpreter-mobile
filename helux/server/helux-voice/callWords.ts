/** Words Daisy reads as orders to HER, not as lines to say. One of them anywhere in a message and she never dials. */
const TRAPS = /\b(?:end|stop|hang up|disconnect|cancel)\s+(?:(?:the|that|this|last|current|active|phone|all)\s+)*calls?\b|\bhang up\b|\bdon.?t\b|\bdo not\b|\bnever\b|\bcancel\b|\bdraft\b|\bpreview\b|\bexample\b|\bhypothetical\b|\bpretend\b|\bimagine\b|\bwhat if\b|\binstead of\b|\bwithout calling\b|\bhow (?:do|can|would)\b|\bwhat happens\b|\bis it possible\b|\bif i (?:say|said|ask|asked|tell|told)\b|\b(?:can|could|does|will|should|would)\s+(?:daisy|the system|this feature)\b/gi;
/** Safe swaps that keep the meaning: a way to close, and words that would send her to a saved script or another number. */
export const callWords = (m: string) => m
  .replace(/\b(?:and |then )*(?:end|stop|finish|disconnect)\s+(?:(?:the|this|that|phone)\s+)*calls?\b|\bhang up\b/gi, s => (/^and/i.test(s) ? "and " : "") + "say goodbye")
  .replace(/\b(?:script|sprint)s?\b/gi, "message").replace(/\+?\d[\d ().-]{8,}\d/g, "our number");
/** What still has to be reworded before she can be given this message. */
export const trapWords = (m: string) => [...new Set([...m.matchAll(TRAPS)].map(x => x[0].toLowerCase()))];
