import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Consent to send a record's content to the AI (LGPD art. 11, I and art. 14: it may hold health
 * data or data about children). Kept per account on the phone, with the date and the version of
 * the text the person agreed to. Raise the version when that text changes in substance: the app asks again.
 */
export const AI_CONSENT_VERSION = 2;
const key = (uid: string) => `lifesnap.aiConsent.${uid}`;

export interface AiConsent {
  version: number;
  givenAt: string;
}

export async function getAiConsent(uid: string): Promise<AiConsent | null> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(key(uid))) ?? 'null');
    return saved?.version === AI_CONSENT_VERSION && typeof saved.givenAt === 'string' ? saved : null;
  } catch {
    return null;
  }
}

export const hasAiConsent = async (uid: string) => (await getAiConsent(uid)) !== null;

export async function giveAiConsent(uid: string, now = new Date()): Promise<AiConsent> {
  const consent = { version: AI_CONSENT_VERSION, givenAt: now.toISOString() };
  await AsyncStorage.setItem(key(uid), JSON.stringify(consent));
  return consent;
}

/** Carries the consent given before there was an account over to the account created for it. */
export async function adoptAiConsent(uid: string): Promise<void> {
  const given = await AsyncStorage.getItem(key('local'));
  if (!given) return;
  await AsyncStorage.setItem(key(uid), given);
  await AsyncStorage.removeItem(key('local'));
}

export async function withdrawAiConsent(uid: string): Promise<void> {
  await AsyncStorage.removeItem(key(uid));
}
