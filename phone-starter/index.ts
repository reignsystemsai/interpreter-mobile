import { registerRootComponent } from 'expo';
import { initializePhoneMedia } from '@reign/phone-engine';
import App from './App';

initializePhoneMedia();
registerRootComponent(App);
