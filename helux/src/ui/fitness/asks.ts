/** "Helix, pull up my gym training." Which training screen he means, or undefined when it's about something else. */
export type FitnessView = 'day' | 'tell' | 'tomorrow' | 'week' | 'strength' | 'cardio' | 'pics';
// He says "gym" so this never gets mixed up with business training. Fitness, workout and cardio are clear enough alone.
const GYM = /\b(?:gym|fitness|work ?outs?)\b/;
// Other people train too, and places and how-to questions go to Helix himself.
const NOT_HIS = /\b(?:videos?|webinar|clients?|customers?|leads?|agents?|daisy|bobby|course|call|text|email|his|her|their|near|nearby|closest|directions?|restaurants?|how do|how to|should)\b/;
const OPEN = /\b(?:pull|bring|put|open|show|see|start|go to|get|load)\b/;
const PICS = /\b(?:progress|physique) (?:pics?|photos?|pictures?)\b/;
export function asksFitness(words: string, here = false): FitnessView | 'close' | undefined {
  const said = words.toLowerCase().replace(/[\u2019']/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\b(?:hey|ok|okay|helix|helux|sir|please|can you|could you|will you)\b/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b(?:jim|gem|gin)(?= (?:training|progress|work ?out|today|tomorrow|week))|(?<=\b(?:the|my) )(?:jim|gem|gin)\b(?!s)/g, 'gym'); // how the phone sometimes hears "gym"
  if (!said || said.length > 90 || NOT_HIS.test(said)) return undefined;
  const tomorrow = /\btomorrows?\b/.test(said), gym = GYM.test(said);
  if (/^(?:close|exit|hide|put away|im done with|done with) (?:out )?(?:of )?(?:my |the )?(?:gym|fitness|work ?out|cardio|progress (?:pics?|photos?|pictures?))\b/.test(said) || (here && /^(?:close|exit|hide) (?:it|this|that|my training|the training)$/.test(said))) return 'close';
  if (PICS.test(said)) return 'pics';
  if (gym && /\bstronger\b|\b(?:strength|lifts)\b/.test(said)) return 'strength';
  if (/^(?:how(?:s| is| are)|(?:show|pull up|open|bring up)(?: me)?(?: up)?) my (?:gym |fitness )?cardio\b/.test(said)) return 'cardio';
  if (/^whats? (?:is )?my cardio (?:for )?(?:today|tomorrow)$/.test(said)) return tomorrow ? 'tomorrow' : 'tell';
  if (/^(?:pull up|open|show|show me|bring up) my training(?: program| plan)?$/.test(said)) return 'day'; // the one clear way to say it without "gym"
  if (!gym) return undefined;
  if (/\bhow(?:s| is| are)\b/.test(said) || (/\bweek\b/.test(said) && /\b(?:my|this|the)\b/.test(said))) return 'week';
  if (/\bwhat(?:s| is| am| are| do)?\b/.test(said) && /\b(?:i|im|my|me|todays|tomorrows)\b/.test(said)) return tomorrow ? 'tomorrow' : 'tell';
  if (/^(?:my )?(?:gym|fitness|work ?out)(?: (?:training|program|plan|board))*(?: (?:for )?(?:today|tomorrow))?$/.test(said)) return tomorrow ? 'tomorrow' : 'day';
  if (OPEN.test(said) && /\b(?:my|the|todays|tomorrows)\b/.test(said)) return tomorrow ? 'tomorrow' : 'day';
  return undefined;
}
