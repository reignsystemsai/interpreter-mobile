import { createElement } from 'react';
import { registerRootComponent } from 'expo';
import { initializePhoneMedia } from '@reign/phone-engine';
import App from './App';
import { useAndroidRinging } from './src/AndroidRinging';

initializePhoneMedia();
function HeluxRoot() {
  useAndroidRinging();
  return createElement(App);
}

registerRootComponent(HeluxRoot);
