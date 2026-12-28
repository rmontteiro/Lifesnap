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
import {
  CREDIT_SKUS,
  PLAN_INFO,
  PLAN_NAMES,
  SKUS_FOR_SALE,
  creditPacks,
  creditRequest,
  isCreditPurchase,
  pickPlan,
  purchasesToVerify,
  subscriptionRequest,
  type CreditPackOption,
  type PlanOption,
} from '../billing/playBilling';
import { colors } from '../ui/theme';

/**
 * Subscription through Google Play Billing. The phone buys with Play and sends the purchase
 * token to the server (verifyPlaySubscription), which checks it with Google and grants access
 * to the AI. The phone never decides on its own that the user is subscribed.
 */
export default function SubscriptionScreen({ navigation }: any) {
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [packs, setPacks] = useState<CreditPackOption[]>([]);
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

  /**
   * Sends each purchase to the server, then finishes it with Play once the server accepted it.
   * Plans are finished as subscriptions; pay-as-you-go packs are consumed so they can be bought again.
   */
  const verifyPurchases = useCallback(async (purchases: Purchase[]): Promise<boolean> => {
    let anyAccepted = false;
    for (const purchase of purchasesToVerify(purchases)) {
      const token = purchase.purchaseToken as string;
      if (isCreditPurchase(purchase)) {
        await api.verifyPlayCredits(purchase.productId, token);
        anyAccepted = true;
        await finishTransaction({ purchase, isConsumable: true });
        continue;
      }
      const result = await api.verifyPlaySubscription(token);
      if (result.active) {
        anyAccepted = true;
        await finishTransaction({ purchase, isConsumable: false });
      }
    }
    return anyAccepted;
  }, []);

  useEffect(() => {
    let mounted = true;
    const updated = purchaseUpdatedListener(async purchase => {
      try {
        if (await verifyPurchases([purchase])) {
          await loadStatus();
          Alert.alert(isCreditPurchase(purchase) ? 'Análises adicionadas' : 'Plano ativo',
            'Obrigado! A leitura inteligente já está liberada.');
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
        const subs = await fetchProducts({ skus: SKUS_FOR_SALE, type: 'subs' });
        const oneTime = await fetchProducts({ skus: CREDIT_SKUS, type: 'in-app' }).catch(() => []);
        if (!mounted) return;
        const found = ((subs ?? []) as any[]).map(p => pickPlan(p)).filter((p): p is PlanOption => !!p);
        setPlans(SKUS_FOR_SALE.map(sku => found.find(p => p.sku === sku)).filter((p): p is PlanOption => !!p));
        setPacks(creditPacks(oneTime as any));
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

  const buy = useCallback(async (request: Parameters<typeof requestPurchase>[0]) => {
    setBusy(true);
    try {
      await requestPurchase(request);
      // The result arrives in purchaseUpdatedListener / purchaseErrorListener.
    } catch (e: any) {
      setBusy(false);
      if (e?.code !== ErrorCode.UserCancelled) Alert.alert('Compra não concluída', e?.message ?? 'Tente novamente.');
    }
  }, []);
  const onSubscribe = useCallback((plan: PlanOption) => buy(subscriptionRequest(plan)), [buy]);
  const onBuyCredits = useCallback((pack: CreditPackOption) => buy(creditRequest(pack.sku)), [buy]);

  const onRestore = useCallback(async () => {
    setBusy(true);
    try {
      const restored = await verifyPurchases(await getAvailablePurchases());
      await loadStatus();
      Alert.alert(restored ? 'Compras restauradas' : 'Nenhuma compra encontrada',
        restored ? 'Seu plano foi reconhecido neste aparelho.' : 'Esta conta Google não tem um plano ativo do LifeSnap.');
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
  const planName = status?.plan ? PLAN_NAMES[status.plan] ?? status.plan : null;
  const quota = status?.monthlyQuota ?? 0;
  const left = Math.max(0, quota - (status?.usedThisMonth ?? 0));
  const credits = status?.credits ?? 0;
  const canBuy = !busy && storeReady;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={styles.h1}>Planos LifeSnap</Text>
        <Text style={styles.note}>
          A leitura inteligente de fotos, áudios, documentos e textos é feita pela IA no servidor.
          Seus registros continuam guardados no seu celular.
        </Text>
        {loading ? (
          <ActivityIndicator color="#5261f5" style={{ marginTop: 24 }} />
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{active && planName ? `Plano ${planName} ✓` : 'Sem plano ativo'}</Text>
              {active && quota > 0 ? (
                <Text style={styles.cardMeta} accessibilityLabel="Análises restantes">
                  {left} de {quota} análises restantes este mês
                </Text>
              ) : null}
              {credits > 0 ? <Text style={styles.cardMeta}>{credits} análise(s) avulsa(s) disponível(is)</Text> : null}
              {expiry ? <Text style={styles.cardMeta}>{active ? 'Renova ou vence em' : 'Venceu em'} {expiry}</Text> : null}
            </View>

            {!active ? (
              <>
                <Text style={styles.section}>Escolha um plano</Text>
                <Text style={styles.sectionNote}>
                  Agenda, lembretes e registros à mão são grátis. O que muda entre os planos é quantas leituras a IA faz por mês.
                </Text>
                {plans.map(plan => (
                  <Pressable
                    key={plan.sku}
                    accessibilityRole="button"
                    accessibilityLabel={`Assinar ${PLAN_INFO[plan.sku]?.name ?? plan.title}`}
                    accessibilityState={{ disabled: !canBuy }}
                    disabled={!canBuy}
                    style={[styles.planCard, !canBuy && styles.disabled]}
                    onPress={() => onSubscribe(plan)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{PLAN_INFO[plan.sku]?.name ?? plan.title}</Text>
                      <Text style={styles.cardMeta}>{PLAN_INFO[plan.sku]?.monthly}</Text>
                      {plan.trialDays ? (
                        <Text style={styles.trial}>{plan.trialDays === 1 ? 'Primeiro dia grátis' : `Primeiros ${plan.trialDays} dias grátis`}</Text>
                      ) : null}
                    </View>
                    <View style={styles.priceBox}>
                      <Text style={styles.price}>{plan.displayPrice}</Text>
                      {plan.period ? <Text style={styles.period}>{plan.period}</Text> : null}
                    </View>
                  </Pressable>
                ))}
                {storeReady && plans.length === 0 ? (
                  <Text style={styles.cardMeta}>Os planos ainda não estão à venda na Google Play. Se você tem um código de acesso, digite abaixo.</Text>
                ) : null}
              </>
            ) : (
              <Pressable accessibilityRole="button" style={styles.button} onPress={() => navigation?.goBack?.()}>
                <Text style={styles.buttonText}>Voltar</Text>
              </Pressable>
            )}

            {packs.length > 0 ? (
              <>
                <Text style={styles.section}>Análises avulsas</Text>
                <View style={styles.packRow}>
                  {packs.map(pack => (
                    <Pressable
                      key={pack.sku}
                      accessibilityRole="button"
                      accessibilityLabel={`Comprar ${pack.credits} análise(s)`}
                      disabled={!canBuy}
                      style={[styles.pack, !canBuy && styles.disabled]}
                      onPress={() => onBuyCredits(pack)}
                    >
                      <Text style={styles.cardTitle}>{pack.credits === 1 ? '1 análise' : `${pack.credits} análises`}</Text>
                      <Text style={styles.price}>{pack.displayPrice}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}

            {busy ? <ActivityIndicator color="#5261f5" style={{ marginVertical: 12 }} /> : null}
            {!storeReady ? <Text style={styles.cardMeta}>A Google Play não está disponível neste aparelho.</Text> : null}
            <Pressable accessibilityRole="button" disabled={!canBuy} style={[styles.secondary, { marginTop: 16 }]} onPress={onRestore}>
              <Text style={styles.secondaryText}>Restaurar compras</Text>
            </Pressable>
            {!active ? (
              showCode || plans.length === 0 ? (
                <View style={styles.codeBox}>
                  <TextInput
                    accessibilityLabel="Código de acesso"
                    placeholder="Código de acesso"
                    placeholderTextColor={colors.placeholder}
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
              Os planos renovam automaticamente pela Google Play e as análises do mês recomeçam no dia 1º.
              Cancele quando quiser em Play Store › Pagamentos e assinaturas.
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
  button: { backgroundColor: '#5261f5', borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  secondary: { borderColor: '#2d355c', borderWidth: 1, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#fff', fontSize: 16 },
  disabled: { opacity: 0.5 },
  codeBox: { marginTop: 12 },
  input: { borderColor: '#2d355c', borderWidth: 1, borderRadius: 12, minHeight: 48, color: '#fff', paddingHorizontal: 12, fontSize: 16, marginBottom: 12 },
  link: { minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  linkText: { color: '#aab1d6', fontSize: 15, textDecorationLine: 'underline' },
  fine: { color: '#9aa0b4', fontSize: 13, lineHeight: 18, marginTop: 16 },
  section: { color: '#fff', fontSize: 17, fontWeight: '700', marginTop: 8, marginBottom: 8 },
  sectionNote: { color: '#aab1d6', fontSize: 14, lineHeight: 20, marginBottom: 12 },
  trial: { color: '#7fe0a8', fontSize: 14, marginTop: 4 },
  priceBox: { alignItems: 'flex-end', marginLeft: 12 },
  period: { color: '#aab1d6', fontSize: 13, marginTop: 2 },
  planCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#151930', borderColor: '#5261f5', borderWidth: 1,
    borderRadius: 12, padding: 16, marginBottom: 10, minHeight: 64,
  },
  price: { color: '#fff', fontSize: 17, fontWeight: '700' },
  packRow: { flexDirection: 'row', gap: 10 },
  pack: {
    flex: 1, backgroundColor: '#151930', borderColor: '#2d355c', borderWidth: 1, borderRadius: 12, padding: 14,
    minHeight: 64, alignItems: 'center', justifyContent: 'center',
  },
});
