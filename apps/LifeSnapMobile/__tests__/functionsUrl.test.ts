/**
 * @jest-environment node
 *
 * The callable functions must be reached at their full address with React Native's own URL class,
 * which is what runs on the phone (Node's URL behaves differently and would hide the problem).
 */
import { httpsCallable } from 'firebase/functions';
import { getFirebaseApp, getFirebaseFunctions } from '../src/firebase';

jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));

const { URL: ReactNativeURL } = require('react-native/Libraries/Blob/URL');

test('analyzeRecord is called on the project server', async () => {
  const realURL = globalThis.URL;
  const realFetch = globalThis.fetch;
  const fetchMock = jest.fn(async (_url: string) => ({ status: 200, json: async () => ({ result: { ok: true } }) }));
  (globalThis as any).URL = ReactNativeURL;
  (globalThis as any).fetch = fetchMock;
  try {
    const result = await httpsCallable(getFirebaseFunctions(), 'analyzeRecord')({ kind: 'text', text: 'oi' });
    expect(result.data).toEqual({ ok: true });
    // The project id comes from the build environment (CI uses the real one).
    const { projectId } = getFirebaseApp().options;
    expect(fetchMock.mock.calls[0][0]).toBe(`https://us-central1-${projectId}.cloudfunctions.net/analyzeRecord`);
  } finally {
    (globalThis as any).URL = realURL;
    (globalThis as any).fetch = realFetch;
  }
});
