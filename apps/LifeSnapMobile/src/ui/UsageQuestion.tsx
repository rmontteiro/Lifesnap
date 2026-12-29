import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { setUsageConsent, usageConsent } from '../usage/usage';
import { colors } from './theme';
import { t } from '../i18n';

/** Asked once, after the person has already saved something. */
export function UsageQuestion() {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    let mounted = true;
    usageConsent()
      .then((c) => mounted && setAsk(c === undefined))
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);
  if (!ask) return null;
  const answer = (yes: boolean) => {
    setAsk(false);
    setUsageConsent(yes).catch(() => undefined);
  };
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('Ajudar a melhorar o LifeSnap?')}</Text>
      <Text style={styles.text}>
        {t('Enviamos só os dias em que você usou, leu, salvou ou convidou. Nunca o conteúdo dos seus registros. Dá para mudar em Mais › Privacidade e conta.')}
      </Text>
      <View style={styles.row}>
        <Pressable style={[styles.button, styles.yes]} onPress={() => answer(true)} accessibilityRole="button">
          <Text style={styles.yesText}>{t('Ajudar')}</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={() => answer(false)} accessibilityRole="button">
          <Text style={styles.noText}>{t('Agora não')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginTop: 22 },
  title: { color: colors.text, fontWeight: '700', fontSize: 16 },
  text: { color: colors.textMuted, marginTop: 6, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 8, marginTop: 12 },
  button: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  yes: { backgroundColor: colors.primary, borderColor: colors.primary },
  yesText: { color: colors.onPrimary, fontWeight: '700' },
  noText: { color: colors.text, fontWeight: '700' },
});
