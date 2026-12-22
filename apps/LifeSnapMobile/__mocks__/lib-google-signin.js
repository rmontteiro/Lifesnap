// Jest stand-in for the native Google Sign-In module.
const statusCodes = {
  SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  IN_PROGRESS: 'IN_PROGRESS',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  SIGN_IN_REQUIRED: 'SIGN_IN_REQUIRED',
};
const GoogleSignin = {
  configure: jest.fn(),
  hasPlayServices: jest.fn().mockResolvedValue(true),
  signIn: jest.fn(),
  signOut: jest.fn().mockResolvedValue(null),
  revokeAccess: jest.fn().mockResolvedValue(null),
  getTokens: jest.fn(),
  addScopes: jest.fn(),
  getCurrentUser: jest.fn(() => null),
  signInSilently: jest.fn().mockResolvedValue({ type: 'noSavedCredentialFound', data: null }),
  clearCachedAccessToken: jest.fn().mockResolvedValue(null),
};
module.exports = {
  GoogleSignin,
  statusCodes,
  isErrorWithCode: (e) => !!e && typeof e.code === 'string',
  isSuccessResponse: (r) => r && r.type === 'success',
  isCancelledResponse: (r) => r && r.type === 'cancelled',
};
