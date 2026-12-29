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
const { analyzeRecord, organizeNote, deleteMyAccount, getSubscriptionStatus } = require('../functions/lib/index.js');
const { deleteAccountData } = require('../functions/lib/account.js');
const { reserveAnalysis, refundAnalysis, monthlyUsagePath, QuotaError } = require('../functions/lib/quota.js');
const { quotaMonth } = require('../functions/lib/plans.js');
const { verifyAndGrantCredits, creditsDocPath } = require('../functions/lib/billing.js');

const products = new Set(['lifesnap_pleno']);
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
  lineItems: [{ productId: 'lifesnap_pleno', expiryTime: new Date(expiry).toISOString() }]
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
  assert.deepEqual(acks, [{ pkg: 'com.lifesnapmobile', productId: 'lifesnap_pleno', token }]);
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
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, plan: 'basic', monthlyQuota: 100 });
  await assert.rejects(analyzeRecord.run(request(uid, { kind: 'text', text: 'Conta de luz' })), e => e.code === 'failed-precondition');
  // The reserved analysis was given back because the AI could not run.
  const month = quotaMonth(Date.now());
  assert.equal((await db.doc(monthlyUsagePath(uid, month)).get()).get('aiRequests'), 0);
});

test('organizeNote has the same gates as analyzeRecord and gives the analysis back when the AI cannot run', async () => {
  const draft = { kind: 'text', text: 'ligaram da clinica', event: { title: 'Dentista', dueDate: '2027-01-20', dueTime: null } };
  await assert.rejects(organizeNote.run(request(null, draft)), e => e.code === 'unauthenticated');
  const uid = newUid();
  await assert.rejects(organizeNote.run(request(uid, { ...draft, kind: 'photo' })), e => e.code === 'invalid-argument');
  await assert.rejects(organizeNote.run(request(uid, draft)), e => e.code === 'permission-denied' && e.details?.reason === 'subscription-required');
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, plan: 'basic', monthlyQuota: 100 });
  await assert.rejects(organizeNote.run(request(uid, draft)), e => e.code === 'failed-precondition');
  assert.equal((await db.doc(monthlyUsagePath(uid, quotaMonth(Date.now()))).get()).get('aiRequests'), 0);
});

test('getSubscriptionStatus reports the stored entitlement', async () => {
  const uid = newUid();
  assert.equal((await getSubscriptionStatus.run(request(uid, {}))).active, false);
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, productId: 'lifesnap_pleno', state: 'SUBSCRIPTION_STATE_ACTIVE' });
  const status = await getSubscriptionStatus.run(request(uid, {}));
  assert.equal(status.required, true);
  assert.equal(status.active, true);
  assert.equal(status.productId, 'lifesnap_pleno');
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
    await db.doc(subscriptionDocPath(paid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, productId: 'lifesnap_pleno', state: 'SUBSCRIPTION_STATE_ACTIVE' });
    const kept = await redeemReviewerAccess.run(request(paid, { code: 'LSREV-7K2M-9QXP-4HTD' }));
    assert.equal(kept.productId, 'lifesnap_pleno', 'a paid subscription is never replaced');

    process.env.REVIEWER_ACCESS_CODE = '';
    await assert.rejects(redeemReviewerAccess.run(request(newUid(), { code: 'LSREV-7K2M-9QXP-4HTD' })), e => e.code === 'permission-denied');
  } finally {
    if (previous === undefined) delete process.env.REVIEWER_ACCESS_CODE; else process.env.REVIEWER_ACCESS_CODE = previous;
  }
});

const reserve = (uid, extra = {}) => reserveAnalysis({ db, uid, billingEnforced: true, dailyLimit: 100, ...extra });
const quotaReason = reason => e => e instanceof QuotaError && e.reason === reason;

test('Basic allows 100 analyses a month, then falls back to credits, then refuses', async () => {
  const uid = newUid();
  const now = Date.parse('2026-12-17T15:00:00Z');
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: now + 60 * 864e5, plan: 'basic', monthlyQuota: 100 });
  await db.doc(monthlyUsagePath(uid, '2026-12')).set({ aiRequests: 99 });
  assert.equal((await reserve(uid, { now })).source, 'plan');
  await assert.rejects(reserve(uid, { now }), quotaReason('monthly-limit'));
  await db.doc(creditsDocPath(uid)).set({ balance: 1 });
  const r = await reserve(uid, { now });
  assert.equal(r.source, 'credit');
  assert.equal((await db.doc(creditsDocPath(uid)).get()).get('balance'), 0);
  await refundAnalysis(db, uid, r);
  assert.equal((await db.doc(creditsDocPath(uid)).get()).get('balance'), 1, 'a failed AI call gives the credit back');
  // A new month starts a new allowance.
  assert.equal((await reserve(uid, { now: Date.parse('2027-01-02T15:00:00Z') })).source, 'plan');
});

test('without a plan, pay-as-you-go credits are used; without credits it asks for a plan', async () => {
  const uid = newUid();
  await assert.rejects(reserve(uid), quotaReason('subscription-required'));
  await db.doc(creditsDocPath(uid)).set({ balance: 2 });
  assert.equal((await reserve(uid)).source, 'credit');
  assert.equal((await db.doc(creditsDocPath(uid)).get()).get('balance'), 1);
});

test('the daily safety ceiling applies to every plan', async () => {
  const uid = newUid();
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, plan: 'gold', monthlyQuota: 750 });
  await reserve(uid, { dailyLimit: 1 });
  await assert.rejects(reserve(uid, { dailyLimit: 1 }), quotaReason('daily-limit'));
});

test('family members share the owner\'s Família allowance, up to the member cap', async () => {
  const owner = newUid();
  const member = newUid();
  const fid = `fam-${randomUUID().replaceAll('-', '')}`;
  const family = db.doc(`families/${fid}`);
  await family.set({ status: 'active' });
  await family.collection('members').doc(owner).set({ status: 'active', role: 'owner' });
  await family.collection('members').doc(member).set({ status: 'active', role: 'member' });
  await db.doc(subscriptionDocPath(owner)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, plan: 'familia', monthlyQuota: 750, maxMembers: 2 });
  const r = await reserve(member, { fid });
  assert.equal(r.payerUid, owner);
  assert.equal((await db.doc(monthlyUsagePath(owner, r.month)).get()).get('aiRequests'), 1);
  // A third active member exceeds a 2-member cap.
  const third = newUid();
  await family.collection('members').doc(third).set({ status: 'active', role: 'member' });
  await assert.rejects(reserve(third, { fid }), quotaReason('family-full'));
  // An owner on another plan does not share.
  await db.doc(subscriptionDocPath(owner)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, plan: 'gold', monthlyQuota: 750 });
  await assert.rejects(reserve(member, { fid }), quotaReason('subscription-required'));
  await db.recursiveDelete(family);
});

test('a pay-as-you-go purchase adds credits once, is consumed, and cannot be reused by another account', async () => {
  const uid = newUid();
  const token = `credit-${randomUUID()}`;
  const consumed = [];
  const play = {
    getProductPurchase: async () => ({ purchaseState: 0, consumptionState: 0 }),
    consumeProduct: async (pkg, productId, t) => { consumed.push(productId); },
    getSubscription: async () => ({}), acknowledge: async () => {}
  };
  const args = { db, play, packageName: 'com.lifesnapmobile', productId: 'lifesnap_avulsa_10', purchaseToken: token, creditProducts: { lifesnap_avulsa_10: 10 } };
  assert.deepEqual(await verifyAndGrantCredits({ ...args, uid }), { granted: 10, balance: 10 });
  assert.deepEqual(await verifyAndGrantCredits({ ...args, uid }), { granted: 0, balance: 10 }, 'retry does not grant twice');
  await assert.rejects(verifyAndGrantCredits({ ...args, uid: newUid() }), e => e.reason === 'already-used');
  assert.deepEqual(consumed, ['lifesnap_avulsa_10', 'lifesnap_avulsa_10']);
  await assert.rejects(verifyAndGrantCredits({ ...args, uid, productId: 'something_else' }), e => e.reason === 'unknown-product');
  const pendingPlay = { ...play, getProductPurchase: async () => ({ purchaseState: 2 }) };
  await assert.rejects(verifyAndGrantCredits({ ...args, play: pendingPlay, uid, purchaseToken: `p-${randomUUID()}` }), e => e.reason === 'not-purchased');
});

test('getSubscriptionStatus reports plan, allowance, usage and credits', async () => {
  const uid = newUid();
  const month = quotaMonth(Date.now());
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, productId: 'lifesnap_gold', plan: 'gold', monthlyQuota: 750, maxMembers: 1 });
  await db.doc(monthlyUsagePath(uid, month)).set({ aiRequests: 12 });
  await db.doc(creditsDocPath(uid)).set({ balance: 3 });
  const s = await getSubscriptionStatus.run(request(uid, {}));
  assert.deepEqual([s.plan, s.monthlyQuota, s.usedThisMonth, s.credits], ['gold', 750, 12, 3]);
});

test('analyzeRecord refuses a PDF over 10 pages before using the plan allowance', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 0; i < 11; i++) doc.addPage();
  const dataBase64 = Buffer.from(await doc.save()).toString('base64');
  const uid = newUid();
  await db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, plan: 'basic', monthlyQuota: 100 });
  await assert.rejects(analyzeRecord.run(request(uid, { kind: 'document', mimeType: 'application/pdf', dataBase64 })),
    e => e.code === 'invalid-argument' && e.details?.reason === 'pdf-too-long');
  assert.equal((await db.doc(monthlyUsagePath(uid, quotaMonth(Date.now()))).get()).exists, false);
});

test('deleting an account erases its data and keeps only an anonymous mark of one-time purchases', async () => {
  const uid = newUid();
  const other = newUid();
  const subToken = `tok-${randomUUID()}`;
  const creditToken = `tok-${randomUUID()}`;
  await verifyAndStore({ db, play: fakePlay(active()), uid, packageName: 'lifesnap.apt', purchaseToken: subToken, allowedProducts: products });
  const creditPlay = { ...fakePlay(active()), getProductPurchase: async () => ({ purchaseState: 0, consumptionState: 0 }), consumeProduct: async () => {} };
  const credit = { db, play: creditPlay, packageName: 'lifesnap.apt', productId: 'lifesnap_avulsa_10', purchaseToken: creditToken, creditProducts: { lifesnap_avulsa_10: 10 } };
  await verifyAndGrantCredits({ ...credit, uid });
  await db.doc(`users/${uid}/usage/2026-12-22`).set({ aiRequests: 3 });
  await db.doc(`users/${other}/usage/2026-12-22`).set({ aiRequests: 1 });

  const deletedLogins = [];
  await deleteAccountData({ db, uid, deleteLogin: async id => { deletedLogins.push(id); } });

  assert.deepEqual(deletedLogins, [uid]);
  assert.equal((await db.doc(`users/${uid}`).listCollections()).length, 0);
  assert.equal((await db.doc(tokenDocPath(hashToken(subToken))).get()).exists, false);
  const mark = await db.doc(`playCreditTokens/${hashToken(creditToken)}`).get();
  assert.equal(mark.get('uid'), null);
  assert.equal(JSON.stringify(mark.data()).includes(uid), false);
  await assert.rejects(verifyAndGrantCredits({ ...credit, uid: other }), { reason: 'already-used' });
  assert.equal((await db.doc(`users/${other}/usage/2026-12-22`).get()).get('aiRequests'), 1);

  // Repeating the request is harmless; other login failures are reported.
  await deleteAccountData({ db, uid, deleteLogin: async () => { throw Object.assign(new Error('gone'), { code: 'auth/user-not-found' }); } });
  await assert.rejects(deleteAccountData({ db, uid, deleteLogin: async () => { throw new Error('boom'); } }), /boom/);
});

test('deleteMyAccount requires sign-in and an explicit confirmation', async () => {
  await assert.rejects(deleteMyAccount.run(request(null, { confirm: true })), { code: 'unauthenticated' });
  await assert.rejects(deleteMyAccount.run(request(newUid(), {})), { code: 'invalid-argument' });
});

// Free readings: per account and per phone, with a ceiling for everybody together.
const free = { limit: 5, ceiling: 1_000_000 };
const newDevice = () => (randomUUID() + randomUUID()).replaceAll('-', '');
const useAll = async (uid, deviceHash) => {
  for (let i = 0; i < free.limit; i++) assert.equal((await reserve(uid, { deviceHash, free })).source, 'free');
};

test('without a plan there are 5 free readings a month, then it says they are over', async () => {
  const uid = newUid();
  const deviceHash = newDevice();
  await useAll(uid, deviceHash);
  await assert.rejects(reserve(uid, { deviceHash, free }), quotaReason('free-limit'));
});

test('another account on the same phone, or the same account on another phone, gets no new batch', async () => {
  const first = newUid();
  const deviceHash = newDevice();
  await useAll(first, deviceHash);
  await assert.rejects(reserve(newUid(), { deviceHash, free }), quotaReason('free-limit'));
  await assert.rejects(reserve(first, { deviceHash: newDevice(), free }), quotaReason('free-limit'));
});

test('an app that does not identify the phone gets no free readings', async () => {
  await assert.rejects(reserve(newUid(), { free }), quotaReason('subscription-required'));
});

test('a failed reading gives the free one back', async () => {
  const uid = newUid();
  const deviceHash = newDevice();
  await useAll(uid, deviceHash);
  const month = quotaMonth(Date.now());
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  await refundAnalysis(db, uid, { payerUid: uid, source: 'free', month, day, deviceHash });
  assert.equal((await reserve(uid, { deviceHash, free })).source, 'free');
});

test('the ceiling for everybody stops free readings without saying the person used theirs', async () => {
  await assert.rejects(reserve(newUid(), { deviceHash: newDevice(), free: { limit: 5, ceiling: 0 } }), quotaReason('free-unavailable'));
});

test('getSubscriptionStatus reports the free readings used by this phone', async () => {
  const uid = newUid();
  const deviceHash = newDevice();
  await reserve(uid, { deviceHash, free });
  const status = await getSubscriptionStatus.run(request(uid, { device: deviceHash }));
  assert.equal(status.freeUsed, 1);
  assert.equal(status.freeLimit, 5);
  assert.equal('freeUsed' in (await getSubscriptionStatus.run(request(uid, {}))), false);
});
