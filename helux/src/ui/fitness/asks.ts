/** "Helix, pull up my training." Which training screen he means, or undefined when it's about something else. */
export type FitnessView = 'day' | 'tell' | 'tomorrow' | 'week' | 'strength' | 'cardio' | 'pics';
const TOPIC = /\b(?:training|fitness|work ?outs?|exercises?|gym|cardio|physique)\b/;
// "Training" also comes up in business, and other people train too. Those go to Helix himself.
const NOT_HIS = /\b(?:videos?|webinar|clients?|customers?|leads?|agents?|daisy|bobby|course|call|text|email|his|her|their|near|nearby|closest|directions?|restaurants?|how do|how to|should)\b/;
const OPEN = /\b(?:pull|bring|put|open|show|see|start|go to|get|load|up)\b/;
export function asksFitness(words: string, here = false): FitnessView | 'close' | undefined {
  const said = words.toLowerCase().replace(/[\u2019']/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\b(?:hey|ok|okay|helix|helux|sir|please|can you|could you|will you)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!said || said.length > 90 || NOT_HIS.test(said)) return undefined;
  if (/^(?:close|exit|hide|put away|im done with|done with) (?:out )?(?:of )?(?:my |the )?(?:training|fitness|work ?out|gym|cardio|progress (?:pics?|photos?|pictures?))\b/.test(said) || (here && /^(?:close|exit|hide) (?:it|this|that)$/.test(said))) return 'close';
  if (/\bprogress (?:pics?|photos?|pictures?)\b|\b(?:my )?physique (?:pics?|photos?|pictures?)\b/.test(said)) return 'pics';
  if (/\bam i getting (?:any )?stronger\b|\b(?:my )?(?:strength|lifts)\b.*\b(?:progress|going|doing|up)\b|\b(?:show|pull up|open) (?:me )?my (?:strength|lifts)\b/.test(said)) return 'strength';
  if (/\bwhat(?:s| is| am| are| do)?\b.*\b(?:i|im|my|me)\b.*\b(?:training|work ?out|working out|cardio|exercises?)\b|\bwhat(?:s| is) (?:todays|tomorrows) (?:training|work ?out)\b|\bwhat.*\b(?:am i|im) (?:supposed to )?(?:training|train|be training)\b/.test(said)) return /tomorrow/.test(said) ? 'tomorrow' : 'tell';
  if (!TOPIC.test(said)) return undefined;
  if (/\bhow(?:s| is| are)\b.*\bcardio\b|\b(?:show|pull up|open|bring up) (?:me )?(?:up )?my cardio\b/.test(said)) return 'cardio';
  if (/\bhow(?:s| is| are)\b.*\b(?:training|work ?outs?|gym|fitness)\b/.test(said) || (OPEN.test(said) && /\bweek\b/.test(said))) return 'week';
  if (/^(?:my )?(?:training|fitness|work ?out)(?: (?:program|plan|board))?$/.test(said)) return 'day';
  if (OPEN.test(said) && /\b(?:my|the|todays|tomorrows|up)\b/.test(said)) return /tomorrow/.test(said) ? 'tomorrow' : 'day';
  return undefined;
}
