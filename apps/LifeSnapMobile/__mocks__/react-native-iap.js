// Jest mock: the native Play Billing module is not available in tests.
const subscription = () => ({ remove: jest.fn() });
module.exports = {
  initConnection: jest.fn().mockResolvedValue(true),
  endConnection: jest.fn().mockResolvedValue(true),
  fetchProducts: jest.fn().mockResolvedValue([]),
  requestPurchase: jest.fn().mockResolvedValue(null),
  finishTransaction: jest.fn().mockResolvedValue(true),
  getAvailablePurchases: jest.fn().mockResolvedValue([]),
  purchaseUpdatedListener: jest.fn(subscription),
  purchaseErrorListener: jest.fn(subscription),
  ErrorCode: { UserCancelled: 'user-cancelled' },
};
