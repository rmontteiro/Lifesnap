import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { linkWithCredential, signInWithCredential, signOut } from 'firebase/auth';
import { GoogleSignInError, isGoogleUser, signInWithGoogle, signOutGoogle } from '../src/auth/googleAccount';

jest.mock('firebase/auth', () => ({
  GoogleAuthProvider: { credential: jest.fn((idToken: string) => ({ providerId: 'google.com', idToken })) },
  linkWithCredential: jest.fn(),
  signInWithCredential: jest.fn(),
  signOut: jest.fn().mockResolvedValue(undefined),
}));

const g = GoogleSignin as unknown as Record<string, jest.Mock>;
const googleUser = { uid: 'g1', isAnonymous: false, providerData: [{ providerId: 'google.com' }] };

beforeEach(() => {
  jest.clearAllMocks();
  g.signIn.mockResolvedValue({ type: 'success', data: { idToken: 'id-token' } });
  (signInWithCredential as jest.Mock).mockResolvedValue({ user: googleUser });
});

test('signs in to Firebase with the Google ID token', async () => {
  const user = await signInWithGoogle({ currentUser: null } as any);
  expect(user.uid).toBe('g1');
  expect(signInWithCredential).toHaveBeenCalledWith(expect.anything(), { providerId: 'google.com', idToken: 'id-token' });
  expect(linkWithCredential).not.toHaveBeenCalled();
});

test('keeps the uid of a temporary session by linking it to Google', async () => {
  const anon = { uid: 'anon', isAnonymous: true };
  (linkWithCredential as jest.Mock).mockResolvedValue({ user: { ...googleUser, uid: 'anon' } });
  const user = await signInWithGoogle({ currentUser: anon } as any);
  expect(user.uid).toBe('anon');
  expect(signInWithCredential).not.toHaveBeenCalled();
});

test('uses the existing account when the Google account is already linked elsewhere', async () => {
  (linkWithCredential as jest.Mock).mockRejectedValue({ code: 'auth/credential-already-in-use' });
  const user = await signInWithGoogle({ currentUser: { isAnonymous: true } } as any);
  expect(user.uid).toBe('g1');
});

test('reports cancel, missing token and Play Services problems', async () => {
  g.signIn.mockResolvedValueOnce({ type: 'cancelled', data: null });
  await expect(signInWithGoogle({ currentUser: null } as any)).rejects.toMatchObject({ reason: 'cancelled' });

  g.signIn.mockResolvedValueOnce({ type: 'success', data: { idToken: null } });
  await expect(signInWithGoogle({ currentUser: null } as any)).rejects.toMatchObject({ reason: 'no-id-token' });

  g.hasPlayServices.mockRejectedValueOnce({ code: 'PLAY_SERVICES_NOT_AVAILABLE' });
  const err = await signInWithGoogle({ currentUser: null } as any).catch((e) => e);
  expect(err).toBeInstanceOf(GoogleSignInError);
  expect(err.reason).toBe('play-services');
  expect(err.message).toContain('Google Play Services');
});

test('says when there is no internet, whoever noticed it', async () => {
  g.signIn.mockRejectedValueOnce({ code: '7' });
  await expect(signInWithGoogle({ currentUser: null } as any)).rejects.toMatchObject({ reason: 'offline' });
  (signInWithCredential as jest.Mock).mockRejectedValueOnce({ code: 'auth/network-request-failed' });
  await expect(signInWithGoogle({ currentUser: null } as any)).rejects.toMatchObject({ reason: 'offline' });
});

test('signs out of Google and Firebase', async () => {
  await signOutGoogle({} as any);
  expect(g.signOut).toHaveBeenCalled();
  expect(signOut).toHaveBeenCalled();
});

test('only Google accounts count as signed in with Google', () => {
  expect(isGoogleUser(googleUser as any)).toBe(true);
  expect(isGoogleUser({ isAnonymous: true, providerData: [] } as any)).toBe(false);
  expect(isGoogleUser(null)).toBe(false);
});
