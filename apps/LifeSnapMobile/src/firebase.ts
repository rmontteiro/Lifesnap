declare const process: {
  env: Record<string, string | undefined>;
};

import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  connectAuthEmulator,
  signInAnonymously,
  type Auth,
  type Persistence,
} from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getFunctions,
  connectFunctionsEmulator,
  type Functions,
} from 'firebase/functions';
import { t } from './i18n';

// Config is injected via Babel constants (babel.config.js) / env so no real
// API key is committed to the repository. Emulator demo project by default.
const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY ?? 'demo-lifesnap-api-key',
  authDomain: process.env.FIREBASE_AUTH_DOMAIN ?? 'demo-lifesnap.firebaseapp.com',
  projectId: process.env.FIREBASE_PROJECT_ID ?? 'demo-lifesnap',
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET ?? 'demo-lifesnap.appspot.com',
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID ?? '000000000000',
  appId: process.env.FIREBASE_APP_ID ?? '1:000000000000:android:0000000000000000',
};

let app: FirebaseApp | undefined;
let auth: Auth | undefined;
let functions: Functions | undefined;

export function getFirebaseApp(): FirebaseApp {
  if (!app) {
    app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  return app;
}

/**
 * Keeps the login on the phone between app launches. The React Native build
 * of firebase/auth exports getReactNativePersistence, but the default type
 * definitions do not declare it, so it is loaded through require.
 */
function createAuth(firebaseApp: FirebaseApp): Auth {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('firebase/auth') as {
      getReactNativePersistence?: (storage: typeof AsyncStorage) => Persistence;
    };
    if (rn.getReactNativePersistence) {
      return initializeAuth(firebaseApp, { persistence: rn.getReactNativePersistence(AsyncStorage) });
    }
  } catch (e: any) {
    // Only "already initialized" (fast refresh) falls back to the existing
    // instance; a bad config (e.g. auth/invalid-api-key) must surface.
    if (e?.code !== 'auth/already-initialized') throw e;
  }
  return getAuth(firebaseApp);
}

export function getFirebaseAuth(): Auth {
  if (!auth) {
    auth = createAuth(getFirebaseApp());
    if (usingEmulators()) {
      const host = process.env.LIFESNAP_EMULATOR_HOST ?? 'localhost';
      connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    }
  }
  return auth;
}

/**
 * Full address of the server functions. The region alone ('us-central1') does not work on the
 * phone: React Native's URL accepts it as if it were a web address, so the Firebase SDK takes it
 * for a custom domain and calls '/analyzeRecord' with no server name. No request ever leaves.
 */
function functionsOrigin(): string {
  return `https://us-central1-${firebaseConfig.projectId}.cloudfunctions.net`;
}

export function getFirebaseFunctions(): Functions {
  if (!functions) {
    functions = getFunctions(getFirebaseApp(), functionsOrigin());
    if (usingEmulators()) {
      const host = process.env.LIFESNAP_EMULATOR_HOST ?? 'localhost';
      connectFunctionsEmulator(functions, host, 5001);
    }
  }
  return functions;
}

export class NotSignedInError extends Error {
  constructor() {
    super(t('Entre com sua conta Google para continuar.'));
  }
}

/** True when the app talks to the local Firebase emulators (development only). */
export function usingEmulators(): boolean {
  return process.env.LIFESNAP_USE_EMULATORS === 'true';
}

/**
 * Returns the uid of the signed-in user. In production the user must have
 * signed in with Google (see auth/googleAccount.ts). Only with the emulators
 * a temporary anonymous session is created, so development works offline.
 */
export async function ensureSignedIn(): Promise<string> {
  const a = getFirebaseAuth();
  await a.authStateReady();
  if (a.currentUser) return a.currentUser.uid;
  if (!usingEmulators()) throw new NotSignedInError();
  const cred = await signInAnonymously(a);
  return cred.user.uid;
}
