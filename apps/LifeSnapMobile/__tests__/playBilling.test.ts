import { pickPlan, purchasesToVerify, subscriptionRequest } from '../src/billing/playBilling';

const product: any = {
  id: 'lifesnap_pleno',
  platform: 'android',
  type: 'subs',
  title: 'LifeSnap Premium',
  displayPrice: 'R$ 29,90',
  subscriptionOffers: [
    { id: 'monthly', basePlanIdAndroid: 'monthly', offerTokenAndroid: 'base-token', displayPrice: 'R$ 29,90' },
    { id: 'trial-7d', basePlanIdAndroid: 'monthly', offerTokenAndroid: 'trial-token', displayPrice: 'Grátis por 7 dias' },
  ],
};

test('prefers a configured offer (e.g. free trial) over the base plan', () => {
  // Without the phases, the price shown is still the plan's, never "free".
  expect(pickPlan(product)).toEqual({
    sku: 'lifesnap_pleno', offerToken: 'trial-token', displayPrice: 'R$ 29,90', title: 'LifeSnap Premium', period: null, trialDays: null,
  });
});

test('the trial and the renewal price come from Google Play', () => {
  const phase = (formattedPrice: string, micros: string, billingPeriod: string, billingCycleCount = 1) =>
    ({ formattedPrice, priceAmountMicros: micros, billingPeriod, billingCycleCount });
  const month = phase('R$ 29,90', '29900000', 'P1M', 0);
  const [base, trial] = product.subscriptionOffers;
  const withTrial = (period: string) => pickPlan({
    ...product,
    subscriptionOffers: [
      { ...base, pricingPhasesAndroid: { pricingPhaseList: [month] } },
      { ...trial, pricingPhasesAndroid: { pricingPhaseList: [phase('Grátis', '0', period), month] } },
    ],
  });
  expect(withTrial('P7D')).toMatchObject({ displayPrice: 'R$ 29,90', period: 'por mês', trialDays: 7 });
  expect(withTrial('P1W')?.trialDays).toBe(7);
  const noTrial = pickPlan({ ...product, subscriptionOffers: [{ ...base, pricingPhasesAndroid: { pricingPhaseList: [month] } }] });
  expect(noTrial).toMatchObject({ period: 'por mês', trialDays: null });
});

test('Família is not for sale while the app cannot invite people, but is still recognised', () => {
  expect(SKUS_FOR_SALE).toEqual(['lifesnap_basic', 'lifesnap_pleno', 'lifesnap_gold']);
  const bought: any[] = [{ productId: 'lifesnap_familia', purchaseState: 'purchased', purchaseToken: 'f' }];
  expect(purchasesToVerify(bought)).toHaveLength(1);
});

test('falls back to the base plan and rejects products without offers', () => {
  expect(pickPlan({ ...product, subscriptionOffers: [product.subscriptionOffers[0]] })?.offerToken).toBe('base-token');
  expect(pickPlan({ ...product, subscriptionOffers: [] })).toBeNull();
  expect(pickPlan({ ...product, type: 'in-app' })).toBeNull();
  expect(pickPlan(null)).toBeNull();
});

test('only completed purchases of our product with a token are verified, once each', () => {
  const purchases: any[] = [
    { productId: 'lifesnap_pleno', purchaseState: 'purchased', purchaseToken: 'a' },
    { productId: 'lifesnap_pleno', purchaseState: 'purchased', purchaseToken: 'a' },
    { productId: 'lifesnap_pleno', purchaseState: 'pending', purchaseToken: 'b' },
    { productId: 'other', purchaseState: 'purchased', purchaseToken: 'c' },
    { productId: 'lifesnap_pleno', purchaseState: 'purchased', purchaseToken: null },
  ];
  expect(purchasesToVerify(purchases).map(p => p.purchaseToken)).toEqual(['a']);
});

test('builds the Play subscription request with the offer token', () => {
  expect(subscriptionRequest({ sku: 's', offerToken: 't', displayPrice: '', title: '', period: null, trialDays: null })).toEqual({
    type: 'subs',
    request: { google: { skus: ['s'], subscriptionOffers: [{ sku: 's', offerToken: 't' }] } },
  });
});

import { creditPacks, creditRequest, PLAN_INFO, SKUS_FOR_SALE } from '../src/billing/playBilling';

test('lists the four plans and the pay-as-you-go packs from the Play Store', () => {
  expect(Object.keys(PLAN_INFO)).toEqual(['lifesnap_basic', 'lifesnap_pleno', 'lifesnap_gold', 'lifesnap_familia']);
  const packs = creditPacks([
    { id: 'lifesnap_avulsa_10', type: 'in-app', displayPrice: 'US$ 0,15' },
    { id: 'lifesnap_avulsa_1', type: 'in-app', displayPrice: 'US$ 0,02' },
    { id: 'lifesnap_gold', type: 'subs', displayPrice: 'US$ 9,99' },
  ] as any);
  expect(packs.map(p => [p.sku, p.credits])).toEqual([['lifesnap_avulsa_1', 1], ['lifesnap_avulsa_10', 10]]);
  expect(creditRequest('lifesnap_avulsa_1')).toEqual({ type: 'in-app', request: { google: { skus: ['lifesnap_avulsa_1'] } } });
});

test('pack purchases are verified too', () => {
  const p: any[] = [{ productId: 'lifesnap_avulsa_10', purchaseState: 'purchased', purchaseToken: 'x' }];
  expect(purchasesToVerify(p)).toHaveLength(1);
});
