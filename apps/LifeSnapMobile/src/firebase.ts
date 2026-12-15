declare const process: {
  env: Record<string, string | undefined>;
};

import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  signInAnonymously,
  type Auth,
} from 'firebase/auth';
import {
  getFunctions,
  connectFunctionsEmulator,
  type Functions,
} from 'firebase/functions';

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

export function getFirebaseAuth(): Auth {
  if (!auth) {
    auth = getAuth(getFirebaseApp());
    if (process.env.LIFESNAP_USE_EMULATORS === 'true') {
      const host = process.env.LIFESNAP_EMULATOR_HOST ?? 'localhost';
      connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    }
  }
  return auth;
}

export function getFirebaseFunctions(): Functions {
  if (!functions) {
    functions = getFunctions(getFirebaseApp(), 'us-central1');
    if (process.env.LIFESNAP_USE_EMULATORS === 'true') {
      const host = process.env.LIFESNAP_EMULATOR_HOST ?? 'localhost';
      connectFunctionsEmulator(functions, host, 5001);
    }
  }
  return functions;
}

export async function ensureSignedIn(): Promise<string> {
  const a = getFirebaseAuth();
  if (a.currentUser) return a.currentUser.uid;
  const cred = await signInAnonymously(a);
  return cred.user.uid;
}
