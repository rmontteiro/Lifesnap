import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { signInAnonymously } from 'firebase/auth';
import { getFirebaseAuth, usingEmulators } from '../firebase';
import { openPrivacyPolicy } from '../privacy/links';
import { GoogleSignInError, signInWithGoogle } from '../auth/googleAccount';

export default function SignInScreen() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const onGoogle = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await signInWithGoogle(getFirebaseAuth());
    } catch (e: any) {
      if (!(e instanceof GoogleSignInError && e.reason === 'cancelled')) {
        setMessage(e instanceof GoogleSignInError ? e.message : 'Não foi possível entrar com o Google. Tente novamente.');
      }
    } finally {
      setBusy(false);
    }
  };

  const onEmulator = async () => {
    setBusy(true);
    try {
      await signInAnonymously(getFirebaseAuth());
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.body}>
        <Text style={styles.title}>LifeSnap</Text>
        <Text style={styles.motto}>A IA sugere, a pessoa decide.</Text>
        <Text style={styles.text}>
          Entre com sua conta Google para guardar sua assinatura, sua família e o backup dos seus registros no
          seu Google Drive.
        </Text>
        <Pressable
          style={[styles.button, busy && styles.disabled]}
          onPress={onGoogle}
          disabled={busy}
          accessibilityRole="button"
        >
          {busy ? <ActivityIndicator color="#0f1220" /> : <Text style={styles.buttonText}>Entrar com o Google</Text>}
        </Pressable>
        {message ? <Text style={styles.error}>{message}</Text> : null}
        <Text style={styles.small}>
          Seus documentos ficam no seu celular. Só o pedido de análise da IA passa pelo nosso servidor.
        </Text>
        <Pressable onPress={openPrivacyPolicy} accessibilityRole="link">
          <Text style={styles.link}>Política de privacidade</Text>
        </Pressable>
        {usingEmulators() ? (
          <Pressable onPress={onEmulator} disabled={busy} accessibilityRole="button">
            <Text style={styles.link}>Entrar sem conta (só no emulador)</Text>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0f1220' },
  body: { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  title: { color: '#fff', fontSize: 34, fontWeight: '800' },
  motto: { color: '#9aa0b4', fontSize: 15, marginTop: 4 },
  text: { color: '#d6d9e6', fontSize: 15, lineHeight: 22, marginTop: 28 },
  button: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 24,
  },
  disabled: { opacity: 0.6 },
  buttonText: { color: '#0f1220', fontWeight: '700', fontSize: 16 },
  error: { color: '#ff8a8a', marginTop: 12 },
  small: { color: '#9aa0b4', fontSize: 12, marginTop: 24 },
  link: { color: '#8f9bff', marginTop: 16 },
});
