import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';
import { debugLog } from '../voice/debugLog';

export type Freshness = 'checking' | 'newest' | 'ready' | 'unknown';

/** Helux keeps himself on the newest version: looks when opened, when brought back and every couple of minutes, downloads quietly,
 *  and restarts into it only while nothing is happening. No closing and reopening. */
export function useSelfUpdate(idle: boolean, settled: () => boolean): Freshness {
  const calm = useRef(settled);
  calm.current = settled;
  const [state, setState] = useState<Freshness>('checking');
  const { isUpdatePending } = Updates.useUpdates(); // the iPhone's own download at launch can finish first
  const looking = useRef(false), logged = useRef(false);
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) { setState('unknown'); return; }
    let over = false, misses = 0, again: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      clearTimeout(again);
      if (over || looking.current || AppState.currentState !== 'active') return;
      looking.current = true;
      try {
        const found = await Updates.checkForUpdateAsync();
        if (found.isAvailable) { await Updates.fetchUpdateAsync(); debugLog('app.update', { downloaded: true }); if (!over) setState('ready'); return; }
        misses = 0;
        if (!over) setState(s => s === 'ready' ? s : 'newest');
      } catch (problem) {
        if (misses++ < 3) debugLog('app.update', { failed: String(problem).slice(0, 140) });
        if (!over) setState(s => s === 'ready' ? s : 'unknown');
      } finally {
        looking.current = false;
        if (!over) again = setTimeout(() => { void look(); }, misses && misses < 5 ? 15000 : 120000);
      }
    };
    void look();
    const sub = AppState.addEventListener('change', now => { if (now === 'active') void look(); });
    return () => { over = true; clearTimeout(again); sub.remove(); };
  }, []);
  useEffect(() => { if (isUpdatePending) setState('ready'); }, [isUpdatePending]);
  // Which version this phone is really running, so a test is never read against the wrong one.
  useEffect(() => {
    if (!idle || logged.current) return;
    logged.current = true;
    debugLog('app.version', { id: Updates.updateId ?? 'built-in', made: Updates.createdAt?.toISOString() });
  }, [idle]);
  useEffect(() => {
    if (state !== 'ready' || !idle) return;
    const t = setInterval(() => {
      if (!calm.current()) return;
      clearInterval(t);
      void Updates.reloadAsync({ reloadScreenOptions: { backgroundColor: '#000000', fade: true, spinner: { enabled: false } } })
        .catch(problem => debugLog('app.update', { restart: String(problem).slice(0, 140) }));
    }, 1500);
    return () => clearInterval(t);
  }, [state, idle]);
  return state;
}
/** "Newest · Dec 31, 10:20 PM" */
export function versionLine(state: Freshness) {
  const made = Updates.createdAt?.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return [state === 'newest' ? 'Newest' : state === 'ready' ? 'Updating' : state === 'checking' ? 'Checking' : undefined, made].filter(Boolean).join(' · ') || 'Installed';
}
