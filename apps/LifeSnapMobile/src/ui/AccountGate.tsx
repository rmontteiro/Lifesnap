import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { colors } from './theme';
import { t } from '../i18n';

/** Shown in place of what only works with a Google account: subscription, family, Drive. */
export function AccountGate(props: { title: string; text: string; navigation?: any }) {
  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.body}>
      <Text style={styles.h1}>{props.title}</Text>
      <Text style={styles.text}>{props.text}</Text>
      <Pressable style={styles.button} onPress={() => props.navigation?.navigate('SignIn')} accessibilityRole="button">
        <Text style={styles.buttonText}>{t('Entrar com o Google')}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  body: { padding: 24, flexGrow: 1, justifyContent: 'center' },
  h1: { color: colors.text, fontSize: 24, fontWeight: '800' },
  text: { color: colors.textSoft, fontSize: 16, lineHeight: 23, marginTop: 10 },
  button: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  buttonText: { color: colors.onPrimary, fontWeight: '700', fontSize: 16 },
});
