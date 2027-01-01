import { File, Paths } from 'expo-file-system';

/** [name, value, time]. A name is fixed per entry, so sending one twice can't make a duplicate; the newest time wins. */
export type FitnessRow = [string, unknown, number];
const file = () => new File(Paths.document, 'helux-training-waiting.json');
let rows: Map<string, FitnessRow> | undefined;
/** Entries not yet on Lifestyle 6. Kept on the phone, so a gym with no signal never loses a set. */
function all() {
  if (rows) return rows;
  try { const f = file(); rows = new Map((f.exists ? JSON.parse(f.textSync()) as FitnessRow[] : []).map(r => [r[0], r])); } catch { rows = new Map(); }
  return rows;
}
function write() { try { const f = file(); if (!f.exists) f.create(); f.write(JSON.stringify([...all().values()])); } catch { /* still held in memory */ } }
export const waitingRows = () => [...all().values()];
export function keepForLater(row: FitnessRow) { all().set(row[0], row); write(); }
export function dropSaved(saved: FitnessRow[]) { for (const r of saved) if (all().get(r[0])?.[2] === r[2]) all().delete(r[0]); write(); }
