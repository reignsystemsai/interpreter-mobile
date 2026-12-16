import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Alert, AppState, DeviceEventEmitter, Platform } from 'react-native';

import { authenticatedRequest } from '../../services/api';
import { CallService } from './CallService';
import { TranslatorCallService } from './TranslatorCallService';
import { getLocalCallableIdentity } from './CallableIdentity';

import { incomingCallNative } from './IncomingCallNative';

const PROMPT_KEY = 'interpreter.calling.notification_permissions_requested';

const FULL_SCREEN_PROMPT_KEY = 'interpreter.calling.full_screen_permission_requested';
let androidSetup: Promise<void> | undefined;

export function initializeAndroidCallNotifications() {
  if (Platform.OS !== 'android') return;
  androidSetup ??= prepareAndroidCallNotifications().catch((error) => {
    androidSetup = undefined;
    console.warn('[CallPush] Android notification setup failed', error instanceof Error ? error.message : 'Unknown error');
  });
  return androidSetup;
}

async function prepareAndroidCallNotifications() {
  if (incomingCallNative) await incomingCallNative.prepareCallChannel();
  else {
    await Notifications.setNotificationChannelAsync('calls', {
      name: 'Incoming calls',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      enableVibrate: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }

  let permissions = await Notifications.getPermissionsAsync();
  if ((await SecureStore.getItemAsync(PROMPT_KEY)) !== 'true') {
    if (!permissions.granted && permissions.canAskAgain) permissions = await Notifications.requestPermissionsAsync();
    await SecureStore.setItemAsync(PROMPT_KEY, 'true');
  }

  const calls = incomingCallNative;
  if (permissions.granted && calls && await calls.needsFullScreenPermission()
    && (await SecureStore.getItemAsync(FULL_SCREEN_PROMPT_KEY)) !== 'true') {
    await SecureStore.setItemAsync(FULL_SCREEN_PROMPT_KEY, 'true');
    Alert.alert('Show calls on the lock screen', 'Allow full-screen notifications for incoming Interpreter calls.', [
      { text: 'Later', style: 'cancel' },
      { text: 'Open settings', onPress: () => calls.openFullScreenSettings() },
    ]);
  }
}

export function startCallNotifications(isHandoffPending: () => boolean) {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
  const calls = incomingCallNative;
  let registered = false;
  let registering = false;
  let disposed = false;
  let attempts = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let handlingAction = false;

  function scheduleRetry() {
    if (disposed || registered || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void register();
    }, Math.min(60_000, 3000 * ++attempts));
  }

  async function register() {
    if (disposed || registering) return;
    registering = true;
    try {
      await initializeAndroidCallNotifications();
      const identity = await getLocalCallableIdentity();
      const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
      if (disposed) return;
      if (!identity || !projectId) {
        scheduleRetry();
        return;
      }
      let permissions = await Notifications.getPermissionsAsync();
      if (Platform.OS === 'ios' && (await SecureStore.getItemAsync(PROMPT_KEY)) !== 'true') {
        if (!permissions.granted && permissions.canAskAgain) permissions = await Notifications.requestPermissionsAsync();
        await SecureStore.setItemAsync(PROMPT_KEY, 'true');
      }
      const { deviceId, phoneE164: phone, email } = identity;
      const token = permissions.granted ? (await Notifications.getExpoPushTokenAsync({ projectId })).data : null;
      if (disposed) return;
      await authenticatedRequest('/api/call-push/device', {
        method: 'PUT',
        body: JSON.stringify({ deviceId, phone, email, token }),
      });
      registered = Boolean(token);
      if (registered) {
        attempts = 0;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
      } else {
        console.warn('[CallPush] registration returned no token: notification permission is unavailable');
        scheduleRetry();
      }
    } catch (error) {
      registered = false;
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.warn('[CallPush] registration failed', message.replace(/(?:Exponent|Expo)PushToken\[[^\]]+\]/g, '[redacted]'));
      scheduleRetry();
    } finally {
      registering = false;
    }
  }

  async function handleAction() {
    if (!calls || handlingAction) return;
    handlingAction = true;
    try {
      for (let action = await calls.consumeAction(); action; action = await calls.consumeAction()) {
        const controller = action.kind === 'classic' ? CallService : TranslatorCallService;
        const other = action.kind === 'classic' ? TranslatorCallService : CallService;
        let answered = false;
        try {
          if (isHandoffPending() || other.getState().status !== 'idle') continue;
          answered = await controller.handleIncomingNotification(action.id, action.action);
        } catch (error) {
          Alert.alert('Unable to open call', error instanceof Error ? error.message : 'Please try again.');
        } finally {
          if (!answered) calls.releaseLockScreen();
        }
      }
    } finally {
      handlingAction = false;
    }
  }

  const app = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    void handleAction();
    void register();
  });
  const actions = calls && DeviceEventEmitter.addListener('interpreterIncomingCallAction', () => void handleAction());
  const tokens = Notifications.addPushTokenListener(() => void register());
  void handleAction();
  void register();
  return () => {
    disposed = true;
    if (retryTimer) clearTimeout(retryTimer);
    app.remove();
    actions?.remove();
    tokens.remove();
    calls?.releaseLockScreen();
  };
}
