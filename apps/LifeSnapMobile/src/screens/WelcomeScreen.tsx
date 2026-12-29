import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CaptureError } from '../capture/recordPayload';
import { takePhoto } from '../capture/nativeCapture';
import { openPrivacyPolicy } from '../privacy/links';
import { markWelcomed } from '../welcome';
import { colors } from '../ui/theme';
import { t } from '../i18n';

/** First opening: go straight to photographing a paper, with no account. */
export default function WelcomeScreen({ navigation }: any) {
  const [busy, setBusy] = useState(false);

  const enter = async () => {
    await markWelcomed();
    navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
  };

  const photograph = async () => {
    setBusy(true);
    try {
      const record = await takePhoto();
      if (!record) return;
      await markWelcomed();
      navigation.reset({ index: 1, routes: [{ name: 'Main' }, { name: 'Review', params: { did: `rec-${Date.now()}`, record } }] });
    } catch (e: any) {
      Alert.alert(t('Não foi possível abrir a câmera'), e instanceof CaptureError ? e.message : e?.message ?? t('Tente novamente.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.brand}>LifeSnap</Text>
        <Text style={styles.title}>{t('Fotografe o bilhete. A data já entra na agenda.')}</Text>
        <Text style={styles.text}>{t('Bilhete da escola, conta ou receita: a IA lê, você confere e o celular avisa na hora certa.')}</Text>
        <Pressable style={styles.primary} onPress={photograph} disabled={busy} accessibilityRole="button">
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.primaryText}>{t('Fotografar um papel')}</Text>}
        </Pressable>
        <Pressable style={styles.secondary} onPress={() => navigation.navigate('Example')} accessibilityRole="button">
          <Text style={styles.secondaryText}>{t('Ver com um exemplo')}</Text>
        </Pressable>
        <Text style={styles.small}>{t('Sem cadastro para testar. 5 leituras da IA por mês são grátis.')}</Text>
        <Pressable style={styles.link} onPress={enter} accessibilityRole="button">
          <Text style={styles.linkText}>{t('Entrar no app sem foto')}</Text>
        </Pressable>
        <Pressable style={styles.link} onPress={() => navigation.navigate('SignIn')} accessibilityRole="button">
          <Text style={styles.linkText}>{t('Já tem conta? Entrar')}</Text>
        </Pressable>
        <Pressable style={styles.link} onPress={openPrivacyPolicy} accessibilityRole="link">
          <Text style={styles.small}>{t('Política de privacidade')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  body: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  brand: { color: colors.link, fontWeight: '700', fontSize: 16 },
  title: { color: colors.text, fontSize: 30, lineHeight: 37, fontWeight: '700', marginTop: 8 },
  text: { color: colors.textSoft, fontSize: 16, lineHeight: 23, marginTop: 12 },
  primary: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 28 },
  primaryText: { color: colors.onPrimary, fontWeight: '700', fontSize: 17 },
  secondary: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 10, backgroundColor: colors.surface },
  secondaryText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  small: { color: colors.textMuted, fontSize: 13, marginTop: 14, textAlign: 'center' },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: colors.link, fontWeight: '700' },
});
