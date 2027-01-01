import { useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { debugLog } from '../voice/debugLog';
import { fitnessCall, LifestyleLocked } from '../workspace/helixCore';
import type { FitnessView } from './asks';
import { dropSaved, keepForLater, waitingRows, type FitnessRow } from './saving';
import { TRAINING_HTML } from './trainingHtml';

type FromPage = { t: 'ready' | 'close' } | { t: 'opened' | 'say'; text: string } | { t: 'put'; row: FitnessRow } | { t: 'photo'; id: string } | { t: 'add-photo'; id: string; jpeg: string };
const page = { html: TRAINING_HTML, baseUrl: 'https://helux.invalid/' };
// In the build already, as part of Expo. Keeps the screen on between sets, so the phone doesn't lock and ask for the code again.
const awake = requireOptionalNativeModule<{ activate(tag: string): Promise<void>; deactivate(tag: string): Promise<void> }>('ExpoKeepAwake');

/** His training for the day, over everything else. The page is part of the app; only his entries and photos travel. */
export function TrainingScreen({ view, turn, hidden, onOpened, onSay, onClose, onLocked }: { view: FitnessView; turn: number; hidden: boolean; onOpened: (line: string) => void; onSay: (line: string) => void; onClose: () => void; onLocked: () => void }) {
  const safe = useSafeAreaInsets(), web = useRef<WebView>(null), ready = useRef(false), alive = useRef(true), sending = useRef(false), again = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [crashed, setCrashed] = useState(0);
  const run = (name: string, ...args: unknown[]) => { if (alive.current) web.current?.injectJavaScript(`window.Training&&Training.${name}(${args.map(a => JSON.stringify(a) ?? 'null').join(',').replace(/\u2028|\u2029/g, '')});true;`); };
  const trouble = (problem: unknown, what: string) => {
    if (!alive.current) return true;
    debugLog('fitness.trouble', { what, message: String(problem).slice(0, 120) });
    if (problem instanceof LifestyleLocked) { onLocked(); return true; }
    run('failed', 'Check connection'); return false;
  };
  const save = async () => {
    if (sending.current) return;
    sending.current = true; clearTimeout(again.current);
    try {
      for (let rows = waitingRows(); rows.length; rows = waitingRows()) { const batch = rows.slice(0, 100); await fitnessCall({ op: 'save', records: batch }); dropSaved(batch); }
      run('saved');
    } catch (problem) { if (!trouble(problem, 'save') && alive.current) again.current = setTimeout(() => { void save(); }, 6000); }
    finally { sending.current = false; }
  };
  const load = async () => {
    try { const { records } = await fitnessCall<{ records: FitnessRow[] }>({ op: 'load' }); run('load', [...records, ...waitingRows()]); void save(); }
    catch (problem) { if (!trouble(problem, 'load') && alive.current) again.current = setTimeout(() => { void load(); }, 5000); }
  };
  useEffect(() => {
    alive.current = true;
    void awake?.activate('helux-training').catch(() => undefined);
    // Still training: the code he typed stays good while this screen is open.
    const pulse = setInterval(() => { if (AppState.currentState === 'active') void fitnessCall({ op: 'ping' }).catch(p => { if (p instanceof LifestyleLocked) onLocked(); }); }, 4 * 60000);
    return () => { alive.current = false; clearInterval(pulse); clearTimeout(again.current); void awake?.deactivate('helux-training').catch(() => undefined); };
  }, []);
  const asked = useRef({ view, turn }); asked.current = { view, turn };
  useEffect(() => { if (ready.current) run('open', view); }, [view, turn]);
  const hear = (data: string) => {
    let m: FromPage; try { m = JSON.parse(data) as FromPage; } catch { return; }
    if (m.t === 'ready') { ready.current = true; run('open', asked.current.view); void load(); }
    else if (m.t === 'opened') onOpened(m.text);
    else if (m.t === 'say') onSay(m.text);
    else if (m.t === 'close') onClose();
    else if (m.t === 'put') { keepForLater(m.row); void save(); }
    else if (m.t === 'photo') { const { id } = m; void fitnessCall<{ jpeg: string }>({ op: 'photo', id }).then(p => run('photo', id, p.jpeg)).catch(p => trouble(p, 'photo')); }
    else if (m.t === 'add-photo') { const { id, jpeg } = m; void fitnessCall({ op: 'add-photo', id, jpeg }).then(() => run('added', id, true)).catch(p => { run('added', id, false); trouble(p, 'add-photo'); }); }
  };
  return <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 64, backgroundColor: '#EEF5FF', display: hidden ? 'none' : 'flex' }}>
    <WebView key={crashed} ref={web} source={page} originWhitelist={['*']} javaScriptEnabled style={{ flex: 1, backgroundColor: '#EEF5FF' }}
      injectedJavaScriptBeforeContentLoaded={`(function(){var s=function(){var d=document.documentElement;if(!d)return setTimeout(s,0);d.style.setProperty('--st','${safe.top}px');d.style.setProperty('--sb','${safe.bottom}px')};s()})();true;`}
      onMessage={e => hear(e.nativeEvent.data)} onContentProcessDidTerminate={() => { ready.current = false; setCrashed(n => n + 1); }}
      onShouldStartLoadWithRequest={r => r.url === 'about:blank' || r.url.startsWith('https://helux.invalid')}
      bounces={false} overScrollMode="never" scrollEnabled={false} contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false} keyboardDisplayRequiresUserAction={false} setSupportMultipleWindows={false} allowsLinkPreview={false} />
  </View>;
}
