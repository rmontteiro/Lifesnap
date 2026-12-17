import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { getFirebaseAuth } from '../firebase';

export type AuthState = { loading: true; user: null } | { loading: false; user: User | null };

/** Current Firebase user, restored from the phone on launch. */
export function useAuthUser(): AuthState {
  const [state, setState] = useState<AuthState>({ loading: true, user: null });
  useEffect(() => onAuthStateChanged(getFirebaseAuth(), (user) => setState({ loading: false, user })), []);
  return state;
}
