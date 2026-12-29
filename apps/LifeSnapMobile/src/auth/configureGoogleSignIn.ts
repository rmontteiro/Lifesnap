import { GoogleSignin } from '@react-native-google-signin/google-signin';

/** Kept apart from googleAccount.ts so a screen can use Google permissions without loading Firebase Auth. */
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
