import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const app = getApps()[0] ?? initializeApp({ projectId: 'demo-lifesnap' });
const db = getFirestore(app);
const require = createRequire(import.meta.url);
const { verifyAptoidePurchase, createAptoideApi, aptoidePurchasePath, AptoideApiError } = require('../functions/lib/aptoide.js');
const { subscriptionDocPath, creditsDocPath, hashToken } = require('../functions/lib/billing.js');
const { deleteAccountData } = require('../functions/lib/account.js');

const users = [];
const newUid = () => { const uid = `u-${randomUUID().replaceAll('-', '')}`; users.push(uid); return uid; };
const DAY = 864e5;
/** Behaves like Aptoide: a consumed purchase stays consumed. */
const store = (over = {}) => {
  const state = { purchaseState: 0, consumptionState: 0, consumed: 0, fail: false, ...over };
  return {
    state,
    getPurchase: async () => ({ purchaseState: state.purchaseState, consumptionState: state.consumptionState }),
    consume: async () => {
      if (state.fail) throw new AptoideApiError(503);
      state.consumed += 1; state.consumptionState = 1;
    }
  };
};
const buy = (uid, aptoide, over = {}) => ({ db, aptoide, uid, packageName: 'lifesnap.apt', productId: 'lifesnap_pleno_30d', purchaseToken: `tok-${randomUUID()}`, ...over });
const plan = async uid => (await db.doc(subscriptionDocPath(uid)).get()).data();
const reason = r => error => error.reason === r;
after(async () => {
  for (const uid of users) await db.recursiveDelete(db.doc(`users/${uid}`));
  if (getApps().length) await deleteApp(app);
});

test('a pass gives the plan for 30 days, once, and is consumed', async () => {
  const uid = newUid(); const aptoide = store(); const now = Date.now();
  const args = buy(uid, aptoide, { now });
  assert.deepEqual(await verifyAptoidePurchase(args), { kind: 'pass', granted: true });
  assert.deepEqual(await verifyAptoidePurchase({ ...args, now: now + DAY }), { kind: 'pass', granted: false });
  const stored = await plan(uid);
  assert.equal(stored.plan, 'pleno');
  assert.equal(stored.monthlyQuota, 300);
  assert.equal(stored.expiryTimeMillis, now + 30 * DAY);
  assert.equal(aptoide.state.consumed, 1);
  assert.equal(JSON.stringify(stored).includes(args.purchaseToken), false);
});

test('the same pass bought again adds its days to the ones left', async () => {
  const uid = newUid(); const now = Date.now();
  await verifyAptoidePurchase(buy(uid, store(), { now }));
  await verifyAptoidePurchase(buy(uid, store(), { now: now + 10 * DAY }));
  assert.equal((await plan(uid)).expiryTimeMillis, now + 60 * DAY);
});

test('nothing is granted while it cannot be consumed, and trying again finishes it', async () => {
  const uid = newUid(); const aptoide = store({ fail: true });
  const args = buy(uid, aptoide);
  await assert.rejects(verifyAptoidePurchase(args), AptoideApiError);
  assert.equal(await plan(uid), undefined);
  aptoide.state.fail = false;
  assert.equal((await verifyAptoidePurchase(args)).granted, true);
});

test('consumed but not granted (the server stopped midway): trying again still grants', async () => {
  const uid = newUid(); const args = buy(uid, store({ consumptionState: 1 }));
  await db.doc(aptoidePurchasePath(hashToken(args.purchaseToken))).set({ uid, productId: args.productId, createdAt: 1 });
  assert.equal((await verifyAptoidePurchase(args)).granted, true);
});

test('a plan already paid for is not replaced, and the new purchase is left to be refunded', async () => {
  const uid = newUid(); const aptoide = store();
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, productId: 'lifesnap_gold', plan: 'gold', expiryTimeMillis: Date.now() + DAY });
  await assert.rejects(verifyAptoidePurchase(buy(uid, aptoide)), reason('other-plan-active'));
  assert.equal(aptoide.state.consumed, 0);
  assert.equal((await plan(uid)).plan, 'gold');
});

test('credits are added once, even when the same purchase arrives twice together', async () => {
  const uid = newUid(); const args = buy(uid, store(), { productId: 'lifesnap_avulsa_10' });
  await Promise.all([verifyAptoidePurchase(args), verifyAptoidePurchase(args)]);
  assert.equal((await db.doc(creditsDocPath(uid)).get()).get('balance'), 10);
});

test('refuses canceled, unknown and somebody else\'s purchases, also after that account is deleted', async () => {
  const uid = newUid();
  await assert.rejects(verifyAptoidePurchase(buy(uid, store({ purchaseState: 1 }))), reason('not-purchased'));
  await assert.rejects(verifyAptoidePurchase(buy(uid, store({ consumptionState: 1 }))), reason('already-used'));
  await assert.rejects(verifyAptoidePurchase(buy(uid, store(), { productId: 'constructor' })), reason('unknown-product'));
  const args = buy(uid, store());
  await verifyAptoidePurchase(args);
  const other = newUid();
  await assert.rejects(verifyAptoidePurchase({ ...args, uid: other }), reason('already-used'));
  await deleteAccountData({ db, uid, deleteLogin: async () => {} });
  await assert.rejects(verifyAptoidePurchase({ ...args, uid: other }), reason('already-used'));
});

test('the Aptoide client checks without a key and consumes with it', async () => {
  const calls = [];
  const api = createAptoideApi(() => 'secret', async (url, init) => { calls.push([url, init.method, init.headers]); return new Response('{"purchaseState":0}'); });
  assert.equal((await api.getPurchase('lifesnap.apt', 'a', 'b/c')).purchaseState, 0);
  await api.consume('lifesnap.apt', 'a', 'b/c');
  const base = 'https://api.catappult.io/productv2/8.20250505/google/inapp/v3/applications/lifesnap.apt/purchases/products/a/tokens/b%2Fc';
  assert.deepEqual(calls, [[base, undefined, undefined], [`${base}/consume`, 'POST', { 'Api-Key': 'secret' }]]);
});
