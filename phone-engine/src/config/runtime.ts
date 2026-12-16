export type PhoneEngineConfig = {
  appId: string;
  apiBaseUrl?: string;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  expoProjectId?: string;
};

let configuration: Readonly<PhoneEngineConfig> | undefined;

export function configurePhoneEngine(config: PhoneEngineConfig) {
  if (!/^[a-z][a-z0-9-]{1,62}$/.test(config.appId)) throw new Error('Set a valid phone appId.');
  const next = Object.freeze({ ...config });
  if (configuration && JSON.stringify(next) !== JSON.stringify(configuration)) {
    throw new Error('The phone engine supports one app configuration per process.');
  }
  configuration ??= next;
}

export function getPhoneConfiguration() {
  if (!configuration) throw new Error('Configure the phone engine before using it.');
  return configuration;
}

export function isPhoneBackendConfigured() {
  const { apiBaseUrl, supabaseUrl, supabasePublishableKey } = getPhoneConfiguration();
  return Boolean(apiBaseUrl && supabaseUrl && supabasePublishableKey);
}
