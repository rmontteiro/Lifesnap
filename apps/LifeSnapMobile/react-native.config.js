// The Aptoide edition goes without Google Play Billing: Aptoide refuses an app that carries it.
module.exports =
  process.env.LIFESNAP_STORE === 'aptoide'
    ? { dependencies: { 'react-native-iap': { platforms: { android: null } } } }
    : {};
