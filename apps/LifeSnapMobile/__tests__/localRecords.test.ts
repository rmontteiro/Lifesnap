jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import { deleteLocalRecord, listLocalRecords, saveConfirmedRecord } from '../src/records/localRecords';

const extraction: any = {
  schemaVersion: 1,
  category: { value: 'bill', uncertainty: 'low' },
  title: { value: 'Conta de luz', uncertainty: 'low' },
  dueDate: { value: '2027-01-10', uncertainty: 'low' },
  amountMinor: { value: 15237, uncertainty: 'high' },
  currency: { value: 'BRL', uncertainty: 'low' },
  assigneeHint: { value: null, uncertainty: 'missing' },
  action: { value: 'Pagar boleto', uncertainty: 'low' },
};

test('a confirmed record is stored on the phone, newest first, and can be deleted', async () => {
  const base = { source: 'photo' as const, extraction, reviewedUncertainFields: ['amountMinor'], assigneeUid: 'u1', confirmedBy: 'u1' };
  await saveConfirmedRecord({ ...base, id: 'r1' });
  await saveConfirmedRecord({ ...base, id: 'r2' });
  const all = await listLocalRecords();
  expect(all.map(r => r.id)).toEqual(['r2', 'r1']);
  expect(all[0]).toMatchObject({ title: 'Conta de luz', amountMinor: 15237, status: 'confirmed', source: 'photo' });
  await deleteLocalRecord('r2');
  expect((await listLocalRecords()).map(r => r.id)).toEqual(['r1']);
});

test('additional information is trimmed, replaced on edit, and absent when empty', async () => {
  const base = { id: 'i1', source: 'text' as const, extraction, reviewedUncertainFields: ['amountMinor'], assigneeUid: 'u1', confirmedBy: 'u1' };
  expect((await saveConfirmedRecord({ ...base, additionalInfo: ' Portão azul\nFalar com a Rita ' })).additionalInfo).toBe('Portão azul\nFalar com a Rita');
  expect((await saveConfirmedRecord({ ...base, additionalInfo: 'Portão verde' })).additionalInfo).toBe('Portão verde');
  expect(await saveConfirmedRecord({ ...base, additionalInfo: '  ' })).not.toHaveProperty('additionalInfo');
  expect(await saveConfirmedRecord(base)).not.toHaveProperty('additionalInfo');
});

test('uncertain fields must be reviewed before saving', async () => {
  await expect(saveConfirmedRecord({ id: 'x', source: 'text', extraction, reviewedUncertainFields: [], assigneeUid: 'u', confirmedBy: 'u' }))
    .rejects.toThrow(/Revise/);
});

test('a record keeps its time and reminder, can be marked done and put back after a delete', async () => {
  const { getLocalRecord, restoreLocalRecord, setRecordDone } = require('../src/records/localRecords');
  const saved = await saveConfirmedRecord({
    id: 'r9', source: 'manual', extraction: { ...extraction, amountMinor: { value: 100, uncertainty: 'low' } },
    reviewedUncertainFields: [], assigneeUid: 'u1', confirmedBy: 'u1', dueTime: '15:30', reminder: 'hourBefore',
  });
  expect(saved).toMatchObject({ dueTime: '15:30', reminder: 'hourBefore', done: false });
  expect((await setRecordDone('r9', true)).done).toBe(true);
  expect((await getLocalRecord('r9')).done).toBe(true);
  const before = await getLocalRecord('r9');
  await deleteLocalRecord('r9');
  expect(await getLocalRecord('r9')).toBeNull();
  await restoreLocalRecord(before);
  expect(await getLocalRecord('r9')).toEqual(before);
});

test('the place is saved with only the filled parts; without one the record is still valid', async () => {
  const base = { source: 'text' as const, reviewedUncertainFields: ['amountMinor'], assigneeUid: 'u1', confirmedBy: 'u1' };
  const withPlace = await saveConfirmedRecord({ ...base, id: 'p1', extraction: { ...extraction, location: { address: { value: 'Praia de Taparica', uncertainty: 'low' } } } });
  expect(withPlace.location).toEqual({ address: 'Praia de Taparica' });
  expect((await saveConfirmedRecord({ ...base, id: 'p2', extraction })).location).toBeNull();
});
