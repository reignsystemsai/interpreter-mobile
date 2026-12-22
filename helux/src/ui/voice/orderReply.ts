/** What Doug's answer to "Go ahead?" means. Yes only when the whole answer is a yes: "Yeah, it's not working" is not. */
const YES = /^(?:(?:yes|yeah|yep|yup|yah|sure|okay|ok|alright|all right|absolutely|definitely|correct|confirmed?|perfect|go ahead|go for it|do it|do that|send it|send that|send|call (?:me|him|her|them|now)|make the call|place the call|please do|please|sounds good|that's (?:right|correct|good|fine|perfect)|thank you|thanks|now|sir|helix|helux|hey|and)[\s,.!]*)+$/i;
const FILLER = /^(?:(?:please|thank you|thanks|now|sir|helix|helux|hey|and)[\s,.!]*)+$/i;
const NO = /^(?:no|nope|nah|cancel|never ?mind|don't|do not|forget it|stop)\b[.!,\s]*(?:[\w']+[.!,\s]*){0,3}$/i;
/** "Have her make that call", "place it", "let's send that": telling him to do it is a yes. */
const DO = /^(?:(?:yes|yeah|okay|ok|sure|sir|please|helix|helux|and|then|just|go ahead and|you can|let's|i want you to)[\s,]+)*(?:(?:have|let|tell) (?:her|him|them|daisy) (?:to )?)?(?:do|make|place|send|start|schedule|go ahead with|go ahead and (?:do|make|place|send|schedule))(?: (?:that|the|this|it|them|everything))?(?: (?:all(?: of)?(?: (?:it|them|the))?(?: (?:two|three|four|five|six|seven|eight|nine|ten|\d{1,2}))?(?: of them)?))?(?: (?:(?:phone )?(?:call|text|message|email|list)s?))?(?: (?:now|please|sir|for me|right now|helix))*$/i;
const CHANGE = /\b(?:but|except|instead|actually|change|wait|hold on|not|don't|didn't|isn't|no|never|cancel|stop|wrong)\b/i;
const isYes = (s: string) => (YES.test(s) && !FILLER.test(s)) || (/\s/.test(s) && DO.test(s));
export function orderReply(words: string): 'yes' | 'no' | 'other' {
  const said = words.trim().replace(/[’]/g, "'");
  if (NO.test(said)) return 'no';
  if (isYes(said)) return 'yes';
  // Several short sentences: every one has to be a yes. Anything that changes the order is not.
  const parts = said.split(/[.!?]+/).map(p => p.trim()).filter(Boolean);
  if (parts.length > 1 && !CHANGE.test(said) && parts.every(p => isYes(p) || FILLER.test(p)) && parts.some(isYes)) return 'yes';
  return 'other';
}
/** On silence the transcriber sometimes hands back its own instructions; that is not Doug talking. */
export const isEcho = (words: string) => /^doug is talking to his assistant/i.test(words.trim());
