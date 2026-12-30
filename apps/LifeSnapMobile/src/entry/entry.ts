import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, NativeModules } from 'react-native';
import { reminderWaiting } from '../reminders/openFromReminder';
import { sharedWaiting } from '../share/incoming';

/** The build whose entry screen was already passed on this phone. */
const KEY = 'lifesnap.entry.version';
/** Written by versions up to 1.2, which had another first opening. */
const OLD_KEY = 'lifesnap.welcomed';

/** Goes up with every update. The same text for all when the native side does not say. */
async function appVersion(): Promise<string> {
  try {
    return String((await NativeModules.LifeSnapShare?.version()) ?? 'unknown');
  } catch {
    return 'unknown';
  }
}

export interface EntryState {
  /** This build's entry screen was already passed. */
  seen: boolean;
  /** An earlier build was used on this phone: this is an update, not a first installation. */
  usedBefore: boolean;
}

export async function readEntry(): Promise<EntryState> {
  const [version, last, old] = await Promise.all([
    appVersion(),
    AsyncStorage.getItem(KEY).catch(() => null),
    AsyncStorage.getItem(OLD_KEY).catch(() => null),
  ]);
  return { seen: last === version, usedBefore: last !== null || old !== null };
}

export async function markEntrySeen(): Promise<void> {
  await AsyncStorage.setItem(KEY, await appVersion()).catch(() => undefined);
}

/** Opened from a reminder, the widget's "+" or another app's "Compartilhar": the news can wait. */
export async function openedForSomething(): Promise<boolean> {
  const [reminder, shared, url] = await Promise.all([
    reminderWaiting(),
    sharedWaiting(),
    Linking.getInitialURL().catch(() => null),
  ]);
  return reminder || shared || !!url;
}
