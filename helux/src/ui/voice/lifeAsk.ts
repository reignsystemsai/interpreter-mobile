/** "Are we done with Lifestyle 6, sir?" What his answer means. Anything that isn't a plain yes or no is a new question. */
const SHUT = /\b(?:done|finished|through|close|lock|shut|exit|leave)\b[^.?!]{0,24}\b(?:lifestyle|life ?style)\b|\b(?:lifestyle|life ?style)\b(?: (?:6|six))?[^.?!]{0,10}\b(?:is )?(?:done|closed?|locked?)\b/i;
const YES = /^(?:(?:yes|yeah|yep|yup|yah|sure|correct|okay|ok|absolutely|affirmative|no)[\s,.!]+)?(?:(?:yes|yeah|yep|yup|yah|sure|correct|okay|ok|absolutely|affirmative)|(?:we're|we are|i'm|i am|all|that's|that is) (?:done|finished|all|it|good|set)|done|close it|lock it|go ahead)(?:[\s,.!]+(?:we're done|we are|i am|i'm done|done|close it|lock it|sir|helix|helux|thanks|thank you|with it|with that|for now|now))*[\s.!]*$/i;
const NO = /^(?:no|nope|nah|not yet|not quite|not done|hold on|wait|keep it open|leave it open|stay|still)\b(?:[\s,.!]+[\w']+){0,5}[\s.!]*$/i;
export function doneReply(words: string): 'yes' | 'no' | 'other' {
  const said = words.trim().replace(/[\u2019]/g, "'");
  if (/\bnot\b|\bstill\b|keep|leave it open/i.test(said) && NO.test(said)) return 'no';
  if (YES.test(said) && !/^no[\s,.!]*$/i.test(said)) return 'yes';
  if (NO.test(said)) return 'no';
  return SHUT.test(said) && !/\bnot\b/i.test(said) ? 'yes' : 'other';
}
/** Said on his own, without being asked: "close Lifestyle 6", "we're done with Lifestyle 6". */
export const closesLifestyle = (words: string) => words.length < 70 && !/\?/.test(words) && SHUT.test(words) && !/\b(?:not|don't|when|what|did|is)\b/i.test(words.replace(/[\u2019]/g, "'"));
