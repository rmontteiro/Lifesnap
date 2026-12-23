jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/drive/driveAccess', () => ({
  getDriveAccessToken: jest.fn(async () => 'token'),
  invalidateDriveToken: jest.fn(async () => undefined),
}));
import AsyncStorage from '@react-native-async-storage/async-storage';
import { driveStore } from '../src/drive/driveStore';

const answer = (status: number, body: unknown) =>
  ({ ok: status < 300, status, json: async () => body }) as Response;

const originalFetch = globalThis.fetch;
let upload: jest.Mock;

beforeEach(async () => {
  await AsyncStorage.clear();
  upload = jest.fn(async () => answer(200, { id: 'file-1' }));
  let folders = 0;
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    if (url.includes('/upload/')) return upload(url, init);
    if (init.method === 'POST') return answer(200, { id: `folder-${++folders}` });
    return answer(200, { files: [] });
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

test('the multipart body uses the boundary announced in the header', async () => {
  await driveStore.put('registro_a', { id: 'a', title: 'Conta de água' }, new Date('2026-12-23T12:00:00Z'));

  const init = upload.mock.calls[0][1];
  const boundary = /boundary=(.+)$/.exec(init.headers['Content-Type'])![1];
  const parts = (init.body as string).split(new RegExp(`(?:^|\\r\\n)--${boundary}(?:--)?\\r\\n`));
  expect(parts).toHaveLength(4); // empty, metadata, content, empty
  const json = (part: string) => JSON.parse(part.split('\r\n\r\n')[1]);
  expect(json(parts[1])).toMatchObject({ name: 'registro_a.json', parents: ['folder-3'] });
  expect(json(parts[2])).toEqual({ id: 'a', title: 'Conta de água' });
  expect((await driveStore.keys())[0]).toMatchObject({ key: 'registro_a', fileId: 'file-1' });
});

test('says when the Drive API is off in the Google Cloud project', async () => {
  globalThis.fetch = jest.fn(async () =>
    answer(403, { error: { errors: [{ reason: 'accessNotConfigured' }] } })) as unknown as typeof fetch;
  await expect(driveStore.put('a', {})).rejects.toThrow(/ainda não foi ativado.*403 accessNotConfigured/);
});

test('only blames the internet when the request does not reach Google', async () => {
  globalThis.fetch = jest.fn(async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;
  await expect(driveStore.put('a', {})).rejects.toThrow(/Verifique a internet/);

  globalThis.fetch = jest.fn(async () => answer(400, { error: {} })) as unknown as typeof fetch;
  await expect(driveStore.put('a', {})).rejects.toThrow('O Google Drive recusou o pedido. (busca: 400)');
});
