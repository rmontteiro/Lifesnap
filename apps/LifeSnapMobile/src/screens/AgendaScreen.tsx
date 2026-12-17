import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  LAPSO_OPTIONS,
  categoryLabel,
  dayLabel,
  formatAmount,
  groupEventsByDate,
  overdueEvents,
  periodLabel,
  rangeForLapso,
  recordsToAgendaEvents,
  shiftCursor,
  type AgendaEvent,
  type Lapso,
} from '../agenda/agendaLogic';
import { deleteLocalRecord, listLocalRecords } from '../records/localRecords';

/** Agenda of the confirmed records stored on this phone. */
export default function AgendaScreen({ navigation }: { navigation: any }) {
  const [lapso, setLapso] = useState<Lapso>('weekly');
  const [cursor, setCursor] = useState(() => new Date());
  const [events, setEvents] = useState<{ dated: AgendaEvent[]; undated: AgendaEvent[] }>({ dated: [], undated: [] });
  const today = useMemo(() => new Date(), []);

  const load = useCallback(() => {
    listLocalRecords()
      .then((records) => setEvents(recordsToAgendaEvents(records)))
      .catch(() => setEvents({ dated: [], undated: [] }));
  }, []);

  useEffect(() => {
    load();
    return navigation?.addListener?.('focus', load);
  }, [navigation, load]);

  const range = useMemo(() => rangeForLapso(cursor, lapso), [cursor, lapso]);
  const grouped = useMemo(() => groupEventsByDate(events.dated, range), [events.dated, range]);
  const overdue = useMemo(() => overdueEvents(events.dated, today).filter((e) => !range.includes(e.date)), [events.dated, today, range]);
  const daysWithEvents = range.filter((iso) => grouped[iso].length > 0);
  const total = daysWithEvents.reduce((n, iso) => n + grouped[iso].length, 0);

  const onEvent = (ev: AgendaEvent) => {
    Alert.alert(ev.title, describe(ev) || 'Sem detalhes.', [
      { text: 'Fechar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Excluir registro', 'O registro será apagado deste celular.', [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Excluir', style: 'destructive', onPress: () => deleteLocalRecord(ev.id).then(load) },
          ]),
      },
    ]);
  };

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={styles.lapsoRow}>
        {LAPSO_OPTIONS.map((o) => (
          <Pressable
            key={o.value}
            style={[styles.chip, lapso === o.value && styles.chipActive]}
            onPress={() => setLapso(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: lapso === o.value }}
          >
            <Text style={styles.chipText}>{o.label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.navRow}>
        <Pressable onPress={() => setCursor(shiftCursor(cursor, lapso, -1))} accessibilityLabel="Período anterior" style={styles.navBtn}>
          <Text style={styles.navText}>‹</Text>
        </Pressable>
        <Pressable onPress={() => setCursor(new Date())} style={{ flex: 1 }} accessibilityLabel="Voltar para hoje">
          <Text style={styles.period}>{periodLabel(cursor, lapso)}</Text>
          <Text style={styles.periodSub}>{total === 0 ? 'Nada marcado' : `${total} item(ns)`} · toque para ir a hoje</Text>
        </Pressable>
        <Pressable onPress={() => setCursor(shiftCursor(cursor, lapso, 1))} accessibilityLabel="Próximo período" style={styles.navBtn}>
          <Text style={styles.navText}>›</Text>
        </Pressable>
      </View>

      {overdue.length > 0 ? (
        <Section title={`Atrasados (${overdue.length})`} warn>
          {overdue.map((ev) => (
            <EventCard key={ev.id} ev={ev} prefix={dayLabel(ev.date, today)} onPress={() => onEvent(ev)} />
          ))}
        </Section>
      ) : null}

      {daysWithEvents.map((iso) => (
        <Section key={iso} title={dayLabel(iso, today)}>
          {grouped[iso].map((ev) => (
            <EventCard key={ev.id} ev={ev} onPress={() => onEvent(ev)} />
          ))}
        </Section>
      ))}

      {daysWithEvents.length === 0 ? (
        <Text style={styles.empty}>Nada marcado neste período. Use “Registrar” na tela inicial para adicionar contas, consultas e lembretes.</Text>
      ) : null}

      {events.undated.length > 0 ? (
        <Section title="Sem data">
          {events.undated.map((ev) => (
            <EventCard key={ev.id} ev={ev} onPress={() => onEvent(ev)} />
          ))}
        </Section>
      ) : null}
    </ScrollView>
  );
}

function describe(ev: AgendaEvent): string {
  return [ev.action, categoryLabel(ev.category), formatAmount(ev.amountMinor, ev.currency), ev.assigneeHint]
    .filter(Boolean)
    .join(' · ');
}

function Section({ title, warn, children }: { title: string; warn?: boolean; children: React.ReactNode }) {
  return (
    <View>
      <Text style={[styles.sectionTitle, warn && styles.warn]}>{title}</Text>
      {children}
    </View>
  );
}

function EventCard({ ev, prefix, onPress }: { ev: AgendaEvent; prefix?: string; onPress: () => void }) {
  const details = describe(ev);
  return (
    <Pressable style={styles.card} onPress={onPress} accessibilityRole="button">
      <Text style={styles.cardTitle}>{prefix ? `${prefix} · ${ev.title}` : ev.title}</Text>
      {details ? <Text style={styles.cardSub}>{details}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0f1220' },
  lapsoRow: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  chip: { backgroundColor: '#1a1f33', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  chipActive: { backgroundColor: '#5b6cff' },
  chipText: { color: '#fff', fontWeight: '600' },
  navRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingTop: 12 },
  navBtn: { paddingHorizontal: 16, paddingVertical: 6 },
  navText: { color: '#fff', fontSize: 28 },
  period: { color: '#fff', fontSize: 17, fontWeight: '700', textAlign: 'center' },
  periodSub: { color: '#9aa0b4', fontSize: 12, textAlign: 'center', marginTop: 2 },
  sectionTitle: { color: '#fff', fontSize: 15, fontWeight: '700', marginHorizontal: 16, marginTop: 18 },
  warn: { color: '#ffb36b' },
  card: { backgroundColor: '#1a1f33', marginHorizontal: 16, marginTop: 8, borderRadius: 12, padding: 12 },
  cardTitle: { color: '#fff', fontWeight: '600' },
  cardSub: { color: '#9aa0b4', fontSize: 12, marginTop: 2 },
  empty: { color: '#9aa0b4', marginHorizontal: 16, marginTop: 24, lineHeight: 20 },
});
