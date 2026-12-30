import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getFirebaseAuth } from '../firebase';
import { currentUid } from '../auth/session';
import { getAiConsent, withdrawAiConsent } from '../privacy/consent';
import { deleteAccount } from '../privacy/deleteAccount';
import { openPlaySubscriptions, openPrivacyPolicy } from '../privacy/links';
import { setUsageConsent, usageConsent } from '../usage/usage';
import { colors } from '../ui/theme';
import { IS_APTOIDE } from '../billing/storeConfig';
import { t, dateLocale } from '../i18n';

/** Privacy policy, AI consent and account deletion. */
export default function PrivacyScreen() {
  const insets = useSafeAreaInsets();
  const uid = currentUid();
  /** Before the first reading with the AI, and after signing out, there is nothing on the server. */
  const hasAccount = !!getFirebaseAuth().currentUser;
  const [consentDate, setConsentDate] = useState<Date | null>(null);
  const [eraseRecords, setEraseRecords] = useState(false);
  const [busy, setBusy] = useState(false);

  const [helps, setHelps] = useState(false);
  useEffect(() => {
    usageConsent().then((c) => setHelps(!!c));
  }, []);
  const onHelp = (on: boolean) => {
    setHelps(on);
    setUsageConsent(on).catch(() => {
      setHelps(!on);
      Alert.alert(t('Não foi possível alterar'), t('Verifique a internet e tente novamente.'));
    });
  };

  const load = useCallback(async () => {
    const consent = await getAiConsent(uid);
    setConsentDate(consent ? new Date(consent.givenAt) : null);
  }, [uid]);

  useEffect(() => {
    load();
  }, [load]);

  const onWithdraw = async () => {
    await withdrawAiConsent(uid);
    load();
  };

  const runDelete = async () => {
    setBusy(true);
    try {
      // Signing out at the end brings the app back to the sign-in screen.
      await deleteAccount(uid, { eraseRecords });
    } catch {
      setBusy(false);
      Alert.alert(t('Não foi possível excluir a conta'), t('Verifique a internet e tente novamente.'));
    }
  };

  const onDelete = () =>
    Alert.alert(
      t('Excluir a conta?'),
      t('Sua conta, o saldo de análises e o histórico de uso serão apagados e não podem ser recuperados.{0}', eraseRecords ? t(' Os registros deste celular também serão apagados.') : t(' Os registros deste celular serão mantidos.')),
      [
        { text: t('Cancelar'), style: 'cancel' },
        { text: t('Excluir conta'), style: 'destructive', onPress: runDelete },
      ],
    );

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 40 + insets.bottom }}>
      <Pressable style={styles.card} onPress={openPrivacyPolicy} accessibilityRole="link">
        <Text style={styles.title}>{t('Política de privacidade')}</Text>
        <Text style={styles.text}>{t('Quais dados o LifeSnap usa e para quê')}</Text>
      </Pressable>

      <Text style={styles.section}>{t('Leitura por IA')}</Text>
      <View style={styles.card}>
        <Text style={styles.text}>
          {consentDate
            ? t('Você autorizou o envio de registros para a IA em {0}.', consentDate.toLocaleDateString(dateLocale()))
            : t('Você ainda não autorizou o envio de registros para a IA. O app pergunta antes de enviar.')}
        </Text>
        {consentDate ? (
          <Pressable onPress={onWithdraw} accessibilityRole="button" testID="withdraw">
            <Text style={styles.link}>{t('Retirar autorização')}</Text>
          </Pressable>
        ) : null}
      </View>

      <Text style={styles.section}>{t('Ajudar a melhorar')}</Text>
      <View style={[styles.card, styles.switchRow]}>
        <Text style={[styles.text, { flex: 1 }]}>
          {t('Enviar os dias em que você usou, leu, salvou ou convidou. Nunca o conteúdo dos registros. Ao desligar, apagamos o que foi enviado.')}
        </Text>
        <Switch value={helps} onValueChange={onHelp} accessibilityLabel={t('Ajudar a melhorar o LifeSnap')} />
      </View>

      {hasAccount ? (
        <>
          <Text style={styles.section}>{t('Excluir conta')}</Text>
          <View style={styles.card}>
            <Text style={styles.text}>
              {t('Apaga do servidor sua conta, os dados da assinatura, o saldo de análises, o histórico de uso e o que você compartilhou com a família. Se você é responsável por uma família, ela é encerrada para todos. As cópias no seu Google Drive continuam lá até você apagá-las.')}
            </Text>
            {Platform.OS === 'android' && !IS_APTOIDE ? (
              <>
                <Text style={[styles.text, styles.gap]}>{t('Excluir a conta não cancela a assinatura. Cancele antes no Google Play.')}</Text>
                <Pressable onPress={openPlaySubscriptions} accessibilityRole="link">
                  <Text style={styles.link}>{t('Abrir assinaturas do Google Play')}</Text>
                </Pressable>
              </>
            ) : null}
            <View style={styles.switchRow}>
              <Text style={[styles.text, { flex: 1 }]}>{t('Apagar também os registros deste celular')}</Text>
              <Switch
                value={eraseRecords}
                onValueChange={setEraseRecords}
                disabled={busy}
                accessibilityLabel={t('Apagar também os registros deste celular')}
              />
            </View>
            <Pressable
              style={[styles.danger, busy && { opacity: 0.6 }]}
              onPress={onDelete}
              disabled={busy}
              accessibilityRole="button"
              testID="delete-account"
            >
              {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.dangerText}>{t('Excluir minha conta')}</Text>}
            </Pressable>
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  section: { color: colors.textSoft, fontWeight: '700', marginTop: 24, marginBottom: 8 },
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: 14 },
  title: { color: colors.text, fontWeight: '700', fontSize: 16, marginBottom: 2 },
  text: { color: colors.textSoft, fontSize: 14, lineHeight: 20 },
  gap: { marginTop: 10 },
  link: { color: colors.link, fontWeight: '600', paddingVertical: 10 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 8 },
  danger: { backgroundColor: colors.danger, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  dangerText: { color: '#ffffff', fontWeight: '700', fontSize: 16 },
});
