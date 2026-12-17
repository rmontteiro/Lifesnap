const path = require('path');

module.exports = {
  preset: '@react-native/jest-preset',
  moduleNameMapper: {
    '^@lifesnap/shared$': path.resolve(__dirname, '../../shared/dist/index.js'),
    // CameraRoll was removed from the react-native core package; mock it.
    '^react-native-iap$': path.resolve(__dirname, '__mocks__/react-native-iap.js'),
    '^react-native/Libraries/CameraRoll/CameraRoll$': path.resolve(__dirname, '__mocks__/cameraRoll.js'),
  },
};
