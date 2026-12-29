import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { Platform } from 'react-native';

/** Kept apart from googleAccount.ts so a screen can use Google permissions without loading Firebase Auth. */
declare const process: {
  env: Record<string, string | undefined>;
};

/** OAuth client of type "Web application" in the Firebase / Google Cloud project. */
export const GOOGLE_WEB_CLIENT_ID =
  process.env.GOOGLE_WEB_CLIENT_ID ?? 'demo-lifesnap-web-client.apps.googleusercontent.com';

/** OAuth client of the iPhone app. Without it Google sign-in is not offered to iOS by Google. */
export const GOOGLE_IOS_CLIENT_ID = process.env.GOOGLE_IOS_CLIENT_ID;

/** False on an iPhone build made without its client id: asking Google to sign in would crash. */
export const googleSignInAvailable = () => Platform.OS !== 'ios' || !!GOOGLE_IOS_CLIENT_ID;

let configured = false;

export function configureGoogleSignIn(): void {
  if (configured || !googleSignInAvailable()) return;
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    ...(Platform.OS === 'ios' ? { iosClientId: GOOGLE_IOS_CLIENT_ID } : {}),
  });
  configured = true;
}
