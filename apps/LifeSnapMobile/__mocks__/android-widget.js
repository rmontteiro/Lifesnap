// Minimal stand-in for react-native-android-widget in tests (the real module is native).
const React = require('react');
module.exports = {
  requestWidgetUpdate: jest.fn().mockResolvedValue(undefined),
  registerWidgetTaskHandler: jest.fn(),
  FlexWidget: ({ children }) => React.createElement(React.Fragment, null, children),
  TextWidget: ({ text }) => text,
};
