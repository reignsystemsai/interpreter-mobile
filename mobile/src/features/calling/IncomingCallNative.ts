import { NativeModules, Platform } from 'react-native';

type CallAction = { id: string; kind: 'classic' | 'translator'; action: 'answer' | 'decline' };
export const incomingCallNative = Platform.OS === 'android' ? NativeModules.InterpreterIncomingCalls as {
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
