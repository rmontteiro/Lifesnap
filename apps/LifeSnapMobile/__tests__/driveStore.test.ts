import {
  DRIVE_ROOT_FOLDER,
  drivePath,
  folderSegments,
  sanitizeKey,
  yearMonthOf,
} from '../src/drive/pathUtils';
import { parseRedirectUrl } from '../src/drive/googleAuth';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

describe('drive path layout', () => {
  it('uses Lifesnap_db as root folder name', () => {
    expect(DRIVE_ROOT_FOLDER).toBe('Lifesnap_db');
  });

  it('builds year/month paths with zero-padded month', () => {
    const p = drivePath('doc-42', { year: 2026, month: 3 });
    expect(p).toBe('Lifesnap_db/2026/03/doc-42.json');
  });

  it('pads folder segments correctly', () => {
    expect(folderSegments({ year: 2026, month: 12 })).toEqual(['2026', '12']);
    expect(folderSegments({ year: 2026, month: 1 })).toEqual(['2026', '01']);
  });

  it('derives year/month from a date (UTC)', () => {
    expect(yearMonthOf(new Date(Date.UTC(2026, 10, 5)))).toEqual({ year: 2026, month: 11 });
  });

  it('sanitizes unsafe characters in keys', () => {
    expect(sanitizeKey('a/b c:d#e')).toBe('a_b_c_d_e');
  });
});

describe('oauth redirect parsing', () => {
  it('extracts code and state from the deep link', () => {
    const r = parseRedirectUrl('lifesnap://oauth/callback?code=abc123&state=xyz');
    expect(r).toEqual({ code: 'abc123', state: 'xyz', error: undefined });
  });

  it('extracts errors when the user denies access', () => {
    const r = parseRedirectUrl('lifesnap://oauth/callback?error=access_denied');
    expect(r.error).toBe('access_denied');
    expect(r.code).toBeUndefined();
  });
});
