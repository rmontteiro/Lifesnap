import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { DRIVE_FILE_SCOPE, getDriveAccessToken, hasDriveAccess, requestDriveAccess } from '../src/drive/driveAccess';

jest.mock('firebase/auth', () => ({}));
const g = GoogleSignin as unknown as Record<string, jest.Mock>;
const user = (scopes: string[]) => ({ user: { email: 'pessoa@example.com' }, scopes, idToken: 't' });

beforeEach(() => jest.clearAllMocks());

test('asks only for the drive.file scope when it is missing', async () => {
  g.getCurrentUser.mockReturnValue(user(['email']));
  g.addScopes.mockResolvedValue({ type: 'success', data: user(['email', DRIVE_FILE_SCOPE]) });
  expect(await hasDriveAccess()).toBe(false);
  expect(await requestDriveAccess()).toBe(true);
  expect(g.addScopes).toHaveBeenCalledWith({ scopes: [DRIVE_FILE_SCOPE] });
});

test('does not ask again when the scope was already granted', async () => {
  g.getCurrentUser.mockReturnValue(user([DRIVE_FILE_SCOPE]));
  g.getTokens.mockResolvedValue({ accessToken: 'drive-token', idToken: 'x' });
  expect(await requestDriveAccess()).toBe(true);
  expect(g.addScopes).not.toHaveBeenCalled();
  expect(await getDriveAccessToken()).toBe('drive-token');
});

test('restores the Google session silently after the app restarts', async () => {
  g.getCurrentUser.mockReturnValue(null);
  g.signInSilently.mockResolvedValueOnce({ type: 'success', data: user([DRIVE_FILE_SCOPE]) });
  expect(await hasDriveAccess()).toBe(true);
});

test('refusing the permission keeps the backup off', async () => {
  g.getCurrentUser.mockReturnValue(user(['email']));
  g.addScopes.mockResolvedValue(null);
  expect(await requestDriveAccess()).toBe(false);
  await expect(getDriveAccessToken()).rejects.toThrow('Permita o backup');
});
