import { UsageQuestion } from '../ui/UsageQuestion';
import { copyBarcode } from '../share/copyBarcode';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, Platform } from 'react-native';
import { addDays, dayLabel, formatAmount, toDateIso, type AgendaEvent } from '../agenda/agendaLogic';
import { CaptureError } from '../capture/recordPayload';
import { takePhoto } from '../capture/nativeCapture';
import { listAllRecords, onFamilyChanged } from '../family/familyStore';
import { setOccurrenceDone, setRecordDone, type LocalRecord } from '../records/localRecords';
import { buildSummary, type Summary } from '../summary/summaryLogic';
import { recordsChanged } from '../sync/recordsChanged';
import { categoryColor, colors } from '../ui/theme';
import { t, dateLocale } from '../i18n';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The day in one sentence. */
export function headline(summary: Summary): string {
  const late = summary.overdue.length;
  const today = summary.today.length;
  if (late && today) return t('{0} e {1} hoje.', plural(late, 'atraso', 'atrasos'), plural(today, 'compromisso', 'compromissos'));
  if (late) return t('{0}. Nada mais para hoje.', plural(late, t('item atrasado'), t('itens atrasados')));
  if (today) return t('Você tem {0} hoje.', plural(today, 'compromisso', 'compromissos'));
  return t('Nada para hoje.');
}

/** "Hoje", the first screen: what is late, today, tomorrow, the rest of the week and the month's bills. */
export default function SummaryScreen({ navigation, reloadKey }: { navigation?: any; reloadKey?: number }) {
  const [data, setData] = useState<{ records: LocalRecord[]; summary: Summary } | null>(null);
  const today = new Date();

  const load = useCallback(() => {
    listAllRecords()
      .catch(() => [] as LocalRecord[])
      .then((records) => setData({ records, summary: buildSummary(records, new Date()) }));
  }, []);

  useEffect(() => {
    load();
    return navigation?.addListener?.('focus', load);
  }, [navigation, load, reloadKey]);

  useEffect(() => onFamilyChanged(load), [load]);

  const longDate = today.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
  const dateText = longDate.charAt(0).toUpperCase() + longDate.slice(1);
  const open = (ev: AgendaEvent) => navigation?.navigate?.('Detail', ev.occurrence ? { id: ev.recordId, date: ev.occurrence } : { id: ev.id });

  const pay = async (ev: AgendaEvent) => {
    if (ev.occurrence) await setOccurrenceDone(ev.recordId!, ev.occurrence, true);
    else await setRecordDone(ev.id, true);
    recordsChanged();
    load();
  };
  /** What the family shared is changed on the server, from its own screen. */
  const canPay = (ev: AgendaEvent) =>
    ev.category === 'bill' && data?.records.find((r) => r.id === (ev.recordId ?? ev.id))?.source !== 'family';

  /** A repeating bill has a new code each month, so the one saved is not offered. */
  const codeOf = (ev: AgendaEvent) => (ev.occurrence ? undefined : data?.records.find((r) => r.id === ev.id)?.barcode);

  const line = (ev: AgendaEvent, withDay = false, late = false) => (
    <View key={ev.id} style={[styles.card, late && styles.lateCard]}>
      <Pressable style={styles.cardMain} onPress={() => open(ev)} accessibilityRole="button">
        <View style={[styles.bar, { backgroundColor: categoryColor(ev.category) }]} />
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{ev.title}</Text>
          <Text style={styles.cardSub}>
            {[withDay ? dayLabel(ev.date, today) : null, ev.time, ev.action].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {ev.amountMinor !== null && ev.amountMinor !== undefined ? (
          <Text style={styles.amount}>{formatAmount(ev.amountMinor, ev.currency)}</Text>
        ) : null}
      </Pressable>
      {late && canPay(ev) ? (
        <View style={styles.payRow}>
          {codeOf(ev) ? (
            <Pressable style={styles.pay} onPress={() => copyBarcode(codeOf(ev)!)} accessibilityRole="button" accessibilityLabel={t('Copiar código: {0}', ev.title)}>
              <Text style={styles.payText}>{t('Copiar código')}</Text>
            </Pressable>
          ) : null}
          <Pressable style={[styles.pay, !!codeOf(ev) && styles.paySecond]} onPress={() => pay(ev)} accessibilityRole="button" accessibilityLabel={t('Já paguei: {0}', ev.title)}>
            <Text style={[styles.payText, !!codeOf(ev) && styles.paySecondText]}>{t('Já paguei')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  const photograph = async () => {
    try {
      const record = await takePhoto();
      if (record) navigation?.navigate?.('Review', { did: `rec-${Date.now()}`, record });
    } catch (e: any) {
      Alert.alert(t('Não foi possível registrar'), e instanceof CaptureError ? e.message : e?.message ?? t('Tente novamente.'));
    }
  };

  const summary = data?.summary;
  const tomorrowIso = toDateIso(addDays(today, 1));
  const tomorrow = summary?.nextDays.filter((e) => e.date === tomorrowIso) ?? [];
  const later = summary?.nextDays.filter((e) => e.date > tomorrowIso) ?? [];

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
      <Text style={styles.date}>{dateText}</Text>
      {!data || !summary ? null : data.records.length === 0 ? (
        <>
          <Text style={styles.h1}>{t('Sua agenda começa com um papel.')}</Text>
          <Start title={t('Fotografar um papel')} text={t('Bilhete da escola, conta, receita')} onPress={photograph} primary />
          <Start title={t('Gravar um recado')} text={t('Fale e a IA monta o compromisso')} onPress={() => navigation?.navigate?.('Capture', { mode: 'audio' })} />
          <Start title={t('Escrever à mão')} text={t('Sem IA, sem limite')} onPress={() => navigation?.navigate?.('Review', { did: `rec-${Date.now()}`, manual: true })} />
          {Platform.OS === 'android' ? <Text style={styles.hint}>{t('Recebeu pelo WhatsApp? Toque em Compartilhar na foto, no PDF ou na mensagem e escolha o LifeSnap.')}</Text> : null}
        </>
      ) : (
        <>
          <Text style={styles.h1}>{headline(summary)}</Text>

          {summary.overdue.length > 0 ? <Text style={[styles.section, styles.warn]}>{t('Atrasados')}</Text> : null}
          {summary.overdue.map((ev) => line(ev, true, true))}

          <Text style={styles.section}>{t('Hoje')}</Text>
          {summary.today.length === 0 ? <Text style={styles.empty}>{t('Nada para hoje.')}</Text> : summary.today.map((ev) => line(ev))}

          <Text style={styles.section}>{t('Amanhã')}</Text>
          {tomorrow.length === 0 ? <Text style={styles.empty}>{t('Nada para amanhã.')}</Text> : tomorrow.map((ev) => line(ev))}

          {later.length > 0 ? <Text style={styles.section}>{t('Próximos 7 dias')}</Text> : null}
          {later.map((ev) => line(ev, true))}

          <UsageQuestion />

          <View style={styles.tile}>
            <Text style={styles.tileLabel}>{t('Contas a pagar no mês')}</Text>
            <Text style={styles.tileValue}>{formatAmount(summary.billsOpenMinor, 'BRL') ?? 'R$ 0,00'}</Text>
            {summary.billsPaidMinor > 0 ? (
              <Text style={styles.paid}>{t('Já pago este mês: {0}', formatAmount(summary.billsPaidMinor, 'BRL'))}</Text>
            ) : null}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function Start(props: { title: string; text: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable style={[styles.start, props.primary && styles.startPrimary]} onPress={props.onPress} accessibilityRole="button">
      <Text style={[styles.startTitle, props.primary && styles.onPrimary]}>{props.title}</Text>
      <Text style={[styles.startText, props.primary && styles.onPrimary]}>{props.text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  date: { color: colors.textMuted, fontSize: 14 },
  h1: { color: colors.text, fontSize: 26, lineHeight: 32, fontWeight: '700', marginTop: 4 },
  section: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 22, marginBottom: 4 },
  warn: { color: colors.warn },
  empty: { color: colors.textMuted, marginTop: 6 },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginTop: 8 },
  lateCard: { backgroundColor: colors.warnSoft },
  cardMain: { flexDirection: 'row', gap: 10, minHeight: 36 },
  bar: { width: 4, borderRadius: 2 },
  cardTitle: { color: colors.text, fontWeight: '700', fontSize: 16 },
  cardSub: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  amount: { color: colors.text, fontWeight: '700' },
  payRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  pay: { flex: 1, backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  paySecond: { backgroundColor: colors.surface },
  paySecondText: { color: colors.text },
  payText: { color: colors.onPrimary, fontWeight: '700' },
  tile: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginTop: 22 },
  tileValue: { color: colors.text, fontSize: 22, fontWeight: '700', marginTop: 2 },
  tileLabel: { color: colors.textMuted, fontSize: 13 },
  paid: { color: colors.success, marginTop: 6, fontSize: 13 },
  start: { backgroundColor: colors.surface, borderRadius: 14, padding: 16, marginTop: 12, minHeight: 64 },
  startPrimary: { backgroundColor: colors.primary, marginTop: 20 },
  startTitle: { color: colors.text, fontWeight: '700', fontSize: 17 },
  startText: { color: colors.textMuted, marginTop: 2 },
  onPrimary: { color: colors.onPrimary },
  hint: { color: colors.textMuted, marginTop: 18, lineHeight: 20 },
});
