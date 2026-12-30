import React from 'react';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';

jest.mock('../src/billing/storeConfig', () => ({ IS_APTOIDE: true, APTOIDE_PUBLIC_KEY: 'public-key' }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 48, left: 0 }) }));
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => ({ currentUser: { uid: 'me' } }) }));
// The Aptoide edition must never touch Google Play Billing: its native side is not in that app.
jest.mock('react-native-iap', () => { throw new Error('react-native-iap loaded in the Aptoide edition'); });
jest.mock('../src/api', () => ({
  api: {
    getSubscriptionStatus: jest.fn().mockResolvedValue({ required: true, active: false, productId: null, expiryTimeMillis: null, state: null }),
    verifyAptoidePurchase: jest.fn().mockResolvedValue({ kind: 'pass', granted: true }),
  },
}));

const billing = {
  connect: jest.fn().mockResolvedValue(true),
  getProducts: jest.fn(async (ids: string[]) => ids.map(id => ({ id, title: id, displayPrice: `R$ ${id.length}` }))),
  getPurchases: jest.fn().mockResolvedValue([]),
  buy: jest.fn().mockResolvedValue(true),
};

const { api } = require('../src/api');
const SubscriptionScreen = require('../src/screens/SubscriptionScreen').default;
let r: ReactTestRenderer.ReactTestRenderer;
const texts = () => r.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
  .map(n => [].concat(n.props.children).filter(c => typeof c === 'string').join('')).join(' | ');
const open = () => act(async () => { r = ReactTestRenderer.create(<SubscriptionScreen />); });

beforeEach(() => {
  (Platform as { OS: string }).OS = 'android';
  NativeModules.LifeSnapAptoideBilling = billing;
  jest.clearAllMocks();
});
afterEach(() => act(async () => r.unmount()));

test('sells 30-day plans and delivers the purchase through the server', async () => {
  await open();
  expect(billing.connect).toHaveBeenCalledWith('public-key');
  expect(texts()).toContain('por 30 dias');
  expect(texts()).toContain('não renova sozinho');
  expect(texts()).not.toContain('Google Play');
  const plan = r.root.find(n => n.props.accessibilityLabel === 'Comprar Pleno por 30 dias' && typeof n.props.onPress === 'function');
  await act(async () => { await plan.props.onPress(); });
  expect(billing.buy).toHaveBeenCalledWith('lifesnap_pleno_30d');
  await act(async () => {
    DeviceEventEmitter.emit('LifeSnapAptoidePurchase', {
      code: 0, purchases: [{ productId: 'lifesnap_pleno_30d', purchaseToken: 'aptoide-token', purchaseState: 'purchased' }],
    });
  });
  expect(api.verifyAptoidePurchase).toHaveBeenCalledWith('lifesnap_pleno_30d', 'aptoide-token');
});

test('delivers a purchase that was paid and left waiting', async () => {
  billing.getPurchases.mockResolvedValueOnce([{ productId: 'lifesnap_avulsa_10', purchaseToken: 'waiting', purchaseState: 'purchased' }]);
  await open();
  expect(api.verifyAptoidePurchase).toHaveBeenCalledWith('lifesnap_avulsa_10', 'waiting');
});

test('says the store is unavailable, and keeps the access code, when billing does not connect', async () => {
  billing.connect.mockRejectedValueOnce(new Error('x'));
  await open();
  expect(texts()).toContain('A loja não está disponível agora.');
  expect(r.root.findAll(n => n.props.accessibilityLabel === 'Código de acesso').length).toBeGreaterThan(0);
});
