import { Alert } from 'react-native';
import { useNavigation, usePreventRemove } from '@react-navigation/native';

/** While `active`, leaving the screen (arrow, back button or gesture) asks before throwing the form away. */
export function DiscardGuard({ active, editing }: { active: boolean; editing?: boolean }) {
  const navigation = useNavigation();
  usePreventRemove(active, ({ data }) => {
    Alert.alert(
      editing ? 'Descartar as alterações?' : 'Sair sem salvar?',
      editing ? 'O registro continua como estava antes.' : 'O que você preencheu será perdido.',
      [
        { text: 'Continuar aqui', style: 'cancel' },
        { text: editing ? 'Descartar' : 'Sair sem salvar', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
      ],
    );
  });
  return null;
}
