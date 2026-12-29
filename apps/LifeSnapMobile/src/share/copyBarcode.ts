import { Alert, NativeModules, ToastAndroid } from 'react-native';
import { barcodeDigits } from '@lifesnap/shared';

export const CHECK_PAYEE = 'Confira o recebedor no banco antes de pagar.';

/** Copies the boleto number and says so. Never throws. */
export async function copyBarcode(code: string): Promise<boolean> {
  try {
    await NativeModules.LifeSnapShare.copy(barcodeDigits(code));
  } catch {
    Alert.alert('Não foi possível copiar', 'Abra o registro e digite o código no app do banco.');
    return false;
  }
  ToastAndroid?.show?.(`Código copiado. ${CHECK_PAYEE}`, ToastAndroid.LONG);
  return true;
}
