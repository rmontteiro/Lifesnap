import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, type SubscriptionStatus } from '../api';

/**
 * Shows the subscription state that the server holds. The AI only works with an active plan.
 * Buying is done with Google Play Billing; the purchase token is then checked by the server
 * (api.verifyPlaySubscription). The Play purchase button is wired in the next step.
 */
export default function SubscriptionScreen() {
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await api.getSubscriptionStatus());
    } catch (e: any) {
      Alert.alert('Não foi possível consultar a assinatura', e?.message ?? 'Tente novamente.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const expiry = status?.expiryTimeMillis ? new Date(status.expiryTimeMillis).toLocaleDateString('pt-BR') : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={styles.h1}>Assinatura LifeSnap</Text>
        <Text style={styles.note}>
          A leitura inteligente de fotos, áudios, documentos e textos é feita pela IA no servidor e
          exige uma assinatura ativa. Seus registros continuam guardados no seu celular.
        </Text>
        {loading ? (
          <ActivityIndicator color="#5b6cff" style={{ marginTop: 24 }} />
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{status?.active ? 'Assinatura ativa ✓' : 'Sem assinatura ativa'}</Text>
            {expiry ? <Text style={styles.cardMeta}>Válida até {expiry}</Text> : null}
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => Alert.alert('Em breve', 'A compra pela Google Play será liberada na próxima versão.')}
        >
          <Text style={styles.buttonText}>Assinar pela Google Play</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.secondary} onPress={load}>
          <Text style={styles.secondaryText}>Atualizar status</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0f1220' },
  h1: { color: '#fff', fontSize: 24, fontWeight: '700', marginBottom: 8 },
  note: { color: '#aab1d6', fontSize: 15, lineHeight: 22, marginBottom: 16 },
  card: { backgroundColor: '#151930', borderColor: '#2d355c', borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 16 },
  cardTitle: { color: '#fff', fontSize: 17, fontWeight: '600' },
  cardMeta: { color: '#aab1d6', fontSize: 14, marginTop: 4 },
  button: { backgroundColor: '#5b6cff', borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  secondary: { borderColor: '#2d355c', borderWidth: 1, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#fff', fontSize: 16 },
});
