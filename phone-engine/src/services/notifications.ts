import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { AppState, NativeModules, Platform } from 'react-native';

import { getPhoneConfiguration } from '../config/runtime';
import { CallService } from '../features/calling/CallService';
import { ensureCallableIdentity } from '../features/calling/CallableIdentity';
import { TranslatorCallService } from '../features/calling/TranslatorCallService';
import { authenticatedRequest } from './api';

const CATEGORY = 'phone-incoming-call';
const CHANNEL = 'calls';

type CallPush = {
  appId: string;
  callId: string;
  kind: 'classic' | 'translator';
  expiresAt: string | number;
  type: 'phone.incoming';
};

type NativeAction = { action: string; data: unknown };

const nativeRinging = NativeModules.PhoneIncoming as {
  takePendingAction(): Promise<NativeAction | null>;
  setFullScreenEnabled(): Promise<boolean>;
  prepareChannel(): Promise<void>;
  dismissCall(callId: string): void;
  releaseLockScreen(): void;
} | undefined;

export async function requestAndroidFullScreenPermission() {
  if (Platform.OS !== 'android' || !nativeRinging) return false;
  return nativeRinging.setFullScreenEnabled();
}

export async function registerIncomingCallPush() {
  await registerPush(true);
}

async function registerPush(prompt: boolean) {
  if (!Device.isDevice) throw new Error('Incoming push requires a physical device.');
  const profile = await ensureCallableIdentity();
  const optInKey = `phone.${profile.appId}.${profile.userId}.push`;
  if (!prompt && await SecureStore.getItemAsync(optInKey) !== 'enabled') return;
  if (Platform.OS === 'android' && nativeRinging) await nativeRinging.prepareChannel();
  else if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Incoming calls',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: 'answer', buttonTitle: 'Answer', options: { opensAppToForeground: true } },
    { identifier: 'decline', buttonTitle: 'Decline', options: { opensAppToForeground: true } },
  ]);
  const current = await Notifications.getPermissionsAsync();
  const status = current.granted || !prompt ? current : await Notifications.requestPermissionsAsync();
  if (!status.granted) {
    if (prompt) throw new Error('Allow notifications to receive incoming calls.');
    return;
  }
  const { expoProjectId } = getPhoneConfiguration();
  const useFcm = Platform.OS === 'android' && Boolean(nativeRinging);
  if (!useFcm && !expoProjectId) throw new Error('Set the app’s Expo project ID.');
  const token = useFcm
    ? (await Notifications.getDevicePushTokenAsync()).data
    : (await Notifications.getExpoPushTokenAsync({ projectId: expoProjectId })).data;
  await authenticatedRequest<void>('/push-devices', {
    method: 'PUT',
    body: JSON.stringify({ appId: profile.appId, deviceId: profile.deviceId, token, provider: useFcm ? 'fcm' : 'expo', platform: Platform.OS }),
  });
  if (prompt) await SecureStore.setItemAsync(optInKey, 'enabled');
}

function getIncomingPush(value: unknown): CallPush | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Partial<CallPush>;
  const expiry = typeof data.expiresAt === 'number' ? data.expiresAt : Number(data.expiresAt);
  if (data.type !== 'phone.incoming' || data.appId !== getPhoneConfiguration().appId
    || typeof data.callId !== 'string' || !/^[0-9a-f-]{36}$/i.test(data.callId)
    || (data.kind !== 'classic' && data.kind !== 'translator')
    || !Number.isFinite(expiry) || expiry <= Date.now()) return null;
  return data as CallPush;
}

export function dismissNativeCall(callId: string) {
  nativeRinging?.dismissCall(callId);
}

export function releaseNativeCallLockScreen() {
  nativeRinging?.releaseLockScreen();
}

export function listenForIncomingCallPush(onError: (error: unknown) => void) {
  const seen = new Set<string>();
  const handle = async (value: unknown, action: string) => {
    const push = getIncomingPush(value);
    if (!push) return false;
    const isTranslator = push.kind === 'translator';
    const controller = isTranslator ? TranslatorCallService : CallService;
    const other = isTranslator ? CallService : TranslatorCallService;
    if (other.getState().status !== 'idle') return false;
    const loaded = await controller.loadIncomingCall(push.callId, action !== 'answer' && action !== 'decline');
    if (!loaded) return false;
    const key = `${push.callId}:${action}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (action === 'answer') await controller.acceptCall();
    if (action === 'decline') await controller.declineCall();
    return action === 'answer' && controller.getState().callId === push.callId;
  };
  const onResponse = (response: Notifications.NotificationResponse) => {
    void handle(response.notification.request.content.data, response.actionIdentifier).catch(onError);
  };
  const notification = Notifications.addNotificationReceivedListener(({ request }) => {
    void handle(request.content.data, 'open').catch(onError);
  });
  const response = Notifications.addNotificationResponseReceivedListener(onResponse);
  void Notifications.getLastNotificationResponseAsync()
    .then((last) => { if (last) onResponse(last); }).catch(onError);
  let consuming = false;
  const readNativeAction = async () => {
    if (AppState.currentState !== 'active' || !nativeRinging || consuming) return;
    consuming = true;
    try {
      const pending = await nativeRinging.takePendingAction();
      if (pending && !await handle(pending.data, pending.action)) releaseNativeCallLockScreen();
    } catch (error) {
      releaseNativeCallLockScreen();
      onError(error);
    } finally {
      consuming = false;
    }
  };
  let registering = false;
  const refreshPush = async () => {
    if (registering) return;
    registering = true;
    try {
      await registerPush(false);
    } catch {
      // Opted-in installations retry when the process returns to the foreground.
    } finally {
      registering = false;
    }
  };
  const pushToken = Notifications.addPushTokenListener(() => void refreshPush());
  void readNativeAction();
  void refreshPush();
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      void readNativeAction();
      void refreshPush();
    }
  });
  const nativeTimer = nativeRinging ? setInterval(() => void readNativeAction(), 750) : undefined;
  return () => {
    notification.remove();
    response.remove();
    appState.remove();
    pushToken.remove();
    releaseNativeCallLockScreen();
    if (nativeTimer) clearInterval(nativeTimer);
  };
}
