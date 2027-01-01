import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, Pressable, StyleSheet, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { lockSwitch } from './helixCore';
import { Copy, muted } from '../folder2/Design';
import { debugLog } from '../voice/debugLog';

/** How long one look at the phone counts for, before Helix asks again ahead of anything private. */
const GOOD_FOR = 10 * 60000;
/** Away this long and Helux locks. Short trips, like checking a text, don't. */
const AWAY = 60000;

/** The lock has an off switch on the server, so a Face ID problem can never shut Doug out. The phone remembers the last answer. */
const OFF = 'helux.lock.off';
let off = false;
async function readSwitch() {
  const on = await lockSwitch();
  if (on === undefined) return; // no connection: keep the last answer
  if (off === on) { off = !on; debugLog('owner.switch', { on }); }
  await (on ? SecureStore.deleteItemAsync(OFF) : SecureStore.setItemAsync(OFF, '1')).catch(() => undefined);
}

let checkedAt = 0;
let asking: Promise<boolean> | undefined;
export const ownerIsHere = () => off || checkedAt > 0 && Date.now() - checkedAt < GOOD_FOR;
/** Face ID or fingerprint, or the phone's own passcode when that doesn't work. Only one prompt at a time. */
export function confirmOwner(why: string): Promise<boolean> {
  asking ??= LocalAuthentication.getEnrolledLevelAsync()
    // A phone with no Face ID and no passcode has nothing to check, so it opens instead of trapping him.
    .then(level => level === LocalAuthentication.SecurityLevel.NONE ? { success: true as const }
      : LocalAuthentication.authenticateAsync({ promptMessage: why, cancelLabel: 'Not now', disableDeviceFallback: false }))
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
      if (now === 'active' && left.current) { const away = Date.now() - left.current; left.current = 0; if (away > AWAY) { checkedAt = 0; hide.current(); setLocked(true); } else void readSwitch().catch(() => undefined); }
    });
    return () => sub.remove();
  }, []);
  const shut = ready && locked && !onCall;
  useEffect(() => {
    if (!shut) return;
    let over = false;
    const look = async () => { await readSwitch().catch(() => undefined); if (!over && off) setLocked(false); };
    const t = setTimeout(async () => {
      if (!off) off = (await SecureStore.getItemAsync(OFF).catch(() => null)) === '1';
      if (over) return;
      if (off) setLocked(false);
      // Asked by itself once; after "Not now" it waits for a tap.
      else if (AppState.currentState === 'active') void unlock();
      void look();
    }, 350);
    const again = setInterval(() => { void look(); }, 8000); // while it's shut, the switch is checked every few seconds
    return () => { over = true; clearTimeout(t); clearInterval(again); };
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
