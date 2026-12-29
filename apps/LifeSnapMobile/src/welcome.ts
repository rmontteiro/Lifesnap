import AsyncStorage from '@react-native-async-storage/async-storage';

/** Whether the first-opening screen was already passed on this phone. */
const KEY = 'lifesnap.welcomed';

export const hasBeenWelcomed = async () => (await AsyncStorage.getItem(KEY).catch(() => null)) !== null;
export const markWelcomed = () => AsyncStorage.setItem(KEY, '1').catch(() => undefined);
