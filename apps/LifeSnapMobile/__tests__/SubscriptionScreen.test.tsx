import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import * as IAP from 'react-native-iap';
import { Platform } from 'react-native';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 48, left: 0 }) }));
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => ({ currentUser: { uid: 'me' } }) }));
jest.mock('../src/api', () => ({
  api: {
    getSubscriptionStatus: jest.fn().mockResolvedValue({ required: true, active: false, productId: null, expiryTimeMillis: null, state: null }),
    verifyPlaySubscription: jest.fn().mockResolvedValue({ active: true, productId: 'lifesnap_pleno', expiryTimeMillis: 1, state: 'SUBSCRIPTION_STATE_ACTIVE' }),
  },
}));
import { api } from '../src/api';
import SubscriptionScreen from '../src/screens/SubscriptionScreen';

const product = {
  id: 'lifesnap_pleno', platform: 'android', type: 'subs', title: 'LifeSnap Premium', displayPrice: 'R$ 29,90',
  subscriptionOffers: [{ id: 'monthly', basePlanIdAndroid: 'monthly', offerTokenAndroid: 'base-token', displayPrice: 'R$ 29,90' }],
};

// Buying is through Google Play (the last test is the iPhone's screen).
beforeEach(() => {
  (Platform as { OS: string }).OS = 'android';
});

const texts = (r: ReactTestRenderer.ReactTestRenderer) =>
  r.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
    .map(n => [].concat(n.props.children).filter(c => typeof c === 'string' || typeof c === 'number').join('')).join(' | ');

test('shows the Play plan, buys it and sends the purchase token to the server', async () => {
  (IAP.fetchProducts as jest.Mock).mockResolvedValue([product]);
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<SubscriptionScreen />); });
  expect(texts(r)).toContain('Sem plano ativo');
  expect(texts(r)).toContain('300 análises por mês');
  expect(texts(r)).toContain('R$ 29,90');
  // No trial configured in Google Play: the screen must not promise one.
  expect(texts(r)).not.toContain('dias grátis');

  const buy = r.root.find(n => n.props.accessibilityLabel === 'Assinar Pleno' && typeof n.props.onPress === 'function');
  await act(async () => { await buy.props.onPress(); });
  expect(IAP.requestPurchase).toHaveBeenCalledWith({
    type: 'subs', request: { google: { skus: ['lifesnap_pleno'], subscriptionOffers: [{ sku: 'lifesnap_pleno', offerToken: 'base-token' }] } },
  });

  const listener = (IAP.purchaseUpdatedListener as jest.Mock).mock.calls[0][0];
  const purchase = { productId: 'lifesnap_pleno', purchaseState: 'purchased', purchaseToken: 'play-token-123' };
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

test('buys a pay-as-you-go pack, sends it to the server and consumes it', async () => {
  const pack = { id: 'lifesnap_avulsa_10', platform: 'android', type: 'in-app', title: '10 análises', displayPrice: 'US$ 0,15' };
  (IAP.fetchProducts as jest.Mock).mockImplementation(async ({ type }: any) => (type === 'subs' ? [product] : [pack]));
  (api as any).verifyPlayCredits = jest.fn().mockResolvedValue({ granted: 10, balance: 10 });
  (IAP.purchaseUpdatedListener as jest.Mock).mockClear();
  (IAP.finishTransaction as jest.Mock).mockClear();
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<SubscriptionScreen />); });
  const buyPack = r.root.find(n => n.props.accessibilityLabel === 'Comprar 10 análise(s)' && typeof n.props.onPress === 'function');
  await act(async () => { await buyPack.props.onPress(); });
  expect(IAP.requestPurchase).toHaveBeenLastCalledWith({ type: 'in-app', request: { google: { skus: ['lifesnap_avulsa_10'] } } });
  const listener = (IAP.purchaseUpdatedListener as jest.Mock).mock.calls[0][0];
  const purchase = { productId: 'lifesnap_avulsa_10', purchaseState: 'purchased', purchaseToken: 'credit-token-123' };
  await act(async () => { await listener(purchase); });
  expect((api as any).verifyPlayCredits).toHaveBeenCalledWith('lifesnap_avulsa_10', 'credit-token-123');
  expect(IAP.finishTransaction).toHaveBeenCalledWith({ purchase, isConsumable: true });
  await act(async () => { r.unmount(); });
});

test('shows the plan and how many analyses are left this month', async () => {
  (api.getSubscriptionStatus as jest.Mock).mockResolvedValueOnce({
    required: true, active: true, productId: 'lifesnap_gold', plan: 'gold', monthlyQuota: 750, usedThisMonth: 50,
    credits: 3, expiryTimeMillis: Date.parse('2027-01-17'), state: 'SUBSCRIPTION_STATE_ACTIVE',
  });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<SubscriptionScreen />); });
  expect(texts(r)).toContain('Plano Gold ✓');
  expect(texts(r)).toContain('700 de 750 análises restantes este mês');
  expect(texts(r)).toContain('3 análise(s) avulsa(s)');
  await act(async () => { r.unmount(); });
});

test('with no plan for sale yet, the access code field is already open', async () => {
  (IAP.fetchProducts as jest.Mock).mockResolvedValue([]);
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<SubscriptionScreen />); });
  expect(texts(r)).toContain('Os planos ainda não estão à venda');
  expect(r.root.findAll(n => n.props.accessibilityLabel === 'Código de acesso' && typeof n.props.onChangeText === 'function').length).toBeGreaterThan(0);
  await act(async () => { r.unmount(); });
});

test('the iPhone sells nothing yet and never opens the store', async () => {
  (Platform as { OS: string }).OS = 'ios';
  jest.clearAllMocks();
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<SubscriptionScreen />); });
  expect(texts(r)).toContain('Os planos ainda não estão à venda no iPhone.');
  expect(IAP.initConnection).not.toHaveBeenCalled();
});
