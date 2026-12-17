import { getSupabase } from '@reign/phone-engine/src/services/supabase';
import { Platform } from 'react-native';

/** Private voice diagnostics for the owner's phones (table helux_debug_events; only the user can read their rows). */
let sent = 0;
export function debugLog(kind: string, detail: Record<string, unknown> = {}) {
  if (sent++ > 400) return; // keep it small
  try {
    void getSupabase().from('helux_debug_events').insert({ platform: `${Platform.OS} ${Platform.Version}`, kind, detail })
      .then(() => undefined, () => undefined);
  } catch { /* never let diagnostics break the app */ }
}
