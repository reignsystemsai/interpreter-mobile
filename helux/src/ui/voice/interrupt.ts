/** Talking over Helix. He goes by words, never by loudness, so a TV, traffic or other people don't cut him off. */
const NAME = /\b(?:(?:hey|hi|okay|ok|yo)\s+)?(?:helux|helix|he\s?lux|he\s?lix|felix|heelix|hellix|helics|heliks|hilux|hey\s?lux|hey\s?lix|hello\s?lux)\b[,.!?\s]*/gi;
const flat = (s: string) => ' ' + s.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
const STOP = /^ (?:(?:please|okay|ok|alright|all right|no|now|sir) )*(?:stop|thats enough|that is enough|enough|as you were|be quiet|quiet|hush|shush|shut up|thats all|that is all|thatll do|never ?mind|stand down|go to sleep)(?: (?:talking|speaking|it|there|right|now|please|thanks|thank|you|sir|for|helix|helux|stop|enough))* $/;
export const isStop = (words: string) => STOP.test(flat(words.replace(NAME, ' ')));

/** What was said over him: stop, his name with maybe a new question after it, or nothing meant for him. */
export function overHim(said: string, saying: string, isYes?: (words: string) => boolean): { stop: true } | { ask: string } | undefined {
  const own = flat(saying);
  const last = [...said.matchAll(NAME)].pop();
  if (last && !flat(last[0]).trim().split(' ').every(w => own.includes(` ${w} `))) {
    const rest = said.slice(last.index! + last[0].length).trim();
    const before = said.slice(0, last.index!).trim().split(/[.!?]\s*/).pop() ?? '';
    return isStop(rest) || (!rest && isStop(before)) ? { stop: true } : { ask: rest };
  }
  // He's reading an order back: a clear yes doesn't have to wait for him to finish.
  if (isYes?.(said) && !own.includes(flat(said))) return { ask: said };
  // Without his name it has to be the whole thing he heard, and not words from his own mouth.
  return isStop(said) && !own.includes(flat(said)) ? { stop: true } : undefined;
}
