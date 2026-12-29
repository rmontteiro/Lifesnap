jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
const mockAuth: { currentUser: { uid: string } | null } = { currentUser: { uid: 'me' } };
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => mockAuth }));
jest.mock('../src/reminders/reminders', () => ({ rescheduleReminders: jest.fn().mockResolvedValue(0) }));
jest.mock('../src/widget/widgetTask', () => ({ refreshWidget: jest.fn().mockResolvedValue(undefined) }));

/** A small in-memory family server, with the same contract as functions/src/family.ts. */
const mockServer: { fid: string | null; events: Map<string, any>; offline: boolean; loseAnswer: boolean; role: string } = {
  fid: 'fam', events: new Map(), offline: false, loseAnswer: false, role: 'editor',
};
jest.mock('../src/api', () => ({
  api: {
    getMyFamily: jest.fn(async () => {
      if (mockServer.offline) throw new Error('offline');
      return {
        family: mockServer.fid ? { fid: mockServer.fid, role: mockServer.role, maxMembers: 4, sharedAi: true, members: [], invites: [] } : null,
        canCreate: false,
        events: mockServer.fid ? [...mockServer.events.values()].map(e => ({ ...e })) : [],
        eventsSince: mockServer.fid ? '2026-10-01' : null,
      };
    }),
    saveFamilyEvent: jest.fn(async (recordId: string, event: any) => {
      if (mockServer.offline) throw new Error('offline');
      const id = `me-${recordId}`;
      const rev = (mockServer.events.get(id)?.rev ?? 0) + 1;
      mockServer.events.set(id, { ...event, id, recordId, sharedBy: 'me', rev, updatedAt: 1 });
      if (mockServer.loseAnswer) throw new Error('lost');
      return { eventId: id, rev };
    }),
    deleteFamilyEvent: jest.fn(async (id: string) => {
      if (mockServer.offline) throw new Error('offline');
      mockServer.events.delete(id);
      return { deleted: true };
    }),
  },
}));
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../src/api';
import { getAnyRecord, listAllRecords, readFamilyState } from '../src/family/familyStore';
import { syncFamily, syncFamilyIfMember } from '../src/family/familySync';
import { deleteLocalRecord, getLocalRecord, mergeLocalRecords, updateRecord } from '../src/records/localRecords';

const mine = { fid: 'fam', uid: 'me' };
const base = { title: 'Dentista', dueDate: '2027-01-10', dueTime: null, category: 'other', timezone: 'America/Sao_Paulo', assigneeUid: 'me', done: false };
const store = (...records: any[]) => AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify(records.map(r => ({ ...base, source: 'text', ...r }))));
const remote = (id: string, values: any) => mockServer.events.set(id, { ...mockServer.events.get(id), ...values });
const save = api.saveFamilyEvent as jest.Mock;

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  Object.assign(mockServer, { fid: 'fam', events: new Map(), offline: false, loseAnswer: false, role: 'editor' });
  mockAuth.currentUser = { uid: 'me' };
});

test('only what the person chose is sent, without notes or additional information', async () => {
  await store({ id: 'a', family: mine, notes: [{ id: 'n', text: 'segredo' }], additionalInfo: 'segredo' }, { id: 'b' });
  await syncFamily();
  expect([...mockServer.events.keys()]).toEqual(['me-a']);
  expect(JSON.stringify(save.mock.calls)).not.toContain('segredo');
  await syncFamily();
  expect(save).toHaveBeenCalledTimes(1);
});

test("others' items appear in the agenda and only remind who is responsible", async () => {
  mockServer.events.set('ana-1', { ...base, id: 'ana-1', recordId: '1', sharedBy: 'ana', assigneeUid: 'me', rev: 1, updatedAt: 1 });
  mockServer.events.set('ana-2', { ...base, id: 'ana-2', recordId: '2', sharedBy: 'ana', assigneeUid: 'ana', rev: 1, updatedAt: 1 });
  await store({ id: 'a' });
  await syncFamily();
  expect((await listAllRecords()).map(r => [r.id, r.reminder])).toEqual([['a', undefined], ['ana-1', 'default'], ['ana-2', 'none']]);
  mockServer.offline = true;
  await syncFamilyIfMember();
  expect((await getAnyRecord('ana-1'))?.sharedBy).toBe('ana');
});

test('a change made by the family reaches my record and its history; my newer change wins over it', async () => {
  await store({ id: 'a', family: mine, additionalInfo: 'fica' });
  await syncFamily();
  remote('me-a', { done: true, dueDate: '2027-01-12', rev: 2 });
  await syncFamily();
  expect(await getLocalRecord('a')).toMatchObject({ done: true, dueDate: '2027-01-12', additionalInfo: 'fica', source: 'text', reschedules: [{ fromDate: '2027-01-10' }] });
  expect(save).toHaveBeenCalledTimes(1);
  remote('me-a', { title: 'Deles', rev: 3 });
  await updateRecord('a', () => ({ title: 'Meu' }));
  await syncFamily();
  expect(mockServer.events.get('me-a').title).toBe('Meu');
  expect((await getLocalRecord('a'))?.title).toBe('Meu');
});

test('a change made offline is sent later; deleting or turning sharing off removes it from the family', async () => {
  await store({ id: 'a', family: mine }, { id: 'b', family: mine });
  await syncFamily();
  mockServer.offline = true;
  await updateRecord('a', () => ({ title: 'Novo' }));
  await syncFamilyIfMember();
  await deleteLocalRecord('b');
  mockServer.offline = false;
  await syncFamily();
  expect([...mockServer.events.values()].map(e => e.title)).toEqual(['Novo']);
  await updateRecord('a', () => ({ family: undefined }));
  await syncFamily();
  expect(mockServer.events.size).toBe(0);
  expect((await getLocalRecord('a'))?.title).toBe('Novo');
});

test('if the answer is lost, the person can still stop sharing', async () => {
  await store({ id: 'a', family: mine });
  mockServer.loseAnswer = true;
  await expect(syncFamily()).rejects.toThrow('lost');
  mockServer.loseAnswer = false;
  await updateRecord('a', () => ({ family: undefined }));
  await syncFamily();
  expect(mockServer.events.size).toBe(0);
  expect((await getLocalRecord('a'))?.family).toBeUndefined();
});

test('an item the family owner took out goes back to being only mine', async () => {
  await store({ id: 'a', family: mine });
  await syncFamily();
  mockServer.events.clear();
  await syncFamily();
  expect((await getLocalRecord('a'))?.family).toBeUndefined();
  expect(mockServer.events.size).toBe(0);
});

test('leaving clears what was theirs, and joining another family shares nothing by itself', async () => {
  mockServer.events.set('ana-1', { ...base, id: 'ana-1', recordId: '1', sharedBy: 'ana', rev: 1, updatedAt: 1 });
  await store({ id: 'a', family: mine });
  await syncFamily();
  mockServer.fid = null;
  await syncFamily();
  expect((await listAllRecords()).map(r => r.id)).toEqual(['a']);
  Object.assign(mockServer, { fid: 'other', events: new Map() });
  save.mockClear();
  await syncFamily();
  expect(save).not.toHaveBeenCalled();
});

test('a restored backup shares nothing by itself, but recognises what is still shared', async () => {
  mockServer.events.set('me-a', { ...base, title: 'Atual', id: 'me-a', recordId: 'a', sharedBy: 'me', rev: 4, updatedAt: 1 });
  await mergeLocalRecords([{ ...base, id: 'a', source: 'text', family: mine } as any, { ...base, id: 'b', source: 'text', family: mine } as any]);
  await syncFamily();
  expect(save).not.toHaveBeenCalled();
  expect(await getLocalRecord('a')).toMatchObject({ title: 'Atual', family: mine });
  expect((await listAllRecords()).map(r => r.id).sort()).toEqual(['a', 'b']);
});

test('another account on this phone never sees the previous family', async () => {
  mockServer.events.set('ana-1', { ...base, id: 'ana-1', recordId: '1', sharedBy: 'ana', rev: 1, updatedAt: 1 });
  await syncFamily();
  mockAuth.currentUser = { uid: 'other' };
  mockServer.fid = null;
  await syncFamily();
  expect(await readFamilyState()).toMatchObject({ uid: 'other', info: null, records: [] });
});

test('who is not in a family makes no request when saving a record', async () => {
  await syncFamilyIfMember();
  expect(api.getMyFamily).not.toHaveBeenCalled();
});

test('who lost the right to edit sends nothing more, but can still stop sharing', async () => {
  await store({ id: 'a', family: mine });
  await syncFamily();
  mockServer.role = 'viewer';
  await updateRecord('a', () => ({ title: 'Outro' }));
  await syncFamily();
  expect(mockServer.events.get('me-a').title).toBe('Dentista');
  expect((await getLocalRecord('a'))?.title).toBe('Outro');
  await updateRecord('a', () => ({ family: undefined }));
  await syncFamily();
  expect(mockServer.events.size).toBe(0);
});

test('end times travel with a shared item, and an item without them keeps what this phone has', async () => {
  await store({ id: 'a', family: mine, dueTime: '15:00', endTime: '16:00' });
  await syncFamily();
  expect(mockServer.events.get('me-a')).toMatchObject({ endTime: '16:00' });
  // Saved by a server or an app from before the end existed: moved, and silent about the end.
  const { endTime: _gone, ...old } = mockServer.events.get('me-a');
  mockServer.events.set('me-a', { ...old, dueTime: '18:00', rev: 2 });
  await syncFamily();
  expect(await getLocalRecord('a')).toMatchObject({ dueTime: '18:00', endTime: '19:00' });
  // The family emptied it: an instant again.
  remote('me-a', { endDate: null, endTime: null, rev: 3 });
  await syncFamily();
  expect((await getLocalRecord('a'))?.endTime).toBeUndefined();
});
