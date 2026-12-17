import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ErrorCode,
  endConnection,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Purchase,
} from 'react-native-iap';
import { api, type SubscriptionStatus } from '../api';
import { SUBSCRIPTION_SKUS, pickPlan, purchasesToVerify, subscriptionRequest, type PlanOption } from '../billing/playBilling';

/**
 * Subscription through Google Play Billing. The phone buys with Play and sends the purchase
 * token to the server (verifyPlaySubscription), which checks it with Google and grants access
 * to the AI. The phone never decides on its own that the user is subscribed.
 */
export default function SubscriptionScreen({ navigation }: any) {
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [plan, setPlan] = useState<PlanOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [storeReady, setStoreReady] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [code, setCode] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await api.getSubscriptionStatus());
    } catch (e: any) {
      Alert.alert('Não foi possível consultar a assinatura', e?.message ?? 'Tente novamente.');
    }
  }, []);

  /** Sends each purchase to the server, then finishes it with Play once the server accepted it. */
  const verifyPurchases = useCallback(async (purchases: Purchase[]): Promise<boolean> => {
    let anyActive = false;
    for (const purchase of purchasesToVerify(purchases)) {
      const result = await api.verifyPlaySubscription(purchase.purchaseToken as string);
      if (result.active) {
        anyActive = true;
        await finishTransaction({ purchase, isConsumable: false });
      }
    }
    return anyActive;
  }, []);

  useEffect(() => {
    let mounted = true;
    const updated = purchaseUpdatedListener(async purchase => {
      try {
        if (await verifyPurchases([purchase])) {
          await loadStatus();
          Alert.alert('Assinatura ativa', 'Obrigado! A leitura inteligente já está liberada.');
        }
      } catch (e: any) {
        Alert.alert('Não foi possível confirmar a compra', e?.message ?? 'Toque em "Restaurar compras" para tentar de novo.');
      } finally {
        if (mounted) setBusy(false);
      }
    });
    const failed = purchaseErrorListener(error => {
      if (mounted) setBusy(false);
      if (error.code !== ErrorCode.UserCancelled) Alert.alert('Compra não concluída', error.message ?? 'Tente novamente.');
    });
    (async () => {
      try {
        await initConnection();
        const products = await fetchProducts({ skus: SUBSCRIPTION_SKUS, type: 'subs' });
        if (!mounted) return;
        setPlan(pickPlan((products ?? [])[0] as any));
        setStoreReady(true);
      } catch {
        // Play Store unavailable (emulator without Play, sideloaded build): status still loads.
      }
      await loadStatus();
      if (mounted) setLoading(false);
    })();
    return () => {
      mounted = false;
      updated.remove();
      failed.remove();
      endConnection();
    };
  }, [loadStatus, verifyPurchases]);

  const onSubscribe = useCallback(async () => {
    if (!plan) {
      Alert.alert('Assinatura indisponível', 'Não encontramos o plano na Google Play. Verifique sua conexão e tente de novo.');
      return;
    }
    setBusy(true);
    try {
      await requestPurchase(subscriptionRequest(plan));
      // The result arrives in purchaseUpdatedListener / purchaseErrorListener.
    } catch (e: any) {
      setBusy(false);
      if (e?.code !== ErrorCode.UserCancelled) Alert.alert('Compra não concluída', e?.message ?? 'Tente novamente.');
    }
  }, [plan]);

  const onRestore = useCallback(async () => {
    setBusy(true);
    try {
      const restored = await verifyPurchases(await getAvailablePurchases());
      await loadStatus();
      Alert.alert(restored ? 'Assinatura restaurada' : 'Nenhuma assinatura encontrada',
        restored ? 'Sua assinatura foi reconhecida neste aparelho.' : 'Esta conta Google não tem uma assinatura ativa do LifeSnap.');
    } catch (e: any) {
      Alert.alert('Não foi possível restaurar', e?.message ?? 'Tente novamente.');
    } finally {
      setBusy(false);
    }
  }, [verifyPurchases, loadStatus]);

  /** Access code for Google Play reviewers. Only the server knows the valid code. */
  const onRedeemCode = useCallback(async () => {
    if (!code.trim()) return;
    setBusy(true);
    try {
      await api.redeemReviewerAccess(code.trim());
      setCode('');
      setShowCode(false);
      await loadStatus();
      Alert.alert('Código aceito', 'A leitura inteligente foi liberada nesta conta.');
    } catch (e: any) {
      const tooMany = e?.code === 'functions/resource-exhausted' || e?.code === 'resource-exhausted';
      Alert.alert('Código não aceito', tooMany ? 'Muitas tentativas. Tente novamente amanhã.' : 'Confira o código e tente de novo.');
    } finally {
      setBusy(false);
    }
  }, [code, loadStatus]);

  const expiry = status?.expiryTimeMillis ? new Date(status.expiryTimeMillis).toLocaleDateString('pt-BR') : null;
  const active = !!status?.active;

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
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{active ? 'Assinatura ativa ✓' : 'Sem assinatura ativa'}</Text>
              {expiry ? <Text style={styles.cardMeta}>{active ? 'Renova ou vence em' : 'Venceu em'} {expiry}</Text> : null}
              {!active && plan ? <Text style={styles.cardMeta}>{plan.title} · {plan.displayPrice}</Text> : null}
            </View>
            {active ? (
              <Pressable accessibilityRole="button" style={styles.button} onPress={() => navigation?.goBack?.()}>
                <Text style={styles.buttonText}>Voltar</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || !storeReady }}
                disabled={busy || !storeReady}
                style={[styles.button, (busy || !storeReady) && styles.disabled]}
                onPress={onSubscribe}
              >
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Assinar pela Google Play</Text>}
              </Pressable>
            )}
            {!storeReady && !active ? (
              <Text style={styles.cardMeta}>A Google Play não está disponível neste aparelho.</Text>
            ) : null}
            <Pressable accessibilityRole="button" disabled={busy || !storeReady} style={styles.secondary} onPress={onRestore}>
              <Text style={styles.secondaryText}>Restaurar compras</Text>
            </Pressable>
            {!active ? (
              showCode ? (
                <View style={styles.codeBox}>
                  <TextInput
                    accessibilityLabel="Código de acesso"
                    placeholder="Código de acesso"
                    placeholderTextColor="#7d86b3"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    value={code}
                    onChangeText={setCode}
                    style={styles.input}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Ativar código"
                    disabled={busy || !code.trim()}
                    style={[styles.secondary, (busy || !code.trim()) && styles.disabled]}
                    onPress={onRedeemCode}
                  >
                    <Text style={styles.secondaryText}>Ativar código</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable accessibilityRole="link" onPress={() => setShowCode(true)} style={styles.link}>
                  <Text style={styles.linkText}>Tenho um código de acesso</Text>
                </Pressable>
              )
            ) : null}
            <Text style={styles.fine}>
              A assinatura renova automaticamente pela Google Play. Cancele quando quiser em Play Store › Pagamentos e assinaturas.
            </Text>
          </>
        )}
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
  disabled: { opacity: 0.5 },
  codeBox: { marginTop: 12 },
  input: { borderColor: '#2d355c', borderWidth: 1, borderRadius: 12, minHeight: 48, color: '#fff', paddingHorizontal: 12, fontSize: 16, marginBottom: 12 },
  link: { minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  linkText: { color: '#aab1d6', fontSize: 15, textDecorationLine: 'underline' },
  fine: { color: '#7d86b3', fontSize: 13, lineHeight: 18, marginTop: 16 },
});
