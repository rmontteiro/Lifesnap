/** Fixed when the app is built (babel.config.js puts the values in the code). */
declare const process: { env: Record<string, string | undefined> };

export const IS_APTOIDE = process.env.LIFESNAP_STORE === 'aptoide';
/** The app's public key, from Aptoide Connect. */
export const APTOIDE_PUBLIC_KEY = process.env.APTOIDE_PUBLIC_KEY;
