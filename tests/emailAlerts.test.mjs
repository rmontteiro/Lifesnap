import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_PER_DAY, parseItems, sendDueEmails, setEmailReminders } from '../functions/lib/emailAlerts.js';

// The few Firestore calls used, over one map.
function memory() {
  const docs = new Map();
  const ref = (path) => ({ path, id: path.split('/')[1] });
  return {
    docs,
    doc: ref,
    runTransaction: (run) => run({
      get: async (r) => ({ data: () => docs.get(r.path) }),
      set: (r, value) => docs.set(r.path, structuredClone(value)),
    }),
    collection: () => ({ where: (_f, _o, now) => ({ limit: () => ({ get: async () => ({
      docs: [...docs].filter(([, d]) => d.nextAt !== null && d.nextAt <= now).map(([path]) => ({ ref: ref(path), id: ref(path).id })),
    }) }) }) }),
  };
}

const now = Date.UTC(2026, 11, 29, 12);

test('keeps only reminders still to come and refuses a bad list', () => {
  const items = parseItems([{ at: now - 1, title: 'antigo' }, { at: now + 60000, title: ' Consulta\nBcc: x@y ', body: 'Hoje' }], now);
  assert.deepEqual(items, [{ at: now + 60000, title: 'Consulta Bcc: x@y', body: 'Hoje' }]);
  assert.throws(() => parseItems('x', now));
  assert.throws(() => parseItems([{ at: now + 1, title: '' }], now));
});

test('sends each due message once, to the account e-mail, and retries a failure', async () => {
  const db = memory();
  await setEmailReminders({ db, uid: 'u1', items: [{ at: now + 1000, title: 'Consulta' }, { at: now + 3600000, title: 'Depois' }], now });
  const sent = [];
  const args = { db, now: now + 2000, emailOf: async () => 'dono@example.com' };
  assert.equal(await sendDueEmails({ ...args, send: async () => { throw new Error('fora do ar'); } }), 0);
  assert.equal(await sendDueEmails({ ...args, send: async (to, subject) => sent.push([to, subject]) }), 1);
  assert.equal(await sendDueEmails({ ...args, send: async () => assert.fail('duas vezes') }), 0);
  assert.deepEqual(sent, [['dono@example.com', 'Lembrete: Consulta']]);
  assert.equal(db.docs.get('emailReminders/u1').items.length, 1);
  await setEmailReminders({ db, uid: 'u1', items: [], now: now + 3000 });
  assert.equal(db.docs.get('emailReminders/u1').nextAt, null);
});

test('stops at the daily limit', async () => {
  const db = memory();
  await setEmailReminders({ db, uid: 'u1', items: Array.from({ length: MAX_PER_DAY + 5 }, (_, i) => ({ at: now + 1 + i, title: `n${i}` })), now });
  assert.equal(await sendDueEmails({ db, now: now + 1000, emailOf: async () => 'a@b.c', send: async () => {} }), MAX_PER_DAY);
});
