/** A script he and Doug worked out. It waits here until Doug says who Daisy should call with it. */
export type Script = { who: string; words: string };
/** What Doug hears: the same words, with the stage directions said the way a person would. */
export const aloud = (words: string) => words
  .replace(/\[\s*if\s+([^\]:]+?)\s*:?\s*\]/gi, (_, when) => ` If they say ${String(when).replace(/^(?:they|she|he) says? /i, "").toLowerCase()}: `)
  .replace(/\[\s*(?:then|either way)\s*:?\s*\]/gi, " Then: ")
  .replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
/** Daisy keeps quoted words exactly as written, so every spoken part goes to her in quotes. */
export const quoted = (words: string) => words.split(/(\[[^\]]*\])/).map(p => p.trim()).filter(Boolean)
  .map(p => p.startsWith("[") ? p : `"${p.replace(/["\u201c\u201d]/g, "'")}"`).join(" ");
const SENDS = /\b(?:send|call|dial|ring|hand|give|pass|yes|yeah|yep|yup|sure|okay|ok|go ahead|do it|use (?:it|that|this)|have (?:her|daisy))\b/i;
const WAITS = /\b(?:don'?t|do not|not yet|wait|hold on|hold off|instead|later|tomorrow|tonight at|in the morning|what if|should (?:i|we)|would (?:it|she|he)|can you read|read it)\b/i;
/** He plainly told him to send it: no second yes needed. */
export const saidSend = (words: string) => { const w = words.replace(/\u2019/g, "'"); return SENDS.test(w) && !WAITS.test(w); };
