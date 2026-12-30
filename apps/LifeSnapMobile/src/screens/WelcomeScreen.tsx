import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CaptureError } from '../capture/recordPayload';
import { takePhoto } from '../capture/nativeCapture';
import { openPrivacyPolicy } from '../privacy/links';
import { markWelcomed } from '../welcome';
import { categoryColor, colors } from '../ui/theme';
import { RecordCard } from '../ui/RecordCard';
import { whenLabel } from '../ui/DateRow';
import { formatAmount } from '../agenda/agendaLogic';
import { t } from '../i18n';

/** First opening: go straight to photographing a paper, with no account. */
export default function WelcomeScreen({ navigation }: any) {
  const [busy, setBusy] = useState(false);

  const enter = async () => {
    await markWelcomed();
    navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
  };

  const openExample = () => navigation.navigate('Example');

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
        <View style={styles.brandRow}>
          <Image source={require('../../assets/icon/play-store-512.png')} style={styles.logo} />
          <Text style={styles.brand}>LifeSnap</Text>
        </View>
        <Text style={styles.title}>{t('Fotografe o bilhete. A data já entra na agenda.')}</Text>
        <Text style={styles.text}>{t('Conta, receita, recado da escola. Teste agora com um papel que está por perto.')}</Text>
        <View style={styles.sample} accessible accessibilityLabel={t('Exemplo de papel lido')}>
          <View style={styles.paperBack}>
            <View style={styles.paper}>
              <Text style={styles.paperTitle}>{t('Colégio Aurora')}</Text>
              <Text style={styles.paperText}>{t('Reunião de pais: 27/01, às 19h')}</Text>
              <Text style={styles.paperText}>{t('Taxa de material: R$ 180,00, vence em 05/02')}</Text>
            </View>
          </View>
          <View style={styles.sampleRows}>
            <RecordCard flat category="school" tint={categoryColor('school')} title={t('Reunião de pais')} sub={whenLabel('2027-01-27', '19:00')} onPress={openExample} />
            <RecordCard flat category="bill" tint={categoryColor('bill')} title={t('Taxa de material')} sub={whenLabel('2027-02-05')} amount={formatAmount(18000, 'BRL')} onPress={openExample} />
          </View>
        </View>
        <Pressable style={styles.primary} onPress={photograph} disabled={busy} accessibilityRole="button">
          {busy ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <>
              <Image source={{ uri: 'ic_ls_camera' }} style={styles.cameraIcon} />
              <Text style={styles.primaryText}>{t('Fotografar um papel')}</Text>
            </>
          )}
        </Pressable>
        <Pressable style={styles.link} onPress={openExample} accessibilityRole="button">
          <Text style={styles.linkText}>{t('Ver com um exemplo')}</Text>
        </Pressable>
        <Text style={[styles.small, styles.center]}>{t('Sem cadastro para testar. 5 leituras da IA por mês são grátis.')}</Text>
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
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 40, height: 40, borderRadius: 10 },
  brand: { color: colors.text, fontWeight: '700', fontSize: 17 },
  title: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: '700', marginTop: 20 },
  text: { color: colors.textMuted, fontSize: 16, lineHeight: 23, marginTop: 10 },
  sample: { marginTop: 20, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  paperBack: { backgroundColor: '#8B6F52', paddingHorizontal: 22, paddingTop: 14 },
  paper: { backgroundColor: '#FDFCF7', padding: 14, gap: 6 },
  paperTitle: { color: '#1C6DB0', fontWeight: '700', fontSize: 15 },
  paperText: { color: '#14172B', fontSize: 12 },
  sampleRows: { paddingHorizontal: 12 },
  primary: { flexDirection: 'row', gap: 10, backgroundColor: colors.primary, borderRadius: 12, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  cameraIcon: { width: 22, height: 22, tintColor: colors.onPrimary },
  primaryText: { color: colors.onPrimary, fontWeight: '700', fontSize: 17 },
  center: { textAlign: 'center' },
  small: { color: colors.textMuted, fontSize: 13, marginTop: 14, textAlign: 'center' },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: colors.link, fontWeight: '700' },
});
