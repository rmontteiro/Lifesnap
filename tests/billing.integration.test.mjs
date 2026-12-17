import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const app = getApps()[0] ?? initializeApp({ projectId: 'demo-lifesnap' });
const db = getFirestore(app);
const require = createRequire(import.meta.url);
const { verifyAndStore, refreshFromNotification, subscriptionDocPath, hashToken, tokenDocPath } = require('../functions/lib/billing.js');
const { analyzeRecord, getSubscriptionStatus } = require('../functions/lib/index.js');

const products = new Set(['lifesnap_premium']);
const createdUsers = [];
const newUid = () => { const uid = `u-${randomUUID().replaceAll('-', '')}`; createdUsers.push(uid); return uid; };
const request = (uid, data) => ({ data, auth: uid ? { uid, token: { uid } } : null, rawRequest: {} });
const fakePlay = (purchase, acks = []) => ({
  getSubscription: async () => purchase,
  acknowledge: async (pkg, productId, token) => { acks.push({ pkg, productId, token }); }
});
const active = (expiry = Date.now() + 30 * 864e5) => ({
  subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
  acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
  lineItems: [{ productId: 'lifesnap_premium', expiryTime: new Date(expiry).toISOString() }]
});
after(async () => {
  for (const uid of createdUsers) await db.recursiveDelete(db.doc(`users/${uid}`));
  if (getApps().length) await deleteApp(app);
});

test('verifying a purchase stores the entitlement, acknowledges it and links the token', async () => {
  const uid = newUid();
  const token = `tok-${randomUUID()}`;
  const acks = [];
  const e = await verifyAndStore({ db, play: fakePlay(active(), acks), uid, packageName: 'com.lifesnapmobile', purchaseToken: token, allowedProducts: products });
  assert.equal(e.entitled, true);
  assert.deepEqual(acks, [{ pkg: 'com.lifesnapmobile', productId: 'lifesnap_premium', token }]);
  const stored = (await db.doc(subscriptionDocPath(uid)).get()).data();
  assert.equal(stored.entitled, true);
  assert.equal(stored.tokenHash, hashToken(token));
  assert.equal(JSON.stringify(stored).includes(token), false, 'raw purchase token must not be stored');
  assert.equal((await db.doc(tokenDocPath(hashToken(token))).get()).get('uid'), uid);
});

test('the same token verified from another account moves the entitlement', async () => {
  const first = newUid();
  const second = newUid();
  const token = `tok-${randomUUID()}`;
  const args = { db, packageName: 'com.lifesnapmobile', purchaseToken: token, allowedProducts: products };
  await verifyAndStore({ ...args, play: fakePlay(active()), uid: first });
  await verifyAndStore({ ...args, play: fakePlay(active()), uid: second });
  assert.equal((await db.doc(subscriptionDocPath(first)).get()).get('entitled'), false);
  assert.equal((await db.doc(subscriptionDocPath(second)).get()).get('entitled'), true);
});

test('a real-time notification refreshes the owner of the token (e.g. after a refund)', async () => {
  const uid = newUid();
  const token = `tok-${randomUUID()}`;
  const args = { db, packageName: 'com.lifesnapmobile', purchaseToken: token, allowedProducts: products };
  await verifyAndStore({ ...args, play: fakePlay(active()), uid });
  const refreshed = await refreshFromNotification({ ...args, play: fakePlay({ ...active(), subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED' }) });
  assert.equal(refreshed, true);
  assert.equal((await db.doc(subscriptionDocPath(uid)).get()).get('entitled'), false);
  assert.equal(await refreshFromNotification({ ...args, purchaseToken: `unknown-${randomUUID()}`, play: fakePlay(active()) }), false);
});

test('analyzeRecord requires sign-in, a valid record and an active subscription', async () => {
  await assert.rejects(analyzeRecord.run(request(null, { kind: 'text', text: 'x' })), e => e.code === 'unauthenticated');
  const uid = newUid();
  await assert.rejects(analyzeRecord.run(request(uid, { kind: 'video' })), e => e.code === 'invalid-argument');
  await assert.rejects(analyzeRecord.run(request(uid, { kind: 'text', text: 'Conta de luz' })),
    e => e.code === 'permission-denied' && e.details?.reason === 'subscription-required');
  // Expired entitlement still blocks.
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() - 1000 });
  await assert.rejects(analyzeRecord.run(request(uid, { kind: 'text', text: 'Conta de luz' })), e => e.code === 'permission-denied');
  // Active subscription passes the gate; the emulator has no Gemini key, so it stops there without an AI call.
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5 });
  await assert.rejects(analyzeRecord.run(request(uid, { kind: 'text', text: 'Conta de luz' })), e => e.code === 'failed-precondition');
});

test('getSubscriptionStatus reports the stored entitlement', async () => {
  const uid = newUid();
  assert.equal((await getSubscriptionStatus.run(request(uid, {}))).active, false);
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, productId: 'lifesnap_premium', state: 'SUBSCRIPTION_STATE_ACTIVE' });
  const status = await getSubscriptionStatus.run(request(uid, {}));
  assert.equal(status.required, true);
  assert.equal(status.active, true);
  assert.equal(status.productId, 'lifesnap_premium');
});

test('reviewer access code grants the AI for 30 days and limits wrong attempts', async () => {
  const { redeemReviewerAccess } = require('../functions/lib/index.js');
  const previous = process.env.REVIEWER_ACCESS_CODE;
  process.env.REVIEWER_ACCESS_CODE = 'LSREV-7K2M-9QXP-4HTD';
  try {
    const uid = newUid();
    await assert.rejects(redeemReviewerAccess.run(request(null, { code: 'x' })), e => e.code === 'unauthenticated');
    await assert.rejects(redeemReviewerAccess.run(request(uid, { code: 'wrong-code-000000' })), e => e.code === 'permission-denied');
    const granted = await redeemReviewerAccess.run(request(uid, { code: 'lsrev-7k2m-9qxp-4htd' }));
    assert.equal(granted.active, true);
    assert.equal(granted.productId, 'reviewer_access');
    assert.ok(granted.expiryTimeMillis > Date.now() + 29 * 864e5);
    assert.equal((await getSubscriptionStatus.run(request(uid, {}))).active, true);

    const blocked = newUid();
    for (let i = 0; i < 5; i++) {
      await assert.rejects(redeemReviewerAccess.run(request(blocked, { code: `wrong-${i}-000000000` })), e => e.code === 'permission-denied');
    }
    await assert.rejects(redeemReviewerAccess.run(request(blocked, { code: 'LSREV-7K2M-9QXP-4HTD' })), e => e.code === 'resource-exhausted');

    const paid = newUid();
    await db.doc(subscriptionDocPath(paid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, productId: 'lifesnap_premium', state: 'SUBSCRIPTION_STATE_ACTIVE' });
    const kept = await redeemReviewerAccess.run(request(paid, { code: 'LSREV-7K2M-9QXP-4HTD' }));
    assert.equal(kept.productId, 'lifesnap_premium', 'a paid subscription is never replaced');

    process.env.REVIEWER_ACCESS_CODE = '';
    await assert.rejects(redeemReviewerAccess.run(request(newUid(), { code: 'LSREV-7K2M-9QXP-4HTD' })), e => e.code === 'permission-denied');
  } finally {
    if (previous === undefined) delete process.env.REVIEWER_ACCESS_CODE; else process.env.REVIEWER_ACCESS_CODE = previous;
  }
});
