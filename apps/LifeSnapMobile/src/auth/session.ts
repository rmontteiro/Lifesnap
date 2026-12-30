import { useEffect, useState } from 'react';
import { getFirebaseAuth, usingEmulators } from '../firebase';
import { AccountNeededError } from '../serverErrors';

/**
 * The app is used with a Google account: without one, only the entry screen is shown (App.tsx).
 * Up to version 1.2 it also worked without one, with an anonymous account for the AI. Signing in
 * keeps the records and turns that anonymous account into the Google one.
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

/** Uid to talk to the server with. */
export async function ensureAiUser(): Promise<string> {
  const auth = getFirebaseAuth();
  await auth.authStateReady();
  if (!hasGoogleAccount()) throw new AccountNeededError();
  return auth.currentUser!.uid;
}
