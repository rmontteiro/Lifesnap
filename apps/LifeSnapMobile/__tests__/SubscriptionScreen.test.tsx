import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import * as IAP from 'react-native-iap';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children }));
jest.mock('../src/api', () => ({
  api: {
    getSubscriptionStatus: jest.fn().mockResolvedValue({ required: true, active: false, productId: null, expiryTimeMillis: null, state: null }),
    verifyPlaySubscription: jest.fn().mockResolvedValue({ active: true, productId: 'lifesnap_premium', expiryTimeMillis: 1, state: 'SUBSCRIPTION_STATE_ACTIVE' }),
  },
}));
import { api } from '../src/api';
import SubscriptionScreen from '../src/screens/SubscriptionScreen';

const product = {
  id: 'lifesnap_premium', platform: 'android', type: 'subs', title: 'LifeSnap Premium', displayPrice: 'R$ 29,90',
  subscriptionOffers: [{ id: 'monthly', basePlanIdAndroid: 'monthly', offerTokenAndroid: 'base-token', displayPrice: 'R$ 29,90' }],
};

const texts = (r: ReactTestRenderer.ReactTestRenderer) =>
  r.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
    .map(n => [].concat(n.props.children).filter(c => typeof c === 'string').join('')).join(' | ');

test('shows the Play plan, buys it and sends the purchase token to the server', async () => {
  (IAP.fetchProducts as jest.Mock).mockResolvedValue([product]);
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<SubscriptionScreen />); });
  expect(texts(r)).toContain('Sem assinatura ativa');
  expect(texts(r)).toContain('R$ 29,90');

  const buy = r.root.findAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function')[0];
  await act(async () => { await buy.props.onPress(); });
  expect(IAP.requestPurchase).toHaveBeenCalledWith({
    type: 'subs', request: { google: { skus: ['lifesnap_premium'], subscriptionOffers: [{ sku: 'lifesnap_premium', offerToken: 'base-token' }] } },
  });

  const listener = (IAP.purchaseUpdatedListener as jest.Mock).mock.calls[0][0];
  const purchase = { productId: 'lifesnap_premium', purchaseState: 'purchased', purchaseToken: 'play-token-123' };
  await act(async () => { await listener(purchase); });
  expect(api.verifyPlaySubscription).toHaveBeenCalledWith('play-token-123');
  expect(IAP.finishTransaction).toHaveBeenCalledWith({ purchase, isConsumable: false });
  await act(async () => { r.unmount(); });
});

test('a reviewer can type the access code, which the server checks', async () => {
  (IAP.fetchProducts as jest.Mock).mockResolvedValue([product]);
  (api as any).redeemReviewerAccess = jest.fn().mockResolvedValue({ active: true, productId: 'reviewer_access', expiryTimeMillis: 1, state: 'REVIEWER_ACCESS' });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<SubscriptionScreen />); });
  const link = r.root.find(n => n.props.accessibilityRole === 'link' && typeof n.props.onPress === 'function');
  await act(async () => { link.props.onPress(); });
  const input = r.root.find(n => n.props.accessibilityLabel === 'Código de acesso' && typeof n.props.onChangeText === 'function');
  await act(async () => { input.props.onChangeText(' LSREV-7K2M-9QXP-4HTD '); });
  const activate = r.root.find(n => n.props.accessibilityLabel === 'Ativar código' && typeof n.props.onPress === 'function');
  const statusCalls = (api.getSubscriptionStatus as jest.Mock).mock.calls.length;
  await act(async () => { await activate.props.onPress(); });
  expect((api as any).redeemReviewerAccess).toHaveBeenCalledWith('LSREV-7K2M-9QXP-4HTD');
  expect((api.getSubscriptionStatus as jest.Mock).mock.calls.length).toBe(statusCalls + 1);
  await act(async () => { r.unmount(); });
});
