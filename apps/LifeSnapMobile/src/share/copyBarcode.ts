import { Alert, NativeModules, Platform, ToastAndroid } from 'react-native';
import { barcodeDigits } from '@lifesnap/shared';
import { t } from '../i18n';

export const CHECK_PAYEE = t('Confira o recebedor no banco antes de pagar.');

/** Copies the boleto number and says so. Never throws. */
export async function copyBarcode(code: string): Promise<boolean> {
  try {
    await NativeModules.LifeSnapShare.copy(barcodeDigits(code));
  } catch {
    Alert.alert(t('Não foi possível copiar'), t('Abra o registro e digite o código no app do banco.'));
    return false;
  }
  const done = t('Código copiado. {0}', CHECK_PAYEE);
  if (Platform.OS === 'ios') Alert.alert(done);
  else ToastAndroid?.show?.(done, ToastAndroid.LONG);
  return true;
}
