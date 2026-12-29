import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';
import { configureGoogleSignIn } from '../auth/configureGoogleSignIn';
import { t } from '../i18n';

/**
 * Creates a Google Meet room in the person's own account and returns its address. The permission
 * (only rooms this app creates) is asked the first time the person taps the button.
 */
export const MEET_SCOPE = 'https://www.googleapis.com/auth/meetings.space.created';
const SPACES_URL = 'https://meet.googleapis.com/v2/spaces';

/** Null = the person did not allow it. */
export async function createMeetRoom(): Promise<string | null> {
  configureGoogleSignIn();
  let user = GoogleSignin.getCurrentUser();
  if (!user) {
    const silent = await GoogleSignin.signInSilently();
    user = silent.type === 'success' ? silent.data : null;
  }
  if (!user) throw new Error(t('Entre com sua conta Google para criar a sala.'));
  if (!user.scopes?.includes(MEET_SCOPE)) {
    const response = await GoogleSignin.addScopes({ scopes: [MEET_SCOPE] });
    if (!response || !isSuccessResponse(response) || !response.data.scopes.includes(MEET_SCOPE)) return null;
  }
  const { accessToken } = await GoogleSignin.getTokens();
  let resp: Response;
  try {
    resp = await fetch(SPACES_URL, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: '{}' });
  } catch {
    throw new Error(t('Sem conexão com o Google Meet. Verifique a internet.'));
  }
  if (!resp.ok) {
    if (resp.status === 401) await GoogleSignin.clearCachedAccessToken(accessToken).catch(() => undefined);
    throw new Error(t('O Google Meet recusou o pedido ({0}). Você ainda pode colar um link no campo.', resp.status));
  }
  const { meetingUri } = (await resp.json()) as { meetingUri?: unknown };
  if (typeof meetingUri !== 'string' || !meetingUri.startsWith('https://meet.google.com/')) throw new Error(t('O Google Meet não devolveu o endereço da sala.'));
  return meetingUri;
}
