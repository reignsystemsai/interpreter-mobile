const fs = require('node:fs/promises');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withAppBuildGradle, withDangerousMod, withMainActivity, withMainApplication } = require('expo/config-plugins');

const expoMessagingService = 'expo.modules.notifications.service.ExpoFirebaseMessagingService';

module.exports = function withCallNotifications(config) {
  const hasFirebaseConfig = Boolean(config.android.googleServicesFile);
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    app.service ??= [];
    const installedServices = [expoMessagingService, '.IncomingCallMessagingService', '.ActiveCallService'];
    app.service = app.service.filter((service) => !installedServices.includes(service.$['android:name']));
    app.service.push({ $: {
      'android:name': '.ActiveCallService',
      'android:exported': 'false',
      'android:foregroundServiceType': 'microphone|phoneCall',
    } });
    if (hasFirebaseConfig) {
      app.service.push(
        { $: { 'android:name': expoMessagingService, 'tools:node': 'remove' } },
        {
          $: { 'android:name': '.IncomingCallMessagingService', 'android:exported': 'false' },
          'intent-filter': [{ action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }] }],
        },
      );
    }
    app.activity ??= [];
    if (!app.activity.some((activity) => activity.$['android:name'] === '.IncomingCallActivity')) {
      app.activity.push({ $: {
        'android:name': '.IncomingCallActivity',
        'android:exported': 'false',
        'android:excludeFromRecents': 'true',
        'android:taskAffinity': '',
        'android:theme': '@android:style/Theme.Material.Light.NoActionBar',
      } });
    }
    return mod;
  });
  config = withAppBuildGradle(config, (mod) => {
    const dependency = "implementation 'com.google.firebase:firebase-messaging:24.0.1'";
    const source = mod.modResults.contents;
    if (!source.includes(dependency)) {
      if (!/dependencies\s*\{/.test(source)) throw new Error('Unable to locate Android app dependencies');
      mod.modResults.contents = source.replace(/dependencies\s*\{/, `$&\n    ${dependency}`);
    }
    return mod;
  });
  config = withMainActivity(config, (mod) => {
    const source = mod.modResults.contents;
    if (!source.includes('IncomingCallBridge.prepare')) {
      if (!/super\.onCreate\(null\)/.test(source)) throw new Error('Unable to locate MainActivity.onCreate');
      mod.modResults.contents = source
        .replace('super.onCreate(null)', 'IncomingCallBridge.prepare(this)\n    super.onCreate(null)')
        .replace(/(class MainActivity : ReactActivity\(\) \{)/, '$1\n  override fun onNewIntent(intent: android.content.Intent) {\n    IncomingCallBridge.prepare(this)\n    super.onNewIntent(intent)\n  }\n');
    }
    return mod;
  });
  config = withMainApplication(config, (mod) => {
    const source = mod.modResults.contents;
    if (!source.includes('add(IncomingCallPackage())')) {
      const packages = /PackageList\(this\)\.packages\.apply \{/;
      if (!packages.test(source)) throw new Error('Unable to locate MainApplication package list');
      mod.modResults.contents = source.replace(packages, '$&\n              add(IncomingCallPackage())');
    }
    return mod;
  });
  return withDangerousMod(config, ['android', async (mod) => {
    const appPackage = mod.android.package;
    const target = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'java', ...appPackage.split('.'));
    await fs.mkdir(target, { recursive: true });
    for (const file of ['IncomingCalls.kt', 'ActiveCallService.kt']) {
      const kotlin = await fs.readFile(path.join(__dirname, 'call-notifications', file), 'utf8');
      await fs.writeFile(path.join(target, file), kotlin.replace('package ai.interpreter.mobile', `package ${appPackage}`));
    }
    return mod;
  }]);
};
