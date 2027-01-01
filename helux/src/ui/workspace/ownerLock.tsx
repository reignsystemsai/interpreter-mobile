import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, Pressable, StyleSheet, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { Copy, muted } from '../folder2/Design';
import { debugLog } from '../voice/debugLog';

/** How long one look at the phone counts for, before Helix asks again ahead of anything private. */
const GOOD_FOR = 10 * 60000;
/** Away this long and Helux locks. Short trips, like checking a text, don't. */
const AWAY = 60000;

let checkedAt = 0;
let asking: Promise<boolean> | undefined;
export const ownerIsHere = () => checkedAt > 0 && Date.now() - checkedAt < GOOD_FOR;
/** Face ID or fingerprint, or the phone's own passcode when that doesn't work. Only one prompt at a time. */
export function confirmOwner(why: string): Promise<boolean> {
  asking ??= LocalAuthentication.authenticateAsync({ promptMessage: why, cancelLabel: 'Not now', disableDeviceFallback: false })
    .then(r => { if (r.success) checkedAt = Date.now(); debugLog('owner.check', { ok: r.success, why: r.success ? undefined : r.error }); return r.success; })
    .catch(problem => { debugLog('owner.check', { ok: false, why: String(problem).slice(0, 120) }); return false; })
    .finally(() => { asking = undefined; });
  return asking;
}

/** Locked when Helux is opened and after he's been put away for a minute. A call you're on or that is ringing is never blocked. */
export function useOwnerLock(ready: boolean, onCall: boolean, onLock: () => void) {
  const [locked, setLocked] = useState(true);
  const left = useRef(0), hide = useRef(onLock);
  hide.current = onLock;
  const unlock = useCallback(async () => { if (await confirmOwner('Unlock Helux')) setLocked(false); }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', now => {
      if (now === 'background') left.current = Date.now();
      // The Face ID box itself makes the app "inactive", never "background", so it can't lock him again.
      if (now === 'active' && left.current) { const away = Date.now() - left.current; left.current = 0; if (away > AWAY) { checkedAt = 0; hide.current(); setLocked(true); } }
    });
    return () => sub.remove();
  }, []);
  const shut = ready && locked && !onCall;
  useEffect(() => {
    if (!shut) return;
    // Asked by itself once; after "Not now" it waits for a tap.
    const t = setTimeout(() => { if (AppState.currentState === 'active') void unlock(); }, 350);
    return () => clearTimeout(t);
  }, [shut, unlock]);
  return { locked: ready && locked, shut, unlock };
}

export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Unlock Helux" onPress={onUnlock}
    style={[StyleSheet.absoluteFill, { zIndex: 999, elevation: 999, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }]}>
    <Image source={require('../../../assets/H_Blue.png')} style={{ width: 132, height: 132, borderRadius: 30 }} />
    <View style={{ marginTop: 28, alignItems: 'center' }}><Copy medium size={19}>Helux is locked</Copy><Copy size={15} color={muted}>Tap to unlock</Copy></View>
  </Pressable>;
}
