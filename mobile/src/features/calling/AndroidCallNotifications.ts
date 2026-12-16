import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Alert, AppState, DeviceEventEmitter } from 'react-native';

import { authenticatedRequest } from '../../services/api';
import { CallService } from './CallService';
import { TranslatorCallService } from './TranslatorCallService';
import { getLocalCallableIdentity } from './CallableIdentity';

import { incomingCallNative } from './IncomingCallNative';

const PROMPT_KEY = 'interpreter.calling.notification_permissions_requested';

export function startAndroidCallNotifications(isHandoffPending: () => boolean) {
  if (!incomingCallNative) return;
  const calls = incomingCallNative;
  let registering = false;
  let handlingAction = false;

  async function register() {
    if (registering) return;
    registering = true;
    try {
      await calls.prepareCallChannel();
      const identity = await getLocalCallableIdentity();
      const projectId = Constants.expoConfig?.extra?.eas?.projectId;
      if (!identity || !projectId) return;
      let permissions = await Notifications.getPermissionsAsync();
      const firstPrompt = (await SecureStore.getItemAsync(PROMPT_KEY)) !== 'true';
      if (firstPrompt) {
        await SecureStore.setItemAsync(PROMPT_KEY, 'true');
        if (!permissions.granted && permissions.canAskAgain) permissions = await Notifications.requestPermissionsAsync();
      }
      const { deviceId, phoneE164: phone, email } = identity;
      const token = permissions.granted ? (await Notifications.getExpoPushTokenAsync({ projectId })).data : null;
      await authenticatedRequest('/api/call-push/device', {
        method: 'PUT',
        body: JSON.stringify({ deviceId, phone, email, token }),
      });
      if (firstPrompt && permissions.granted && await calls.needsFullScreenPermission()) {
        Alert.alert('Show calls on the lock screen', 'Allow full-screen notifications for incoming Interpreter calls.', [
          { text: 'Later', style: 'cancel' },
          { text: 'Open settings', onPress: () => calls.openFullScreenSettings() },
        ]);
      }
    } catch {
      // A later foreground transition or token refresh retries registration.
    } finally {
      registering = false;
    }
  }

  async function handleAction() {
    if (handlingAction) return;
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
  const actions = DeviceEventEmitter.addListener('interpreterIncomingCallAction', () => void handleAction());
  const tokens = Notifications.addPushTokenListener(() => void register());
  void handleAction();
  void register();
  return () => {
    app.remove();
    actions.remove();
    tokens.remove();
    calls.releaseLockScreen();
  };
}
