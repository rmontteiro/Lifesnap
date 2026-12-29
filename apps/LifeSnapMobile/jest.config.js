const path = require('path');

// The tests run as an iPhone (React Native's default): Google sign-in needs its client id there.
process.env.GOOGLE_IOS_CLIENT_ID ??= 'test.apps.googleusercontent.com';

module.exports = {
  preset: '@react-native/jest-preset',
  // With an empty cache (CI runs with --ci and no cache), the first test that renders a screen also
  // transforms React Native's lazily required modules, which takes several seconds on a CI runner.
  testTimeout: 30000,
  setupFiles: ['<rootDir>/jest.setup.js'],
  // React Navigation ships as ES modules, so Jest must transform it too.
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation)/)'],
  moduleNameMapper: {
    '^@lifesnap/shared$': path.resolve(__dirname, '../../shared/dist/index.js'),
    // CameraRoll was removed from the react-native core package; mock it.
    '^react-native-image-picker$': path.resolve(__dirname, '__mocks__/lib-image-picker.js'),
    '^@react-native-documents/picker$': path.resolve(__dirname, '__mocks__/lib-documents-picker.js'),
    '^@dr.pogodin/react-native-fs$': path.resolve(__dirname, '__mocks__/lib-fs.js'),
    '^react-native-nitro-sound$': path.resolve(__dirname, '__mocks__/lib-sound.js'),
    '^@react-native-google-signin/google-signin$': path.resolve(__dirname, '__mocks__/lib-google-signin.js'),
    '^react-native-notify-kit$': path.resolve(__dirname, '__mocks__/notify-kit.js'),
    '^react-native-android-widget$': path.resolve(__dirname, '__mocks__/android-widget.js'),
    '^react-native-iap$': path.resolve(__dirname, '__mocks__/react-native-iap.js'),
    '^react-native/Libraries/CameraRoll/CameraRoll$': path.resolve(__dirname, '__mocks__/cameraRoll.js'),
  },
};
