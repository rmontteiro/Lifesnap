import { DeviceEventEmitter, NativeModules } from 'react-native';
import type { Purchase } from 'react-native-iap';
import { APTOIDE_PUBLIC_KEY } from './storeConfig';

/**
 * Billing of the Aptoide edition, with the same functions the screen uses from react-native-iap.
 * Everything there is a one-time product, and the server consumes each purchase.
 */
const native = () => {
  const module = NativeModules.LifeSnapAptoideBilling;
  if (!module) throw new Error('no store');
  return module;
};
const USER_CANCELLED = 1;
interface PurchaseEvent { code: number; message?: string; purchases: Purchase[] }

export const ErrorCode = { UserCancelled: 'user-cancelled' };

/** Native errors carry Aptoide's number as text ("1" = the person closed the payment). */
const readable = (error: any) =>
  Object.assign(new Error(error?.message), { code: String(error?.code) === String(USER_CANCELLED) ? ErrorCode.UserCancelled : error?.code });

export async function initConnection(): Promise<boolean> {
  if (!APTOIDE_PUBLIC_KEY) throw new Error('no store');
  return native().connect(APTOIDE_PUBLIC_KEY);
}
/** The native client is one for the whole app and closes with it. */
export const endConnection = async () => true;

export async function fetchProducts({ skus, type }: { skus: string[]; type: string }): Promise<any[]> {
  if (type === 'subs') return [];
  const found: { id: string; title: string; displayPrice: string }[] = await native().getProducts(skus);
  return found.map(product => ({ ...product, type: 'in-app', platform: 'android' }));
}

export async function requestPurchase({ request }: { request: { google?: { skus: string[] } | null } }): Promise<void> {
  try {
    await native().buy(request.google?.skus[0]);
  } catch (error) {
    throw readable(error);
  }
}

export const getAvailablePurchases = (): Promise<Purchase[]> => native().getPurchases();
export const finishTransaction = async () => undefined;

const onEvent = (handle: (event: PurchaseEvent) => void) => DeviceEventEmitter.addListener('LifeSnapAptoidePurchase', handle);

export const purchaseUpdatedListener = (listener: (purchase: Purchase) => void) =>
  onEvent(event => { if (event.code === 0) event.purchases.forEach(listener); });

export const purchaseErrorListener = (listener: (error: { code?: string; message?: string }) => void) =>
  onEvent(event => { if (event.code !== 0) listener(readable(event)); });
