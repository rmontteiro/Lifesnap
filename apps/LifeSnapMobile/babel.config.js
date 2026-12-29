module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    [
      'babel-plugin-transform-inline-environment-variables',
      {
        include: [
          'FIREBASE_API_KEY',
          'FIREBASE_AUTH_DOMAIN',
          'FIREBASE_PROJECT_ID',
          'FIREBASE_STORAGE_BUCKET',
          'FIREBASE_MESSAGING_SENDER_ID',
          'FIREBASE_APP_ID',
          'LIFESNAP_USE_EMULATORS',
          'LIFESNAP_EMULATOR_HOST',
          'GOOGLE_WEB_CLIENT_ID',
          'GOOGLE_IOS_CLIENT_ID',
        ],
      },
    ],
  ],
};
