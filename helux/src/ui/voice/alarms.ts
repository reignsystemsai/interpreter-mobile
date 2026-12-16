import * as Notifications from 'expo-notifications';
import { File, Paths } from 'expo-file-system';

/** Simple daily alarms (time + label), delivered as local notifications with sound. */
export type Alarm = { id: string; hour: number; minute: number; label: string; on: boolean; notificationId?: string };
const file = () => new File(Paths.document, 'helux-alarms.json');

export function loadAlarms(): Alarm[] {
  try { const f = file(); return f.exists ? JSON.parse(f.textSync()) as Alarm[] : []; } catch { return []; }
}
function save(alarms: Alarm[]) { const f = file(); if (!f.exists) f.create(); f.write(JSON.stringify(alarms)); }

async function schedule(a: Alarm) {
  return Notifications.scheduleNotificationAsync({
    content: { title: 'Helux alarm', body: a.label || 'Alarm', sound: true, interruptionLevel: 'timeSensitive' },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: a.hour, minute: a.minute },
  });
}

export async function addAlarm(hour: number, minute: number, label: string): Promise<Alarm[]> {
  const perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) throw new Error('Allow notifications so your alarms can ring.');
  const alarm: Alarm = { id: `${Date.now()}`, hour, minute, label, on: true };
  alarm.notificationId = await schedule(alarm);
  const next = [...loadAlarms(), alarm].sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
  save(next);
  return next;
}

export async function toggleAlarm(id: string): Promise<Alarm[]> {
  const next = await Promise.all(loadAlarms().map(async a => {
    if (a.id !== id) return a;
    if (a.on && a.notificationId) await Notifications.cancelScheduledNotificationAsync(a.notificationId).catch(() => undefined);
    const on = !a.on;
    return { ...a, on, notificationId: on ? await schedule(a) : undefined };
  }));
  save(next);
  return next;
}

export async function removeAlarm(id: string): Promise<Alarm[]> {
  const a = loadAlarms().find(x => x.id === id);
  if (a?.notificationId) await Notifications.cancelScheduledNotificationAsync(a.notificationId).catch(() => undefined);
  const next = loadAlarms().filter(x => x.id !== id);
  save(next);
  return next;
}

export const ZONES: [string, string][] = [
  ['auto', 'Automatic (this phone)'], ['America/New_York', 'Eastern — New York, Miami'], ['America/Chicago', 'Central — Chicago'],
  ['America/Denver', 'Mountain — Denver'], ['America/Los_Angeles', 'Pacific — Los Angeles'], ['America/Phoenix', 'Arizona'],
  ['America/Anchorage', 'Alaska'], ['Pacific/Honolulu', 'Hawaii'], ['America/Puerto_Rico', 'Atlantic — Puerto Rico'],
  ['America/Bogota', 'Colombia — Bogotá, Cartagena'], ['America/Mexico_City', 'Mexico City'], ['Europe/London', 'London'],
  ['Europe/Madrid', 'Madrid, Paris, Berlin'], ['Asia/Dubai', 'Dubai'], ['Asia/Tokyo', 'Tokyo'],
];
