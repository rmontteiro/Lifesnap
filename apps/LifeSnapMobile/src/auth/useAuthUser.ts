import { useEffect, useState } from 'react';
import { onIdTokenChanged, type User } from 'firebase/auth';
import { getFirebaseAuth } from '../firebase';

export type AuthState =
  | { loading: true; user: null; error: null }
  | { loading: false; user: User | null; error: null }
  | { loading: false; user: null; error: string };

/**
 * Current Firebase user, restored from the phone on launch. Also told when an anonymous account
 * turns into a Google one, which keeps the same user. If Firebase cannot
 * start (for example a build without the production config), the error is
 * returned instead of crashing the app.
 */
export function useAuthUser(): AuthState {
  const [state, setState] = useState<AuthState>({ loading: true, user: null, error: null });
  useEffect(() => {
    try {
      return onIdTokenChanged(getFirebaseAuth(), (user) => setState({ loading: false, user, error: null }));
    } catch (e: any) {
      setState({ loading: false, user: null, error: e?.code ?? e?.message ?? 'unknown' });
      return undefined;
    }
  }, []);
  return state;
}
