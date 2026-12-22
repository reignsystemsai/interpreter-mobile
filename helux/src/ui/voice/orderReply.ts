/** What Doug's answer to "Go ahead?" means. Yes only when the whole answer is a yes: "Yeah, it's not working" is not. */
const YES = /^(?:(?:yes|yeah|yep|yup|yah|sure|okay|ok|alright|all right|absolutely|definitely|correct|confirmed?|perfect|go ahead|go for it|do it|do that|send it|send that|send|call (?:me|him|her|them|now)|make the call|place the call|please do|please|sounds good|that's (?:right|correct|good|fine|perfect)|thank you|thanks|now|sir|helix|helux|hey|and)[\s,.!]*)+$/i;
const FILLER = /^(?:(?:please|thank you|thanks|now|sir|helix|helux|hey|and)[\s,.!]*)+$/i;
const NO = /^(?:no|nope|nah|cancel|never ?mind|don't|do not|forget it|stop)\b[.!,\s]*(?:[\w']+[.!,\s]*){0,3}$/i;
export function orderReply(words: string): 'yes' | 'no' | 'other' {
  const said = words.trim().replace(/[’]/g, "'");
  if (YES.test(said) && !FILLER.test(said)) return 'yes';
  return NO.test(said) ? 'no' : 'other';
}
/** On silence the transcriber sometimes hands back its own instructions; that is not Doug talking. */
export const isEcho = (words: string) => /^doug is talking to his assistant/i.test(words.trim());
