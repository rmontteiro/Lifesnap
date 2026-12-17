jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import { countEntries, deleteEntry, findEntryByKey, listEntries, upsertEntry } from '../src/drive/driveIndex';

test('keeps key -> Drive file entries on the phone', async () => {
  await upsertEntry({ key: 'registro_a', fileId: 'f1', drivePath: 'Lifesnap_db/2026/12/registro_a.json', updatedAt: 1 });
  await upsertEntry({ key: 'registro_b', fileId: 'f2', drivePath: 'Lifesnap_db/2026/12/registro_b.json', updatedAt: 2 });
  await upsertEntry({ key: 'outro', fileId: 'f3', drivePath: 'Lifesnap_db/2026/12/outro.json', updatedAt: 3 });
  await upsertEntry({ key: 'registro_a', fileId: 'f1b', drivePath: 'Lifesnap_db/2026/12/registro_a.json', updatedAt: 4 });
  expect((await findEntryByKey('registro_a'))?.fileId).toBe('f1b');
  expect((await listEntries('registro_')).map(e => e.key)).toEqual(['registro_a', 'registro_b']);
  expect(await countEntries()).toBe(3);
  await deleteEntry('outro');
  expect(await findEntryByKey('outro')).toBeNull();
  expect(await countEntries()).toBe(2);
});
