import { Alert } from 'react-native';
import { forgetFamily } from '../family/familySync';
import { getFirebaseAuth } from '../firebase';
import { t } from '../i18n';
import { signOutGoogle } from './googleAccount';

/** Signing out goes back to the entry screen, which needs the internet to sign in again. */
export function confirmSignOut(): void {
  Alert.alert(t('Sair da conta'), t('Seus registros continuam guardados neste celular. Para usar o app de novo, você precisa entrar com uma conta Google.'), [
    { text: t('Cancelar'), style: 'cancel' },
    { text: t('Sair'), onPress: () => signOutGoogle(getFirebaseAuth()).then(forgetFamily).catch(() => undefined) },
  ]);
}
