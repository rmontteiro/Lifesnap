jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import AsyncStorage from '@react-native-async-storage/async-storage';
import { backupRecords, lastBackupAt, recordKey, restoreRecords, type BackupStore } from '../src/drive/recordBackup';
import * as fs from '@dr.pogodin/react-native-fs';
import { listLocalRecords } from '../src/records/localRecords';

const rec = (id: string, title = 'Conta') => ({
  id, title, dueDate: '2026-12-20', source: 'photo', confirmedAt: '2026-12-17T10:00:00.000Z',
  sourceDocumentId: id, category: 'bill', timezone: 'America/Sao_Paulo', amountMinor: null, currency: null,
  assigneeUid: 'u', assigneeHint: null, action: null, status: 'confirmed', confirmedBy: 'u',
});

function fakeStore(initial: Record<string, unknown> = {}) {
  const files = new Map<string, unknown>(Object.entries(initial));
  const store: BackupStore & { files: Map<string, unknown> } = {
    files,
    put: jest.fn(async (key: string, value: unknown) => { files.set(key, value); }),
    get: jest.fn(async (key: string) => (files.has(key) ? { value: files.get(key) as any } : null)),
    remove: jest.fn(async (key: string) => files.delete(key)),
    keys: jest.fn(async (prefix?: string) => [...files.keys()].filter(k => !prefix || k.startsWith(prefix)).map(key => ({ key }))),
    reindex: jest.fn(async () => files.size),
  };
  return store;
}

const setLocal = (records: unknown[]) => AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify(records));

beforeEach(() => AsyncStorage.clear());

test('uploads new records once, then only changes and deletions', async () => {
  const store = fakeStore();
  await setLocal([rec('a'), rec('b')]);
  const now = new Date('2026-12-17T12:00:00Z');
  expect(await backupRecords(store, now)).toEqual({ uploaded: 2, removed: 0, unchanged: 0, failed: 0 });
  expect([...store.files.keys()].sort()).toEqual([recordKey('a'), recordKey('b')]);
  expect((await lastBackupAt())?.toISOString()).toBe(now.toISOString());

  expect(await backupRecords(store)).toEqual({ uploaded: 0, removed: 0, unchanged: 2, failed: 0 });

  await setLocal([rec('a', 'Conta de luz')]);
  expect(await backupRecords(store)).toEqual({ uploaded: 1, removed: 1, unchanged: 0, failed: 0 });
  expect([...store.files.keys()]).toEqual([recordKey('a')]);
  expect((store.files.get(recordKey('a')) as any).title).toBe('Conta de luz');
});

test('counts failures and retries them next time', async () => {
  const store = fakeStore();
  (store.put as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  await setLocal([rec('a')]);
  expect(await backupRecords(store)).toMatchObject({ uploaded: 0, failed: 1 });
  expect(await lastBackupAt()).toBeNull();
  expect(await backupRecords(store)).toMatchObject({ uploaded: 1, failed: 0 });
});

test('restore adds only the records missing on the phone and does not re-upload them', async () => {
  const store = fakeStore({ [recordKey('a')]: rec('a', 'do Drive'), [recordKey('c')]: rec('c'), other: { x: 1 } });
  await setLocal([rec('a', 'do celular')]);
  expect(await restoreRecords(store)).toBe(1);
  const local = await listLocalRecords();
  expect(local.map(r => r.id).sort()).toEqual(['a', 'c']);
  expect(local.find(r => r.id === 'a')?.title).toBe('do celular');
  expect(await backupRecords(store)).toMatchObject({ uploaded: 1, unchanged: 1 }); // only 'a' changed locally
});

test('record keys are safe file names', () => {
  expect(recordKey('doc/1:2')).toBe('registro_doc_1_2');
});

test('attached files go up once, leave with the attachment and come back on restore', async () => {
  const store = fakeStore();
  const file = { id: 'a-1', name: 'exame.pdf', mime: 'application/pdf', size: 3 };
  (fs.exists as jest.Mock).mockResolvedValue(true);
  await setLocal([{ ...rec('a'), attachments: [file] }]);
  expect(await backupRecords(store)).toMatchObject({ uploaded: 1, failed: 0 });
  expect((store.files.get('anexo_a-1') as any).base64).toBe('ZmFrZQ==');
  (store.put as jest.Mock).mockClear();
  await backupRecords(store);
  expect(store.put).not.toHaveBeenCalled();

  await AsyncStorage.clear();
  (fs.exists as jest.Mock).mockResolvedValue(false);
  expect(await restoreRecords(store)).toBe(1);
  expect(fs.writeFile).toHaveBeenCalledWith('/data/files/anexos/a-1', 'ZmFrZQ==', 'base64');

  await setLocal([rec('a')]);
  await backupRecords(store);
  expect(store.files.has('anexo_a-1')).toBe(false);
});
