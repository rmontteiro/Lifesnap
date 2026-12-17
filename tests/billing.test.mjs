import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { entitlementFrom, isEntitlementActive, hashToken, createPlayApi } = require('../functions/lib/billing.js');
const { parseRecordInput, manualFormToText, InvalidRecordError, MAX_RECORD_BYTES } = require('../functions/lib/analyze.js');

const now = Date.parse('2026-12-16T12:00:00Z');
const products = new Set(['lifesnap_basic', 'lifesnap_pleno', 'lifesnap_gold', 'lifesnap_familia', 'lifesnap_familia_membro']);
const future = '2027-01-16T12:00:00Z';
const past = '2026-12-01T12:00:00Z';

test('active, grace period and canceled-but-not-expired subscriptions are entitled', () => {
  for (const state of ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED']) {
    const e = entitlementFrom({ subscriptionState: state, lineItems: [{ productId: 'lifesnap_pleno', expiryTime: future }] }, 'tok-123456789', products, now);
    assert.equal(e.entitled, true, state);
    assert.equal(e.productId, 'lifesnap_pleno');
    assert.equal(e.tokenHash, hashToken('tok-123456789'));
  }
});

test('expired, on hold, paused, pending, unknown product or past expiry are not entitled', () => {
  const cases = [
    { subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED', lineItems: [{ productId: 'lifesnap_pleno', expiryTime: future }] },
    { subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD', lineItems: [{ productId: 'lifesnap_pleno', expiryTime: future }] },
    { subscriptionState: 'SUBSCRIPTION_STATE_PAUSED', lineItems: [{ productId: 'lifesnap_pleno', expiryTime: future }] },
    { subscriptionState: 'SUBSCRIPTION_STATE_PENDING', lineItems: [{ productId: 'lifesnap_pleno', expiryTime: future }] },
    { subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', lineItems: [{ productId: 'other_app_product', expiryTime: future }] },
    { subscriptionState: 'SUBSCRIPTION_STATE_CANCELED', lineItems: [{ productId: 'lifesnap_pleno', expiryTime: past }] }
  ];
  for (const purchase of cases) assert.equal(entitlementFrom(purchase, 'tok-123456789', products, now).entitled, false, JSON.stringify(purchase));
});

test('stored entitlement is active only while not expired', () => {
  assert.equal(isEntitlementActive({ entitled: true, expiryTimeMillis: now + 1000 }, now), true);
  assert.equal(isEntitlementActive({ entitled: true, expiryTimeMillis: now - 1000 }, now), false);
  assert.equal(isEntitlementActive({ entitled: false, expiryTimeMillis: now + 1000 }, now), false);
  assert.equal(isEntitlementActive(undefined, now), false);
});

test('Play client calls subscriptionsv2 and the acknowledge endpoint with a bearer token', async () => {
  const calls = [];
  const fakeFetch = async (url, init = {}) => { calls.push({ url, init }); return { ok: true, json: async () => ({ subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE' }) }; };
  const api = createPlayApi(async () => 'access-token', fakeFetch);
  await api.getSubscription('com.lifesnapmobile', 'tok/1');
  await api.acknowledge('com.lifesnapmobile', 'lifesnap_pleno', 'tok/1');
  assert.match(calls[0].url, /applications\/com\.lifesnapmobile\/purchases\/subscriptionsv2\/tokens\/tok%2F1$/);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer access-token');
  assert.match(calls[1].url, /purchases\/subscriptions\/lifesnap_pleno\/tokens\/tok%2F1:acknowledge$/);
  assert.equal(calls[1].init.method, 'POST');
});

test('every record kind is accepted with the right content', () => {
  const b64 = Buffer.from('fake').toString('base64');
  assert.equal(parseRecordInput({ kind: 'photo', mimeType: 'image/jpeg', dataBase64: b64 }).input.mimeType, 'image/jpeg');
  assert.equal(parseRecordInput({ kind: 'audio', mimeType: 'audio/mp4', dataBase64: b64 }).input.kind, 'file');
  assert.equal(parseRecordInput({ kind: 'document', mimeType: 'application/pdf', dataBase64: b64 }).input.kind, 'file');
  assert.equal(parseRecordInput({ kind: 'text', text: 'Reunião de pais 20/01' }).input.text, 'Reunião de pais 20/01');
  const manual = parseRecordInput({ kind: 'manual', fields: { title: 'Dentista', dueDate: '20/01', amount: 150 } });
  assert.equal(manual.input.text, 'Título: Dentista\nData: 20/01\nValor: 150');
});

test('invalid records are rejected before any AI call', () => {
  const b64 = Buffer.from('fake').toString('base64');
  const bad = [
    undefined,
    { kind: 'video' },
    { kind: 'photo', mimeType: 'audio/mp4', dataBase64: b64 },
    { kind: 'audio', mimeType: 'image/png', dataBase64: b64 },
    { kind: 'photo', mimeType: 'image/jpeg', dataBase64: 'not base64!' },
    { kind: 'photo', mimeType: 'image/jpeg', dataBase64: 'A'.repeat(Math.ceil(MAX_RECORD_BYTES / 3) * 4 + 4) },
    { kind: 'text', text: '   ' },
    { kind: 'text', text: 'x'.repeat(8001) },
    { kind: 'manual', fields: {} },
    { kind: 'manual', fields: { title: { nested: true } } }
  ];
  for (const data of bad) assert.throws(() => parseRecordInput(data), InvalidRecordError, JSON.stringify(data)?.slice(0, 80));
  assert.throws(() => manualFormToText(null), InvalidRecordError);
});

test('reviewer code: matches ignoring case, spaces and dashes; rejects short or missing secrets', () => {
  const { reviewerCodeMatches } = require('../functions/lib/billing.js');
  const secret = 'LSREV-7K2M-9QXP-4HTD';
  assert.equal(reviewerCodeMatches('lsrev 7k2m 9qxp 4htd', secret), true);
  assert.equal(reviewerCodeMatches('LSREV-7K2M-9QXP-4HTE', secret), false);
  assert.equal(reviewerCodeMatches('', secret), false);
  assert.equal(reviewerCodeMatches(123, secret), false);
  assert.equal(reviewerCodeMatches('SHORT', 'SHORT'), false, 'secrets under 16 characters are ignored');
  assert.equal(reviewerCodeMatches('anything', undefined), false);
});

const { PLANS, allowanceFor, planForProduct, quotaMonth, CREDIT_PRODUCTS, SUBSCRIPTION_PRODUCT_IDS } = require('../functions/lib/plans.js');

test('approved plan allowances: Basic 100, Pleno 300, Gold 750, Família 750 for 4 + 150 per extra member', () => {
  assert.deepEqual(Object.values(PLANS).map(p => [p.id, p.monthlyQuota]), [['basic', 100], ['pleno', 300], ['gold', 750], ['familia', 750]]);
  assert.deepEqual(allowanceFor(planForProduct('lifesnap_familia'), 0), { monthlyQuota: 750, maxMembers: 4 });
  assert.deepEqual(allowanceFor(planForProduct('lifesnap_familia'), 2), { monthlyQuota: 1050, maxMembers: 6 });
  assert.deepEqual(allowanceFor(planForProduct('lifesnap_gold'), 3), { monthlyQuota: 750, maxMembers: 1 });
  assert.deepEqual(CREDIT_PRODUCTS, { lifesnap_avulsa_1: 1, lifesnap_avulsa_10: 10 });
  assert.ok(SUBSCRIPTION_PRODUCT_IDS.includes('lifesnap_familia_membro'));
  assert.equal(planForProduct('lifesnap_premium'), null);
});

test('Família purchase with add-on members raises the allowance; add-ons on other plans are ignored', () => {
  const fam = entitlementFrom({
    subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    lineItems: [
      { productId: 'lifesnap_familia', expiryTime: future },
      { productId: 'lifesnap_familia_membro', expiryTime: future },
      { productId: 'lifesnap_familia_membro', expiryTime: future },
      { productId: 'lifesnap_familia_membro', expiryTime: past }
    ]
  }, 'tok-123456789', products, now);
  assert.deepEqual([fam.entitled, fam.plan, fam.extraMembers, fam.monthlyQuota, fam.maxMembers], [true, 'familia', 2, 1050, 6]);
  const gold = entitlementFrom({ subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', lineItems: [
    { productId: 'lifesnap_gold', expiryTime: future }, { productId: 'lifesnap_familia_membro', expiryTime: future }
  ] }, 'tok-123456789', products, now);
  assert.deepEqual([gold.plan, gold.extraMembers, gold.monthlyQuota], ['gold', 0, 750]);
  const onlyAddon = entitlementFrom({ subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', lineItems: [{ productId: 'lifesnap_familia_membro', expiryTime: future }] }, 'tok-123456789', products, now);
  assert.equal(onlyAddon.entitled, false);
});

test('allowances reset on the 1st of each month in Brazil time', () => {
  assert.equal(quotaMonth(Date.parse('2027-01-01T02:00:00Z')), '2026-12');
  assert.equal(quotaMonth(Date.parse('2027-01-01T03:00:00Z')), '2027-01');
});

test('Play client calls the one-time product get and consume endpoints', async () => {
  const calls = [];
  const fakeFetch = async (url, init = {}) => { calls.push({ url, init }); return { ok: true, json: async () => ({ purchaseState: 0 }) }; };
  const api = createPlayApi(async () => 't', fakeFetch);
  await api.getProductPurchase('com.lifesnapmobile', 'lifesnap_avulsa_10', 'tok');
  await api.consumeProduct('com.lifesnapmobile', 'lifesnap_avulsa_10', 'tok');
  assert.match(calls[0].url, /purchases\/products\/lifesnap_avulsa_10\/tokens\/tok$/);
  assert.match(calls[1].url, /purchases\/products\/lifesnap_avulsa_10\/tokens\/tok:consume$/);
});
