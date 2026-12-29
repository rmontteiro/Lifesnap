import { Alert } from 'react-native';
import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { t } from '../i18n';

/** While `active`, leaving the screen (arrow, back button or gesture) asks before throwing the form away. */
export function DiscardGuard({ active, editing }: { active: boolean; editing?: boolean }) {
  const navigation = useNavigation();
  usePreventRemove(active, ({ data }) => {
    Alert.alert(
      editing ? t('Descartar as alterações?') : t('Sair sem salvar?'),
      editing ? t('O registro continua como estava antes.') : t('O que você preencheu será perdido.'),
      [
        { text: t('Continuar aqui'), style: 'cancel' },
        { text: editing ? t('Descartar') : t('Sair sem salvar'), style: 'destructive', onPress: () => navigation.dispatch(data.action) },
      ],
    );
  });
  return null;
}
