import { File, Paths } from 'expo-file-system';

/**
 * Your own commands: "When I say ___, Helux does ___". The "does" part is anything Helux already understands
 * ("Home", "Categories", "Text mode", "Call Mom", "Text Alex", "Search messages"…). Kept on the phone.
 */
export type MyCommand = { say: string; does: string };
const file = () => new File(Paths.document, 'helux-my-commands.json');
let cache: MyCommand[] | null = null;
const norm = (t: string) => t.toLowerCase().replace(/^(hey\s+)?(helux|helix)[,.!\s]+/, '').replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();

export function loadMyCommands(): MyCommand[] {
  if (cache) return cache;
  try { const f = file(); cache = f.exists ? (JSON.parse(f.textSync()) as MyCommand[]).filter(c => c.say && c.does) : []; }
  catch { cache = []; }
  return cache;
}
export function saveMyCommands(list: MyCommand[]) {
  cache = list;
  const f = file(); if (!f.exists) f.create(); f.write(JSON.stringify(list));
}
/** If what was said is one of your commands, the words Helux should act on instead. */
export function myCommandFor(spoken: string): string | undefined {
  const said = norm(spoken);
  if (!said) return undefined;
  return loadMyCommands().find(c => norm(c.say) === said)?.does;
}
/** Things your own commands can do — tap one, or type any command Helux knows. */
export const ACTIONS = ['Home', 'Categories', 'Phone', 'Recents', 'Keypad', 'Settings', 'Search messages', 'Helux text mode', 'Help me respond', 'Email', 'Commands'];
