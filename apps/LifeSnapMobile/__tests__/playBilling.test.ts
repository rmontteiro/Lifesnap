import { pickPlan, purchasesToVerify, subscriptionRequest } from '../src/billing/playBilling';

const product: any = {
  id: 'lifesnap_premium',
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
  expect(pickPlan(product)).toEqual({ sku: 'lifesnap_premium', offerToken: 'trial-token', displayPrice: 'Grátis por 7 dias', title: 'LifeSnap Premium' });
});

test('falls back to the base plan and rejects products without offers', () => {
  expect(pickPlan({ ...product, subscriptionOffers: [product.subscriptionOffers[0]] })?.offerToken).toBe('base-token');
  expect(pickPlan({ ...product, subscriptionOffers: [] })).toBeNull();
  expect(pickPlan({ ...product, type: 'in-app' })).toBeNull();
  expect(pickPlan(null)).toBeNull();
});

test('only completed purchases of our product with a token are verified, once each', () => {
  const purchases: any[] = [
    { productId: 'lifesnap_premium', purchaseState: 'purchased', purchaseToken: 'a' },
    { productId: 'lifesnap_premium', purchaseState: 'purchased', purchaseToken: 'a' },
    { productId: 'lifesnap_premium', purchaseState: 'pending', purchaseToken: 'b' },
    { productId: 'other', purchaseState: 'purchased', purchaseToken: 'c' },
    { productId: 'lifesnap_premium', purchaseState: 'purchased', purchaseToken: null },
  ];
  expect(purchasesToVerify(purchases).map(p => p.purchaseToken)).toEqual(['a']);
});

test('builds the Play subscription request with the offer token', () => {
  expect(subscriptionRequest({ sku: 's', offerToken: 't', displayPrice: '', title: '' })).toEqual({
    type: 'subs',
    request: { google: { skus: ['s'], subscriptionOffers: [{ sku: 's', offerToken: 't' }] } },
  });
});
