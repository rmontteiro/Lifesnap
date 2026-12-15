const path = require('path');

module.exports = {
  preset: '@react-native/jest-preset',
  moduleNameMapper: {
    '^@lifesnap/shared$': path.resolve(__dirname, '../../shared/dist/index.js'),
  },
};
