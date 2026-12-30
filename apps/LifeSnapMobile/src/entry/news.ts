import { Platform } from 'react-native';
import { t } from '../i18n';

export interface News {
  icon: string;
  /** Colours of the category the news is closest to. */
  category: string;
  title: string;
  text: string;
}

/**
 * What the screen after an update shows, up to three. Review it for every release
 * (docs/android-release.md); empty, the screen only says that the app was updated.
 */
export const NEWS: News[] = [
  // Receiving from other apps does not exist on the iPhone yet.
  ...(Platform.OS === 'android'
    ? [{ icon: 'ic_ls_share', category: 'other', title: t('Receba direto do WhatsApp'), text: t('Toque em Compartilhar e escolha o LifeSnap') }]
    : []),
  { icon: 'ic_ls_agenda', category: 'school', title: t('Várias datas no mesmo papel'), text: t('Uma foto salva todas de uma vez') },
  { icon: 'ic_ls_copy', category: 'bill', title: t('Código do boleto pronto para copiar'), text: t('Cole no app do banco e pague') },
];
