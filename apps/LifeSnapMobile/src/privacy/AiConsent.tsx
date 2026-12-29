import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../ui/theme';
import { openPrivacyPolicy } from './links';
import { t } from '../i18n';

/** Asked before the first record goes to the AI. Leaving the screen is not consent: nothing is sent. */
export function AiConsent(props: { onAgree: () => void; onManual: () => void }) {
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
        <Text style={styles.h1}>{t('Enviar este registro para a IA?')}</Text>
        <Text style={styles.text}>
          {t('Para ler fotos, áudios, arquivos e textos, o LifeSnap envia o conteúdo ao nosso servidor e à IA Gemini, do Google, que sugere título, data e outros campos.')}
        </Text>
        <Text style={styles.text}>
          {t('Nosso servidor não guarda o conteúdo. O Google informa que o mantém por 55 dias, só para detectar uso indevido.')}
        </Text>
        <Text style={styles.text}>
          {t('Para contar as leituras grátis, o servidor também recebe um código embaralhado do seu celular.')}
        </Text>
        <Text style={styles.highlight}>
          {t('O conteúdo pode incluir dados de saúde, como uma receita ou consulta, e dados de crianças ou adolescentes. Ao concordar, você autoriza o envio desses dados e confirma que é responsável pelas crianças e adolescentes citados.')}
        </Text>
        <Text style={styles.text}>
          {t('Sua escolha vale para os próximos registros. Você pode mudar de ideia em Mais › Privacidade e conta.')}
        </Text>
        <Pressable onPress={openPrivacyPolicy} accessibilityRole="link">
          <Text style={styles.link}>{t('Ler a política de privacidade')}</Text>
        </Pressable>
        <Pressable style={styles.primary} onPress={props.onAgree} accessibilityRole="button" testID="consent-agree">
          <Text style={styles.primaryText}>{t('Concordo e quero usar a IA')}</Text>
        </Pressable>
        <Pressable style={styles.secondary} onPress={props.onManual} accessibilityRole="button" testID="consent-manual">
          <Text style={styles.secondaryText}>{t('Não enviar, vou preencher à mão')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  h1: { color: colors.text, fontSize: 24, fontWeight: '800', marginBottom: 12 },
  text: { color: colors.textSoft, fontSize: 15, lineHeight: 22, marginBottom: 12 },
  highlight: {
    color: colors.text, fontSize: 15, lineHeight: 22, marginBottom: 12, padding: 14, borderRadius: 12,
    borderWidth: 1, borderColor: colors.warn, backgroundColor: colors.surface,
  },
  link: { color: colors.link, fontSize: 15, paddingVertical: 8 },
  primary: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  primaryText: { color: colors.onPrimary, fontWeight: '700', fontSize: 16 },
  secondary: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  secondaryText: { color: colors.textSoft, fontWeight: '600', fontSize: 16 },
});
