import { IS_APTOIDE } from './storeConfig';

/**
 * Billing of the store this build is for. react-native-iap is not even loaded in the Aptoide
 * edition: its native side is not in that app.
 */
export const store: typeof import('react-native-iap') = IS_APTOIDE ? require('./aptoideStore') : require('react-native-iap');
