import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { parseDayKey } from '@/lib/dates';

import { isTask, type Note } from './model';
import { useNotes } from './store';

const CHANNEL = 'task-reminders';
const PREFIX = 'task-';
const native = Platform.OS !== 'web';

if (native) {
  // A reminder that comes while the app is open still shows as a banner.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Asks once to show notifications; true when reminders can ring. */
export async function allowReminders(): Promise<boolean> {
  if (!native) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** The reminders the notes ask for: open, planned tasks marked `remind`, still ahead. */
function wanted(notes: Note[], now: number): Map<string, { at: number; text: string }> {
  const out = new Map<string, { at: number; text: string }>();
  for (const note of notes) {
    if (!note.day) continue;
    const midnight = parseDayKey(note.day);
    for (const block of note.blocks) {
      if (!block.remind || block.done || !isTask(block) || typeof block.start !== 'number') continue;
      const at = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate(), 0, block.start).getTime();
      if (at > now) out.set(PREFIX + block.id, { at, text: block.text.trim() || 'Feladat' });
    }
  }
  return out;
}

/** Keeps the scheduled task reminders in step with the notes (Android and iOS only). */
export function useReminderSync() {
  const notes = useNotes();

  useEffect(() => {
    if (!native) return;
    const timer = setTimeout(async () => {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync(CHANNEL, {
            name: 'Feladat-emlékeztetők',
            importance: AndroidImportance.HIGH,
          });
        }
        const want = wanted(notes, Date.now());
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        const have = new Map(scheduled.filter((n) => n.identifier.startsWith(PREFIX)).map((n) => [n.identifier, n]));
        for (const [id, request] of have) {
          const w = want.get(id);
          const data = request.content.data as { at?: number; text?: string } | undefined;
          if (!w || data?.at !== w.at || data?.text !== w.text) await Notifications.cancelScheduledNotificationAsync(id);
          else want.delete(id);
        }
        for (const [identifier, { at, text }] of want) {
          await Notifications.scheduleNotificationAsync({
            identifier,
            content: { title: text, body: 'Most kezdődik a napirended szerint.', data: { at, text } },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
          });
        }
      } catch {
        // No permission or no native module (e.g. an old build): the plan itself still works.
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [notes]);
}
