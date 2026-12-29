import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { signInAnonymously } from 'firebase/auth';
import { getFirebaseAuth, usingEmulators } from '../firebase';
import { syncFamily } from '../family/familySync';
import { colors } from '../ui/theme';
import { markWelcomed } from '../welcome';
import { openPrivacyPolicy } from '../privacy/links';
import { GoogleSignInError, signInWithGoogle } from '../auth/googleAccount';
import { t } from '../i18n';

/** The Google account, for who wants to subscribe, share with the family or back up. */
export default function SignInScreen({ navigation }: any) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  /** Back to what asked for the account; from the first opening, into the app. */
  const done = async () => {
    await markWelcomed();
    syncFamily().catch(() => undefined);
    const routes = navigation.getState().routes;
    if (routes[routes.length - 2]?.name === 'Welcome') navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
    else navigation.goBack();
  };

  const onGoogle = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await signInWithGoogle(getFirebaseAuth());
      await done();
    } catch (e: any) {
      if (!(e instanceof GoogleSignInError && e.reason === 'cancelled')) {
        setMessage(e instanceof GoogleSignInError ? e.message : t('Não foi possível entrar com o Google. Tente novamente.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const onEmulator = async () => {
    setBusy(true);
    try {
      await signInAnonymously(getFirebaseAuth());
      await done();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.body}>
        <Text style={styles.title}>{t('Entrar no LifeSnap')}</Text>
        <Text style={styles.text}>
          {t('Com a conta Google você assina um plano, divide a agenda com a família e guarda uma cópia dos registros no seu Google Drive. Os registros que já estão no celular continuam aqui.')}
        </Text>
        <Pressable
          style={[styles.button, busy && styles.disabled]}
          onPress={onGoogle}
          disabled={busy}
          accessibilityRole="button"
        >
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonText}>{t('Entrar com o Google')}</Text>}
        </Pressable>
        {message ? <Text style={styles.error}>{message}</Text> : null}
        <Text style={styles.small}>
          {t('Seus documentos ficam no seu celular. Só o pedido de análise da IA passa pelo nosso servidor.')}
        </Text>
        <Pressable onPress={openPrivacyPolicy} accessibilityRole="link">
          <Text style={styles.link}>{t('Política de privacidade')}</Text>
        </Pressable>
        {usingEmulators() ? (
          <Pressable onPress={onEmulator} disabled={busy} accessibilityRole="button">
            <Text style={styles.link}>{t('Entrar sem conta (só no emulador)')}</Text>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800' },
  text: { color: colors.textSoft, fontSize: 15, lineHeight: 22, marginTop: 16 },
  button: { backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 24 },
  disabled: { opacity: 0.6 },
  buttonText: { color: colors.onPrimary, fontWeight: '700', fontSize: 16 },
  error: { color: colors.dangerText, marginTop: 12 },
  small: { color: colors.textMuted, fontSize: 12, marginTop: 24 },
  link: { color: colors.link, marginTop: 16 },
});
