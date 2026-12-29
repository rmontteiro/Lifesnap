/**
 * Google Drive access through the Google account the person signed in with
 * (see auth/googleAccount.ts). The app only asks for the drive.file scope:
 * it can see and change only the files it created itself (the Lifesnap_db
 * folder), never the rest of the person's Drive.
 */
import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';
import { configureGoogleSignIn } from '../auth/googleAccount';
import { t } from '../i18n';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

async function currentGoogleUser() {
  configureGoogleSignIn();
  const user = GoogleSignin.getCurrentUser();
  if (user) return user;
  const silent = await GoogleSignin.signInSilently();
  return silent.type === 'success' ? silent.data : null;
}

/** True when the signed-in Google account already allowed the Drive backup. */
export async function hasDriveAccess(): Promise<boolean> {
  const user = await currentGoogleUser();
  return !!user?.scopes?.includes(DRIVE_FILE_SCOPE);
}

/** Email of the Google account used for the backup. */
export async function driveAccountEmail(): Promise<string | undefined> {
  return (await currentGoogleUser())?.user.email ?? undefined;
}

/** Asks the person to allow the Drive backup. Returns false if they refuse. */
export async function requestDriveAccess(): Promise<boolean> {
  if (await hasDriveAccess()) return true;
  if (!(await currentGoogleUser())) throw new Error(t('Entre com sua conta Google para usar o backup.'));
  const response = await GoogleSignin.addScopes({ scopes: [DRIVE_FILE_SCOPE] });
  return !!response && isSuccessResponse(response) && response.data.scopes.includes(DRIVE_FILE_SCOPE);
}

/** OAuth access token for the Drive API (refreshed by the Google SDK). */
export async function getDriveAccessToken(): Promise<string> {
  if (!(await hasDriveAccess())) throw new Error(t('Permita o backup no Google Drive primeiro.'));
  const { accessToken } = await GoogleSignin.getTokens();
  return accessToken;
}

/** Drops a token the Drive API refused, so the next call gets a fresh one. */
export async function invalidateDriveToken(token: string): Promise<void> {
  await GoogleSignin.clearCachedAccessToken(token).catch(() => undefined);
}
