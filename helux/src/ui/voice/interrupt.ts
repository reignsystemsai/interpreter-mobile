/** Talking over Helix. He goes by words, never by loudness, so a TV, traffic or other people don't cut him off. */
const NAME = /\b(?:(?:hey|hi|okay|ok|yo)\s+)?(?:helux|helix|he\s?lux|he\s?lix|felix|heelix|hellix|helics|heliks|hilux|hey\s?lux|hey\s?lix|hello\s?lux)\b[,.!?\s]*/gi;
const flat = (s: string) => ' ' + s.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
const STOP = /^ (?:(?:please|okay|ok|alright|all right|no|now|sir) )*(?:stop|thats enough|that is enough|enough|as you were|be quiet|quiet|hush|shush|shut up|thats all|that is all|thatll do|never ?mind|stand down|go to sleep)(?: (?:talking|speaking|it|there|right|now|please|thanks|thank|you|sir|for|helix|helux|stop|enough))* $/;
// Going to sleep, however he says it: "Helix, sleep", "I want you to go to sleep", "Thanks for the brief. Sleep, sleep."
const TAIL = '(?: (?:now|please|sir|thanks|thank|you|for|tonight|again|okay|ok))*';
const SLEEP_ONLY = new RegExp(`^ (?:(?:please|okay|ok|alright|all right|no|now|just|sir|thanks|thank you|you can|and|so) )*(?:(?:go (?:back )?to )?(?:sleep|bed)|sleep mode|go to sleep mode|good ?night|(?:shut|power|turn)(?: yourself)? (?:off|down))(?: (?:sleep|go to sleep|good ?night))*${TAIL} $`);
const SLEEP_LAST = new RegExp(` go (?:back )?to sleep${TAIL} $`);
// Talking about sleep isn't telling him to sleep: "remind me to go to sleep", "what time should I go to sleep".
const ABOUT = / (?:remind|alarm|schedule|what|when|why|how|if|cant|cannot|couldnt|dont|didnt|doesnt|not|never|should i|do i|did i|can i|help|tell|text|call|email|message|say|says|said|play|before|after|me to|him to|her to|them to|kids to|i (?:need|want|have|like|try|tried|got|had|am going|was going|will|would|usually|always)(?: to)? go|im (?:going|about|trying|ready) to) /;
export function isSleep(words: string) {
  const said = words.replace(NAME, ' . ').split(/[.!?;]+/).map(flat).filter(s => s.trim());
  const last = said.at(-1);
  if (!last || /\?\s*$/.test(words)) return false;
  return SLEEP_ONLY.test(last) || (SLEEP_LAST.test(last) && !ABOUT.test(last));
}
export const isStop = (words: string) => STOP.test(flat(words.replace(NAME, ' '))) || isSleep(words);

// However he puts it: "I said stop", "I said enough", "that'll be enough", "okay that's enough for now", "you can stop".
const ENOUGH = /^ (?:(?:please|okay|ok|alright|all right|no|now|sir|hey|yo|just|well|and|so|i said|i say|you can) )*(?:stop|enough|that(?:ll| will) do|that(?:s| is|ll be| will be) (?:(?:quite |good |plenty )?enough|plenty|it|all)|be quiet|quiet|hush|shush|shut up|stop talking|cut it out|knock it off)(?: (?:stop|enough|talking|speaking|now|please|thanks|thank|you|sir|for|right|there|it|i said))* $/;
const THANKS = /^ (?:(?:okay|ok|alright|all right|great|good|perfect|got it|no|sir) )*(?:thanks|thank you|im good)(?: (?:sir|so much|very much|a lot|thats all|thats enough|for that|now|thanks|thank you))* $/;
const enough = (words: string) => isStop(words) || ENOUGH.test(flat(words.replace(NAME, ' ')));
/** "That'll be enough, Helix", "thanks, Helix", "Helix, stop": said to quiet him, so it never wakes him. */
export function sendsOff(before: string, rest: string) {
  const said = (rest || before.split(/[.!?]\s*/).filter(s => s.trim()).pop() || '').trim();
  return !!said && (enough(said) || THANKS.test(flat(said)));
}
/** Talking ABOUT him to someone else: "I told Helix and then he kept going", "Helix didn't stop". */
const ABOUT_HIM = /^ (?:and|but|then|he|hes|him|his|kept|keeps|said|says|was|wasnt|isnt|didnt|doesnt|wont|wouldnt|still|because|when|while) /;
export const aboutHim = (before: string, rest: string) => flat(before).trim().split(' ').filter(Boolean).length >= 2 && ABOUT_HIM.test(flat(rest));

/** His own voice can leak into what the phone hears. A stop at the end still counts when everything just before it came from his mouth. */
function stopAtEnd(said: string, own: string) {
  const words = flat(said.replace(NAME, ' ')).trim().split(' ');
  for (let n = Math.min(7, words.length); n > 0; n--) {
    const tail = ` ${words.slice(-n).join(' ')} `;
    if (!(STOP.test(tail) || ENOUGH.test(tail)) || own.includes(tail)) continue;
    if (words.slice(-n - 4, -n).every(w => own.includes(` ${w} `))) return true;
  }
  return false;
}

/** What was said over him: stop, his name with maybe a new question after it, or nothing meant for him. */
export function overHim(said: string, saying: string, isYes?: (words: string) => boolean): { stop: true } | { ask: string } | undefined {
  const own = flat(saying);
  const last = [...said.matchAll(NAME)].pop();
  if (last && !flat(last[0]).trim().split(' ').every(w => own.includes(` ${w} `))) {
    const rest = said.slice(last.index! + last[0].length).trim();
    const before = said.slice(0, last.index!).trim().split(/[.!?]\s*/).pop() ?? '';
    return enough(rest) || (rest && THANKS.test(flat(rest))) || (!rest && (enough(before) || THANKS.test(flat(before)))) ? { stop: true } : { ask: rest };
  }
  // He's reading an order back: a clear yes doesn't have to wait for him to finish.
  if (isYes?.(said) && !own.includes(flat(said))) return { ask: said };
  // Without his name it has to be the whole thing he heard, and not words from his own mouth.
  return stopAtEnd(said, own) ? { stop: true } : undefined;
}
