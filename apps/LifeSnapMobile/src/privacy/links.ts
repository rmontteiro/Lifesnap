import { Linking } from 'react-native';
import { lang } from '../i18n';

/** Public pages in /site, published with Firebase Hosting (docs/deploy-functions.md). */
export const PRIVACY_POLICY_URL = `https://lifesnap-12902.web.app/${lang === 'pt' ? '' : `${lang}/`}privacidade`;
export const PLAY_SUBSCRIPTIONS_URL = 'https://play.google.com/store/account/subscriptions?package=lifesnap.apt';

export const openPrivacyPolicy = () => {
  Linking.openURL(PRIVACY_POLICY_URL).catch(() => undefined);
};
export const openPlaySubscriptions = () => {
  Linking.openURL(PLAY_SUBSCRIPTIONS_URL).catch(() => undefined);
};
