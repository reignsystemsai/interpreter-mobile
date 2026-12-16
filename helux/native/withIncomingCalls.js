const fs = require('node:fs');
const path = require('node:path');
const {
  AndroidConfig, withAndroidManifest, withAppBuildGradle, withDangerousMod, withMainActivity, withMainApplication,
} = require('expo/config-plugins');
const phone = require('../phone.config');

module.exports = function withIncomingCalls(config) {
  // Android can still prebuild for placeholder UI before Firebase is provisioned.
  if (!config.android?.googleServicesFile) return config;
  const packageName = config.android.package;
  config = withAndroidManifest(config, (current) => {
    const manifest = current.modResults.manifest;
    manifest.$['xmlns:tools'] ||= 'http://schemas.android.com/tools';
    AndroidConfig.Permissions.addPermission(current.modResults, 'android.permission.USE_FULL_SCREEN_INTENT');
    AndroidConfig.Permissions.addPermission(current.modResults, 'android.permission.MANAGE_OWN_CALLS');
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(current.modResults);
    app.service ||= [];
    app.service.push({
      $: { 'android:name': 'expo.modules.notifications.service.ExpoFirebaseMessagingService', 'tools:node': 'remove' },
    }, {
      $: { 'android:name': `${packageName}.PhoneMessagingService`, 'android:exported': 'false' },
      'intent-filter': [{ action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }] }],
    }, {
      $: { 'android:name': `${packageName}.PhoneConnectionService`, 'android:permission': 'android.permission.BIND_TELECOM_CONNECTION_SERVICE', 'android:exported': 'true' },
      'intent-filter': [{ action: [{ $: { 'android:name': 'android.telecom.ConnectionService' } }] }],
    });
    app.activity ||= [];
    app.activity.push({
      $: {
        'android:name': `${packageName}.PhoneIncomingActivity`,
        'android:exported': 'false',
        'android:excludeFromRecents': 'true',
        'android:showWhenLocked': 'true',
        'android:turnScreenOn': 'true',
      },
    });
    return current;
  });
  config = withAppBuildGradle(config, (current) => {
    const dependency = "    implementation('com.google.firebase:firebase-messaging:24.0.1')\n    implementation(project(':expo-notifications'))";
    if (!current.modResults.contents.includes(dependency)) {
      current.modResults.contents = current.modResults.contents.replace(/\bdependencies\s*\{/, `dependencies {\n${dependency}`);
    }
    return current;
  });
  config = withMainActivity(config, (current) => {
    const source = current.modResults.contents;
    if (!source.includes('PhoneLockScreen.prepare(this)')) {
      if (!source.includes('super.onCreate(null)')) throw new Error('Unable to locate Expo MainActivity.onCreate.');
      current.modResults.contents = source
        .replace('super.onCreate(null)', 'PhoneLockScreen.prepare(this)\n    super.onCreate(null)')
        .replace('class MainActivity : ReactActivity() {', `class MainActivity : ReactActivity() {
  override fun onNewIntent(intent: android.content.Intent) {
    PhoneLockScreen.prepare(this)
    super.onNewIntent(intent)
  }
`);
    }
    return current;
  });
  config = withMainApplication(config, (current) => {
    if (current.modResults.language !== 'kt') throw new Error('The incoming-call plugin requires Expo’s Kotlin MainApplication.');
    const source = current.modResults.contents;
    if (!source.includes('add(PhoneIncomingPackage())')) {
      const packageList = /PackageList\(this\)\.packages\.apply\s*\{/;
      if (!packageList.test(source)) throw new Error('Unable to register the incoming-call package in MainApplication.');
      current.modResults.contents = source.replace(packageList, '$&\n              add(PhoneIncomingPackage())');
    }
    return current;
  });
  return withDangerousMod(config, ['android', async (current) => {
    const folder = path.join(current.modRequest.platformProjectRoot, 'app/src/main/java', ...packageName.split('.'));
    fs.mkdirSync(folder, { recursive: true });
    for (const filename of ['PhoneIncoming.kt', 'PhoneIncomingActivity.kt', 'PhoneConnectionService.kt']) {
      const template = fs.readFileSync(path.join(__dirname, 'android', filename), 'utf8');
      fs.writeFileSync(path.join(folder, filename),
        template.replaceAll('PHONE_APP_PACKAGE', packageName).replaceAll('PHONE_APP_ID', phone.appId));
    }
    return current;
  }]);
};
