// Minimal stand-in for react-native-notify-kit in tests (the real module is native).
const notifee = {
  getNotificationSettings: jest.fn().mockResolvedValue({ authorizationStatus: 1 }),
  requestPermission: jest.fn().mockResolvedValue({ authorizationStatus: 1 }),
  setNotificationCategories: jest.fn().mockResolvedValue(undefined),
  createChannel: jest.fn().mockResolvedValue('lifesnap-reminders'),
  createTriggerNotification: jest.fn().mockResolvedValue('id'),
  getTriggerNotificationIds: jest.fn().mockResolvedValue([]),
  onBackgroundEvent: jest.fn(),
  onForegroundEvent: jest.fn(() => () => undefined),
  getInitialNotification: jest.fn().mockResolvedValue(null),
  cancelDisplayedNotification: jest.fn().mockResolvedValue(undefined),
  cancelTriggerNotifications: jest.fn().mockResolvedValue(undefined),
};
module.exports = {
  __esModule: true,
  default: notifee,
  AuthorizationStatus: { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2 },
  EventType: { UNKNOWN: -1, DISMISSED: 0, PRESS: 1, ACTION_PRESS: 2, DELIVERED: 3 },
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  TriggerType: { TIMESTAMP: 0, INTERVAL: 1 },
  AlarmType: { SET: 0, SET_AND_ALLOW_WHILE_IDLE: 1, SET_EXACT: 2, SET_EXACT_AND_ALLOW_WHILE_IDLE: 3, SET_ALARM_CLOCK: 4 },
};
