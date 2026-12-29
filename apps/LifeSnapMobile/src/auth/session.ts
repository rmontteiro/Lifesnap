import { useEffect, useState } from 'react';
import { getFirebaseAuth, usingEmulators } from '../firebase';
import { adoptAiConsent } from '../privacy/consent';
import { AccountNeededError } from '../serverErrors';

/**
 * The app works without an account: everything stays on the phone. An account appears in two ways:
 * an anonymous one, created only when the first record goes to the AI, and the Google account,
 * which the person chooses to use (subscription, family, Drive).
 */

/** Stands for "the person of this phone" while there is no account. */
export const LOCAL_UID = 'local';

export const currentUid = (): string => getFirebaseAuth().currentUser?.uid ?? LOCAL_UID;

export function hasGoogleAccount(): boolean {
  const user = getFirebaseAuth().currentUser;
  // In development the emulator session stands for an account.
  return !!user && (!user.isAnonymous || usingEmulators());
}

/** hasGoogleAccount() for a screen: it is drawn again when the person signs in or out. */
export function useGoogleAccount(): boolean {
  const [, setChanges] = useState(0);
  useEffect(() => getFirebaseAuth().onIdTokenChanged?.(() => setChanges((n) => n + 1)), []);
  return hasGoogleAccount();
}

/** Uid to talk to the AI with, creating the anonymous account the first time. */
export async function ensureAiUser(): Promise<string> {
  const auth = getFirebaseAuth();
  await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser.uid;
  try {
    // Loaded only here, so the screens that just ask who is signed in do not pull the whole SDK.
    const { signInAnonymously } = require('firebase/auth') as typeof import('firebase/auth');
    const { user } = await signInAnonymously(auth);
    await adoptAiConsent(user.uid);
    return user.uid;
  } catch (e: any) {
    // Anonymous sign-in turned off in the Firebase project: only Google is left.
    if (['auth/admin-restricted-operation', 'auth/operation-not-allowed'].includes(e?.code)) throw new AccountNeededError();
    throw e;
  }
}
