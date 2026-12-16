import { File, Paths } from 'expo-file-system';
import { getPhoneConfiguration } from '../../config/runtime';

export type RecentCall = {
  appId: string;
  callId: string;
  id: string;
  kind: 'incoming' | 'missed' | 'outgoing';
  label: string;
  phone: string;
  timestamp: number;
};

const listeners = new Set<() => void>();
let account: string | undefined;
let recentCalls: readonly RecentCall[] = [];

function historyFile(userId: string) {
  return new File(Paths.document, `phone-${getPhoneConfiguration().appId}-${userId}.json`);
}

export function loadRecentCalls(userId?: string) {
  account = userId;
  recentCalls = [];
  if (userId) {
    const file = historyFile(userId);
    try {
      if (file.exists) {
        const saved: unknown = JSON.parse(file.textSync());
        if (Array.isArray(saved)) {
          const { appId } = getPhoneConfiguration();
          recentCalls = saved.filter((call) => call?.appId === appId).slice(0, 100);
        }
      }
    } catch {
      // An unreadable local cache can be rebuilt by subsequent calls.
    }
  }
  listeners.forEach((listener) => listener());
}

export function recordRecentCall(call: Omit<RecentCall, 'id' | 'timestamp' | 'appId'>) {
  if (!account) return;
  const item = { ...call, appId: getPhoneConfiguration().appId, id: call.callId, timestamp: Date.now() };
  recentCalls = [item, ...recentCalls.filter(({ id }) => id !== item.id)].slice(0, 100);
  try {
    const file = historyFile(account);
    if (!file.exists) file.create();
    file.write(JSON.stringify(recentCalls));
  } catch {
    // The current session can still display recents if local storage is unavailable.
  }
  listeners.forEach((listener) => listener());
}

export const getRecentCalls = () => recentCalls;

export function subscribeRecentCalls(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
