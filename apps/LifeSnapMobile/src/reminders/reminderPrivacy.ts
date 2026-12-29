import AsyncStorage from '@react-native-async-storage/async-storage';

/** "Esconder o conteúdo dos avisos": appointments and amounts stay off the lock screen. */
const KEY = 'lifesnap.reminders.private.v1';

export async function hidesReminderContent(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY).catch(() => null)) === '1';
}

export async function setHideReminderContent(hide: boolean): Promise<void> {
  await AsyncStorage.setItem(KEY, hide ? '1' : '0');
}
