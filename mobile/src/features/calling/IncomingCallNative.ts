import { AppState, NativeModules, PermissionsAndroid, Platform } from 'react-native';

type CallAction = { id: string; kind: 'classic' | 'translator'; action: 'answer' | 'decline' };
export const incomingCallNative = Platform.OS === 'android' ? NativeModules.InterpreterIncomingCalls as {
  startActiveCall?(id: string): Promise<void>;
  stopActiveCall?(id: string): void;
  prepareCallChannel(): Promise<void>;
  consumeAction(): Promise<CallAction | null>;
  cancelNotification(id: string): void;
  releaseLockScreen(): void;
  needsFullScreenPermission(): Promise<boolean>;
  openFullScreenSettings(): void;
} | undefined : undefined;

export function cancelIncomingCallNotification(callId: string) {
  incomingCallNative?.cancelNotification(callId);
}

export function releaseIncomingCallLockScreen() {
  incomingCallNative?.releaseLockScreen();
}

export function shouldHandleIncomingCallInApp() {
  return !incomingCallNative || AppState.currentState === 'active';
}

export async function prepareActiveCallMicrophone() {
  if (!incomingCallNative?.startActiveCall) return;
  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(permission)) return;
  if (await PermissionsAndroid.request(permission) !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new Error('Allow microphone access to connect the call.');
  }
}

export async function startActiveCall(callId: string) {
  await incomingCallNative?.startActiveCall?.(callId);
}

export function stopActiveCall(callId: string) {
  incomingCallNative?.stopActiveCall?.(callId);
}
