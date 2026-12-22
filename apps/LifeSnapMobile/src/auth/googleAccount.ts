/**
 * Google sign-in for LifeSnap.
 *
 * The phone signs in with the Google account through the native Google
 * Sign-In SDK and hands the ID token to Firebase Auth. Firebase gives the
 * user a stable uid, which the server uses for the subscription, the AI
 * quota and the family. If the person was already using the app with a
 * temporary (anonymous) session, that session is linked to the Google
 * account so the same uid, subscription and records are kept.
 */
import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import {
  GoogleAuthProvider,
  linkWithCredential,
  signInWithCredential,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from 'firebase/auth';

declare const process: {
  env: Record<string, string | undefined>;
};

/** OAuth client of type "Web application" in the Firebase / Google Cloud project. */
export const GOOGLE_WEB_CLIENT_ID =
  process.env.GOOGLE_WEB_CLIENT_ID ?? 'demo-lifesnap-web-client.apps.googleusercontent.com';

let configured = false;

export function configureGoogleSignIn(): void {
  if (configured) return;
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
  configured = true;
}

export class GoogleSignInError extends Error {
  constructor(
    public readonly reason: 'cancelled' | 'in-progress' | 'play-services' | 'no-id-token' | 'failed',
    message: string,
    /** Technical code from Google or Firebase, shown so problems can be diagnosed. */
    public readonly code?: string,
  ) {
    super(code ? `${message} (código: ${code})` : message);
  }
}

const MESSAGES: Record<GoogleSignInError['reason'], string> = {
  cancelled: 'Login cancelado.',
  'in-progress': 'O login já está em andamento.',
  'play-services': 'Atualize o Google Play Services para entrar com o Google.',
  'no-id-token': 'O Google não devolveu a identificação da conta. Tente novamente.',
  failed: 'Não foi possível entrar com o Google. Tente novamente.',
};

function fail(reason: GoogleSignInError['reason'], code?: string): never {
  throw new GoogleSignInError(reason, MESSAGES[reason], code);
}

function errorCode(e: unknown): string | undefined {
  const code = (e as { code?: unknown } | null)?.code;
  return code === undefined || code === null ? undefined : String(code);
}

/**
 * Opens the Google account picker and signs in to Firebase with the chosen
 * account. Returns the Firebase user.
 */
export async function signInWithGoogle(auth: Auth): Promise<User> {
  configureGoogleSignIn();
  let idToken: string | null;
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) fail('cancelled');
    idToken = response.data.idToken;
  } catch (e) {
    if (e instanceof GoogleSignInError) throw e;
    if (isErrorWithCode(e)) {
      if (e.code === statusCodes.SIGN_IN_CANCELLED) fail('cancelled');
      if (e.code === statusCodes.IN_PROGRESS) fail('in-progress');
      if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) fail('play-services');
    }
    // DEVELOPER_ERROR (10) usually means the SHA-1 or the Web client ID does
    // not match the Firebase project.
    fail('failed', errorCode(e) ?? 'google');
  }
  if (!idToken) fail('no-id-token');

  const credential = GoogleAuthProvider.credential(idToken);
  const current = auth.currentUser;
  if (current?.isAnonymous) {
    try {
      const linked = await linkWithCredential(current, credential);
      return linked.user;
    } catch (e: any) {
      // This Google account already has its own LifeSnap user: use that one.
      if (e?.code !== 'auth/credential-already-in-use') fail('failed', errorCode(e) ?? 'firebase');
    }
  }
  try {
    const result = await signInWithCredential(auth, credential);
    return result.user;
  } catch (e) {
    fail('failed', errorCode(e) ?? 'firebase');
  }
}

/** Signs out of Firebase and of the Google account on this phone. */
export async function signOutGoogle(auth: Auth): Promise<void> {
  configureGoogleSignIn();
  try {
    await GoogleSignin.signOut();
  } finally {
    await firebaseSignOut(auth);
  }
}

/**
 * After the account was deleted on the server: removes the app's access to the Google account
 * (including the Drive permission) and signs out. The login no longer exists, so failures here
 * must not stop the person from leaving.
 */
export async function leaveDeletedAccount(auth: Auth): Promise<void> {
  configureGoogleSignIn();
  await GoogleSignin.revokeAccess().catch(() => undefined);
  await GoogleSignin.signOut().catch(() => undefined);
  await firebaseSignOut(auth);
}

/** True when the user signed in with Google (not a temporary session). */
export function isGoogleUser(user: User | null | undefined): user is User {
  return !!user && !user.isAnonymous && user.providerData.some((p) => p.providerId === 'google.com');
}
