import 'react-native-url-polyfill/auto';
import { registerGlobals } from '@livekit/react-native';

export { configurePhoneEngine, isPhoneBackendConfigured, type PhoneEngineConfig } from './config/runtime';
export { CallService, type CallState } from './features/calling/CallService';
export { TranslatorCallService } from './features/calling/TranslatorCallService';
export { ClassicTranslationSwitch, type TranslationChoices } from './features/calling/ClassicTranslationSwitch';
export { CALL_LANGUAGES, type CallLanguage, type CallVoice } from './features/calling/CallLanguages';
export {
  confirmPhoneRegistration, getLocalCallableIdentity, normalizePhone, requestPhoneRegistrationCode, type CallingProfile,
} from './features/calling/CallableIdentity';
export { ContactsProvider, useContacts, type InterpreterContact } from './features/contacts/ContactsProvider';
export { DIAL_KEYS, useCallHistory, useKeypad, usePhoneCalls } from './hooks';
export { registerIncomingCallPush, requestAndroidFullScreenPermission } from './services/notifications';

export function initializePhoneMedia() {
  registerGlobals({ autoConfigureAudioSession: false });
}
