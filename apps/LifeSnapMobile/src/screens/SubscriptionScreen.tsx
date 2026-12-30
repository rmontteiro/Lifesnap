import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Purchase, requestPurchase as RequestPurchase } from 'react-native-iap';
import { api, type SubscriptionStatus } from '../api';
import { store } from '../billing/store';
import { IS_APTOIDE } from '../billing/storeConfig';
import {
  CREDIT_SKUS,
  PLAN_INFO,
  PLAN_NAMES,
  PASS_SKUS,
  SKUS_FOR_SALE,
  creditPacks,
  creditRequest,
  isCreditPurchase,
  passPlans,
  pickPlan,
  purchasesToVerify,
  subscriptionRequest,
  type CreditPackOption,
  type PlanOption,
} from '../billing/playBilling';
import { useGoogleAccount } from '../auth/session';
import { AccountGate } from '../ui/AccountGate';
import { colors } from '../ui/theme';
import { t, dateLocale } from '../i18n';

const {
  ErrorCode, endConnection, fetchProducts, finishTransaction, getAvailablePurchases, initConnection, purchaseErrorListener,
  purchaseUpdatedListener, requestPurchase,
} = store;

/**
 * The Aptoide edition (IS_APTOIDE) sells the same plans as 30-day passes, with Aptoide's own billing.
 *
 * Subscription through Google Play Billing. The phone buys with Play and sends the purchase
 * token to the server (verifyPlaySubscription), which checks it with Google and grants access
 * to the AI. The phone never decides on its own that the user is subscribed.
 */
function SubscriptionScreenContent({ navigation }: any) {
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
      Alert.alert(t('Não foi possível consultar a assinatura'), e?.message ?? t('Tente novamente.'));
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
      if (IS_APTOIDE) {
        // The server also consumes the purchase, so there is nothing to finish here.
        await api.verifyAptoidePurchase(purchase.productId, token);
        anyAccepted = true;
        continue;
      }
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
          Alert.alert(isCreditPurchase(purchase) ? t('Análises adicionadas') : t('Plano ativo'),
            t('Obrigado! A leitura inteligente já está liberada.'));
        }
      } catch (e: any) {
        Alert.alert(t('Não foi possível confirmar a compra'), e?.message ?? t('Toque em "Restaurar compras" para tentar de novo.'));
      } finally {
        if (mounted) setBusy(false);
      }
    });
    const failed = purchaseErrorListener(error => {
      if (mounted) setBusy(false);
      if (error.code !== ErrorCode.UserCancelled) Alert.alert(t('Compra não concluída'), error.message ?? t('Tente novamente.'));
    });
    (async () => {
      try {
        // The server only checks Google Play purchases, so nothing is sold on the iPhone yet.
        if (Platform.OS === 'ios') throw new Error('no store');
        await initConnection();
        const subs = IS_APTOIDE ? [] : await fetchProducts({ skus: SKUS_FOR_SALE, type: 'subs' });
        const passes = IS_APTOIDE ? await fetchProducts({ skus: PASS_SKUS, type: 'in-app' }) : [];
        const oneTime = await fetchProducts({ skus: CREDIT_SKUS, type: 'in-app' }).catch(() => []);
        if (!mounted) return;
        const found = ((subs ?? []) as any[]).map(p => pickPlan(p)).filter((p): p is PlanOption => !!p);
        setPlans(IS_APTOIDE ? passPlans(passes as any) : SKUS_FOR_SALE.map(sku => found.find(p => p.sku === sku)).filter((p): p is PlanOption => !!p));
        setPacks(creditPacks(oneTime as any));
        setStoreReady(true);
        // Paid but not delivered (no connection at that moment): Aptoide refunds it after 48 hours.
        if (IS_APTOIDE) await getAvailablePurchases().then(verifyPurchases).catch(() => false);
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
      if (Platform.OS !== 'ios') endConnection();
    };
  }, [loadStatus, verifyPurchases]);

  const buy = useCallback(async (request: Parameters<typeof RequestPurchase>[0]) => {
    setBusy(true);
    try {
      await requestPurchase(request);
      // The result arrives in purchaseUpdatedListener / purchaseErrorListener.
    } catch (e: any) {
      setBusy(false);
      if (e?.code !== ErrorCode.UserCancelled) Alert.alert(t('Compra não concluída'), e?.message ?? t('Tente novamente.'));
    }
  }, []);
  const onSubscribe = useCallback((plan: PlanOption) => buy(plan.passSku ? creditRequest(plan.passSku) : subscriptionRequest(plan)), [buy]);
  const onBuyCredits = useCallback((pack: CreditPackOption) => buy(creditRequest(pack.sku)), [buy]);

  const onRestore = useCallback(async () => {
    setBusy(true);
    try {
      const restored = await verifyPurchases(await getAvailablePurchases());
      await loadStatus();
      Alert.alert(restored ? t('Compras restauradas') : t('Nenhuma compra encontrada'),
        restored ? t('Seu plano foi reconhecido neste aparelho.')
          : IS_APTOIDE ? t('Não há compra do Aptoide esperando confirmação.') : t('Esta conta Google não tem um plano ativo do LifeSnap.'));
    } catch (e: any) {
      Alert.alert(t('Não foi possível restaurar'), e?.message ?? t('Tente novamente.'));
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
      Alert.alert(t('Código aceito'), t('A leitura inteligente foi liberada nesta conta.'));
    } catch (e: any) {
      const tooMany = e?.code === 'functions/resource-exhausted' || e?.code === 'resource-exhausted';
      Alert.alert(t('Código não aceito'), tooMany ? t('Muitas tentativas. Tente novamente amanhã.') : t('Confira o código e tente de novo.'));
    } finally {
      setBusy(false);
    }
  }, [code, loadStatus]);

  const expiry = status?.expiryTimeMillis ? new Date(status.expiryTimeMillis).toLocaleDateString(dateLocale()) : null;
  const active = !!status?.active;
  const planName = status?.plan ? PLAN_NAMES[status.plan] ?? status.plan : null;
  const quota = status?.monthlyQuota ?? 0;
  const left = Math.max(0, quota - (status?.usedThisMonth ?? 0));
  const credits = status?.credits ?? 0;
  const canBuy = !busy && storeReady;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={styles.h1}>{t('Planos LifeSnap')}</Text>
        <Text style={styles.note}>
          {t('A leitura inteligente de fotos, áudios, documentos e textos é feita pela IA no servidor. Seus registros continuam guardados no seu celular.')}
        </Text>
        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{active && planName ? t('Plano {0} ✓', planName) : t('Sem plano ativo')}</Text>
              {active && quota > 0 ? (
                <Text style={styles.cardMeta} accessibilityLabel={t('Análises restantes')}>
                  {t('{0} de {1} análises restantes este mês', left, quota)}
                </Text>
              ) : null}
              {credits > 0 ? <Text style={styles.cardMeta}>{t('{0} análise(s) avulsa(s) disponível(is)', credits)}</Text> : null}
              {!active && status?.freeLimit ? (
                <Text style={styles.cardMeta}>
                  {t('{0} de {1} leituras grátis restantes este mês', Math.max(0, status.freeLimit - (status.freeUsed ?? 0)), status.freeLimit)}
                </Text>
              ) : null}
              {expiry ? <Text style={styles.cardMeta}>{active ? (IS_APTOIDE ? t('Vence em') : t('Renova ou vence em')) : t('Venceu em')} {expiry}</Text> : null}
            </View>

            {!active ? (
              <>
                {Platform.OS === 'ios' ? <Text style={styles.cardMeta}>{t('Os planos ainda não estão à venda no iPhone.')}</Text> : null}
                <Text style={styles.section}>{t('Escolha um plano')}</Text>
                <Text style={styles.sectionNote}>
                  {t('Agenda, lembretes, registros à mão e 5 leituras da IA por mês são grátis. O que muda entre os planos é quantas leituras a IA faz por mês.')}
                </Text>
                {plans.map(plan => (
                  <Pressable
                    key={plan.sku}
                    accessibilityRole="button"
                    accessibilityLabel={plan.passSku ? t('Comprar {0} por 30 dias', PLAN_INFO[plan.sku]?.name ?? plan.title) : t('Assinar {0}', PLAN_INFO[plan.sku]?.name ?? plan.title)}
                    accessibilityState={{ disabled: !canBuy }}
                    disabled={!canBuy}
                    style={[styles.planCard, !canBuy && styles.disabled]}
                    onPress={() => onSubscribe(plan)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{PLAN_INFO[plan.sku]?.name ?? plan.title}</Text>
                      <Text style={styles.cardMeta}>{PLAN_INFO[plan.sku]?.monthly}</Text>
                      {plan.trialDays ? (
                        <Text style={styles.trial}>{plan.trialDays === 1 ? t('Primeiro dia grátis') : t('Primeiros {0} dias grátis', plan.trialDays)}</Text>
                      ) : null}
                    </View>
                    <View style={styles.priceBox}>
                      <Text style={styles.price}>{plan.displayPrice}</Text>
                      {plan.period ? <Text style={styles.period}>{plan.period}</Text> : null}
                    </View>
                  </Pressable>
                ))}
                {storeReady && plans.length === 0 ? (
                  <Text style={styles.cardMeta}>{IS_APTOIDE ? t('Os planos ainda não estão à venda. Se você tem um código de acesso, digite abaixo.')
                    : t('Os planos ainda não estão à venda na Google Play. Se você tem um código de acesso, digite abaixo.')}</Text>
                ) : null}
              </>
            ) : (
              <Pressable accessibilityRole="button" style={styles.button} onPress={() => navigation?.goBack?.()}>
                <Text style={styles.buttonText}>{t('Voltar')}</Text>
              </Pressable>
            )}

            {packs.length > 0 ? (
              <>
                <Text style={styles.section}>{t('Análises avulsas')}</Text>
                <View style={styles.packRow}>
                  {packs.map(pack => (
                    <Pressable
                      key={pack.sku}
                      accessibilityRole="button"
                      accessibilityLabel={t('Comprar {0} análise(s)', pack.credits)}
                      disabled={!canBuy}
                      style={[styles.pack, !canBuy && styles.disabled]}
                      onPress={() => onBuyCredits(pack)}
                    >
                      <Text style={styles.cardTitle}>{pack.credits === 1 ? t('1 análise') : t('{0} análises', pack.credits)}</Text>
                      <Text style={styles.price}>{pack.displayPrice}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}

            {busy ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} /> : null}
            {!storeReady && Platform.OS === 'android' ? <Text style={styles.cardMeta}>{IS_APTOIDE ? t('A loja não está disponível agora.') : t('A Google Play não está disponível neste aparelho.')}</Text> : null}
            {Platform.OS === 'android' ? (
              <Pressable accessibilityRole="button" disabled={!canBuy} style={[styles.secondary, { marginTop: 16 }]} onPress={onRestore}>
                <Text style={styles.secondaryText}>{t('Restaurar compras')}</Text>
              </Pressable>
            ) : null}
            {!active ? (
              showCode || plans.length === 0 ? (
                <View style={styles.codeBox}>
                  <TextInput
                    accessibilityLabel={t('Código de acesso')}
                    placeholder={t('Código de acesso')}
                    placeholderTextColor={colors.placeholder}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    value={code}
                    onChangeText={setCode}
                    style={styles.input}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('Ativar código')}
                    disabled={busy || !code.trim()}
                    style={[styles.secondary, (busy || !code.trim()) && styles.disabled]}
                    onPress={onRedeemCode}
                  >
                    <Text style={styles.secondaryText}>{t('Ativar código')}</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable accessibilityRole="link" onPress={() => setShowCode(true)} style={styles.link}>
                  <Text style={styles.linkText}>{t('Tenho um código de acesso')}</Text>
                </Pressable>
              )
            ) : null}
            {Platform.OS === 'android' ? (
              <Text style={styles.fine}>
                {IS_APTOIDE ? t('O plano vale 30 dias e não renova sozinho: quando vencer, compre de novo se quiser. As análises do mês recomeçam no dia 1º.')
                  : t('Os planos renovam automaticamente pela Google Play e as análises do mês recomeçam no dia 1º. Cancele quando quiser em Play Store › Pagamentos e assinaturas.')}
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function SubscriptionScreen(props: any) {
  const signedIn = useGoogleAccount();
  if (!signedIn) {
    return <AccountGate title={t('Planos LifeSnap')} text={t('Para assinar é preciso uma conta Google, assim o plano não se perde se você trocar de celular.')} navigation={props.navigation} />;
  }
  return <SubscriptionScreenContent {...props} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  h1: { color: colors.text, fontSize: 24, fontWeight: '700', marginBottom: 8 },
  note: { color: colors.textMuted, fontSize: 15, lineHeight: 22, marginBottom: 16 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 16 },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '600' },
  cardMeta: { color: colors.textMuted, fontSize: 14, marginTop: 4 },
  button: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  buttonText: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
  secondary: { borderColor: colors.border, borderWidth: 1, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.text, fontSize: 16 },
  disabled: { opacity: 0.5 },
  codeBox: { marginTop: 12 },
  input: { borderColor: colors.border, borderWidth: 1, borderRadius: 12, minHeight: 48, color: colors.text, paddingHorizontal: 12, fontSize: 16, marginBottom: 12 },
  link: { minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  linkText: { color: colors.textMuted, fontSize: 15, textDecorationLine: 'underline' },
  fine: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 16 },
  section: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 8, marginBottom: 8 },
  sectionNote: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 12 },
  trial: { color: colors.success, fontSize: 14, marginTop: 4 },
  priceBox: { alignItems: 'flex-end', marginLeft: 12 },
  period: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  planCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1,
    borderRadius: 12, padding: 16, marginBottom: 10, minHeight: 64,
  },
  price: { color: colors.text, fontSize: 17, fontWeight: '700' },
  packRow: { flexDirection: 'row', gap: 10 },
  pack: {
    flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 14,
    minHeight: 64, alignItems: 'center', justifyContent: 'center',
  },
});
