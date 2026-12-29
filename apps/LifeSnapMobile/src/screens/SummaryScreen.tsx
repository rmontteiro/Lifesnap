import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { dayLabel, formatAmount, type AgendaEvent } from '../agenda/agendaLogic';
import { listAllRecords, onFamilyChanged } from '../family/familyStore';
import { buildSummary, type Summary } from '../summary/summaryLogic';
import { categoryColor, colors } from '../ui/theme';

/** Morning summary of the records on this phone: late, today, next 7 days and this month's bills. */
export default function SummaryScreen({ navigation, reloadKey }: { navigation?: any; reloadKey?: number }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const today = new Date();

  const load = useCallback(() => {
    listAllRecords()
      .then((records) => setSummary(buildSummary(records, new Date())))
      .catch(() => setSummary(buildSummary([], new Date())));
  }, []);

  useEffect(() => {
    load();
    return navigation?.addListener?.('focus', load);
  }, [navigation, load, reloadKey]);

  useEffect(() => onFamilyChanged(load), [load]);

  const longDate = today.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const dateText = longDate.charAt(0).toUpperCase() + longDate.slice(1);
  const open = (ev: AgendaEvent) => navigation?.navigate?.('Detail', ev.occurrence ? { id: ev.recordId, date: ev.occurrence } : { id: ev.id });
  const line = (ev: AgendaEvent, withDay = false) => (
    <Pressable key={ev.id} style={styles.card} onPress={() => open(ev)} accessibilityRole="button">
      <View style={[styles.bar, { backgroundColor: categoryColor(ev.category) }]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>{ev.title}</Text>
        <Text style={styles.cardSub}>
          {[withDay ? dayLabel(ev.date, today) : null, ev.time, ev.action, formatAmount(ev.amountMinor, ev.currency)].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
      <Text style={styles.h1}>Resumo</Text>
      <Text style={styles.date}>{dateText}</Text>
      {summary ? (
        <>
          <View style={styles.tiles}>
            <Tile label="Hoje" value={String(summary.today.length)} />
            <Tile label="Atrasados" value={String(summary.overdue.length)} warn={summary.overdue.length > 0} />
            <Tile label="Contas a pagar no mês" value={formatAmount(summary.billsOpenMinor, 'BRL') ?? 'R$ 0,00'} wide />
          </View>
          {summary.billsPaidMinor > 0 ? (
            <Text style={styles.paid}>Já pago este mês: {formatAmount(summary.billsPaidMinor, 'BRL')}</Text>
          ) : null}

          {summary.overdue.length > 0 ? <Text style={[styles.section, styles.warn]}>Atrasados</Text> : null}
          {summary.overdue.map((ev) => line(ev, true))}

          <Text style={styles.section}>Hoje</Text>
          {summary.today.length === 0 ? <Text style={styles.empty}>Nada para hoje.</Text> : summary.today.map((ev) => line(ev))}

          <Text style={styles.section}>Próximos 7 dias</Text>
          {summary.nextDays.length === 0 ? <Text style={styles.empty}>Semana livre.</Text> : summary.nextDays.map((ev) => line(ev, true))}
        </>
      ) : null}
    </ScrollView>
  );
}

function Tile({ label, value, warn, wide }: { label: string; value: string; warn?: boolean; wide?: boolean }) {
  return (
    <View style={[styles.tile, wide && styles.tileWide]}>
      <Text style={[styles.tileValue, warn && styles.warn]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  h1: { color: colors.text, fontSize: 24, fontWeight: '800' },
  date: { color: colors.textMuted, marginTop: 4 },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 16 },
  tile: { flex: 1, backgroundColor: colors.surface, borderRadius: 14, padding: 12 },
  tileWide: { flex: 1.8 },
  tileValue: { color: colors.text, fontSize: 18, fontWeight: '800' },
  tileLabel: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
  paid: { color: colors.success, marginTop: 8, fontSize: 13 },
  section: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 22, marginBottom: 4 },
  warn: { color: colors.warn },
  empty: { color: colors.textMuted, marginTop: 6 },
  card: { flexDirection: 'row', gap: 10, backgroundColor: colors.surface, borderRadius: 12, padding: 12, marginTop: 8 },
  bar: { width: 4, borderRadius: 2 },
  cardTitle: { color: colors.text, fontWeight: '600' },
  cardSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
});
