import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  addDays,
  addMonths,
  categoryLabel,
  dayLabel,
  formatAmount,
  groupEventsByDate,
  locationLabel,
  monthTitle,
  overdueEvents,
  rangeForLapso,
  recordsToAgendaEvents,
  SERIES_WINDOW_DAYS,
  scheduleDays,
  shortDateLabel,
  timeRange,
  toDateIso,
  type AgendaEvent,
} from '../agenda/agendaLogic';
import { textRecord } from '../capture/recordPayload';
import type { LocalRecord } from '../records/localRecords';
import { listAllRecords, onFamilyChanged } from '../family/familyStore';
import { MonthGrid } from '../ui/MonthGrid';
import { colors, eventColor, memberColor } from '../ui/theme';
import { t } from '../i18n';

type View_ = 'schedule' | 'week' | 'month';

const VIEWS: Array<{ value: View_; label: string }> = [
  { value: 'schedule', label: t('Programação') },
  { value: 'week', label: t('Semana') },
  { value: 'month', label: t('Mês') },
];

/**
 * Home of the app: the confirmed records on this phone laid out in time, like Google Calendar.
 * Tapping a day (or its "+") starts a new record on that date.
 */
export default function AgendaScreen({
  navigation,
  onAdd,
  reloadKey,
}: {
  navigation: any;
  onAdd?: (presetDate?: string) => void;
  reloadKey?: number;
}) {
  const today = useMemo(() => new Date(), []);
  const todayIso = toDateIso(today);
  const [view, setView] = useState<View_>('schedule');
  const [cursor, setCursor] = useState(() => new Date());
  const [selected, setSelected] = useState(todayIso);
  const [quickText, setQuickText] = useState('');
  const [records, setRecords] = useState<LocalRecord[]>([]);
  // The dates of a series are worked out for what can be on the screen: around today and around the month shown.
  const events = useMemo(() => {
    const first = toDateIso(addDays(today, -SERIES_WINDOW_DAYS));
    const last = toDateIso(addDays(today, SERIES_WINDOW_DAYS));
    const around = { from: toDateIso(addDays(cursor, -45)), to: toDateIso(addDays(cursor, 45)) };
    if (around.from > last || around.to < first) {
      const shown = recordsToAgendaEvents(records, around);
      const near = recordsToAgendaEvents(records, { from: first, to: last });
      const seen = new Set(near.dated.map((e) => e.id));
      return { dated: [...near.dated, ...shown.dated.filter((e) => !seen.has(e.id))], undated: near.undated };
    }
    return recordsToAgendaEvents(records, { from: around.from < first ? around.from : first, to: around.to > last ? around.to : last });
  }, [records, cursor, today]);

  const load = useCallback(() => {
    listAllRecords()
      .then(setRecords)
      .catch(() => setRecords([]));
  }, []);

  useEffect(() => {
    load();
    return navigation?.addListener?.('focus', load);
  }, [navigation, load, reloadKey]);

  useEffect(() => onFamilyChanged(load), [load]);

  const add = (iso?: string) => onAdd?.(iso);
  const open = (ev: AgendaEvent) => navigation?.navigate?.('Detail', ev.occurrence ? { id: ev.recordId, date: ev.occurrence } : { id: ev.id });

  // Show whose item it is only when the records involve more than one person.
  const showMembers = useMemo(
    () => new Set(events.dated.map((e) => e.assigneeUid).filter(Boolean)).size > 1,
    [events.dated],
  );

  const sendQuickText = () => {
    try {
      const record = textRecord(quickText);
      navigation?.navigate?.('Review', { did: `rec-${Date.now()}`, record });
      setQuickText('');
    } catch {
      // Empty text: nothing to do.
    }
  };

  const goToday = () => {
    setCursor(new Date());
    setSelected(todayIso);
  };

  const shift = (dir: 1 | -1) => setCursor(view === 'month' ? addMonths(cursor, dir) : addDays(cursor, dir * 7));

  const card = (ev: AgendaEvent, prefix?: string, day?: string) => (
    <EventCard key={ev.id} ev={ev} prefix={prefix} day={day} showMember={showMembers} onPress={() => open(ev)} />
  );

  let body: React.ReactNode;
  if (view === 'schedule') {
    const overdue = overdueEvents(events.dated, today);
    const days = scheduleDays(events.dated, today);
    const nothing = events.dated.length === 0 && events.undated.length === 0;
    body = (
      <>
        {overdue.length > 0 ? (
          <Section title={t('Atrasados ({0})', overdue.length)} warn>
            {overdue.map((ev) => card(ev, dayLabel(ev.date, today)))}
          </Section>
        ) : null}
        {days.map(({ date, events: evs }) => (
          <DaySection key={date} iso={date} today={today} onAdd={() => add(date)}>
            {evs.length === 0 ? <EmptyDay onPress={() => add(date)} text={t('Nada para hoje. Toque para adicionar.')} /> : evs.map((ev) => card(ev, undefined, date))}
          </DaySection>
        ))}
        {nothing ? (
          <Text style={styles.empty}>
            {t('Nada marcado neste período. Toque em + para registrar uma conta, consulta ou recado por foto, áudio ou texto.')}
          </Text>
        ) : null}
        {events.undated.length > 0 ? <Section title={t('Sem data')}>{events.undated.map((ev) => card(ev))}</Section> : null}
      </>
    );
  } else if (view === 'week') {
    const range = rangeForLapso(cursor, 'weekly');
    const grouped = groupEventsByDate(events.dated, range);
    body = range.map((iso) => (
      <DaySection key={iso} iso={iso} today={today} onAdd={() => add(iso)}>
        {grouped[iso].length === 0 ? <EmptyDay onPress={() => add(iso)} text={t('Livre · toque para adicionar')} /> : grouped[iso].map((ev) => card(ev, undefined, iso))}
      </DaySection>
    ));
  } else {
    const range = rangeForLapso(cursor, 'monthly');
    const grouped = groupEventsByDate(events.dated, range);
    const dots: Record<string, string[]> = {};
    for (const iso of range) dots[iso] = grouped[iso].filter((e) => !e.done).map(eventColor);
    const dayEvents = grouped[selected] ?? groupEventsByDate(events.dated, [selected])[selected];
    body = (
      <>
        <View style={styles.monthBox}>
          <MonthGrid cursor={cursor} selected={selected} today={today} dots={dots} onSelect={setSelected} />
        </View>
        <DaySection iso={selected} today={today} onAdd={() => add(selected)}>
          {dayEvents.length === 0 ? <EmptyDay onPress={() => add(selected)} text={t('Livre · toque para adicionar')} /> : dayEvents.map((ev) => card(ev, undefined, selected))}
        </DaySection>
      </>
    );
  }

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Text style={styles.title}>{view === 'schedule' ? monthTitle(today) : monthTitle(cursor)}</Text>
        <View style={styles.headerActions}>
          {view !== 'schedule' ? (
            <>
              <Pressable onPress={() => shift(-1)} accessibilityLabel={t('Período anterior')} style={styles.navBtn}>
                <Text style={styles.navText}>‹</Text>
              </Pressable>
              <Pressable onPress={() => shift(1)} accessibilityLabel={t('Próximo período')} style={styles.navBtn}>
                <Text style={styles.navText}>›</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable onPress={goToday} accessibilityRole="button" style={styles.todayBtn}>
            <Text style={styles.todayText}>{t('Hoje')}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.viewRow}>
        {VIEWS.map((o) => (
          <Pressable
            key={o.value}
            style={[styles.chip, view === o.value && styles.chipActive]}
            onPress={() => setView(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: view === o.value }}
          >
            <Text style={styles.chipText}>{o.label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.quickRow}>
        <TextInput
          style={styles.quickInput}
          value={quickText}
          onChangeText={setQuickText}
          placeholder={t('Escreva: “Dentista sexta às 15h”')}
          placeholderTextColor={colors.placeholder}
          accessibilityLabel={t('Registrar escrevendo uma frase')}
          returnKeyType="send"
          onSubmitEditing={sendQuickText}
        />
        {quickText.trim() ? (
          <Pressable style={styles.quickSend} onPress={sendQuickText} accessibilityRole="button" accessibilityLabel={t('Enviar frase')}>
            <Text style={styles.quickSendText}>➤</Text>
          </Pressable>
        ) : null}
      </View>

      {body}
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

function DaySection({ iso, today, onAdd, children }: { iso: string; today: Date; onAdd: () => void; children: React.ReactNode }) {
  const label = dayLabel(iso, today);
  const isToday = iso === toDateIso(today);
  return (
    <View>
      <View style={styles.dayHeader}>
        <Text style={[styles.sectionTitle, isToday && styles.todayTitle]}>{label}</Text>
        <Pressable
          onPress={onAdd}
          style={styles.dayAdd}
          accessibilityRole="button"
          accessibilityLabel={t('Adicionar em {0}', shortDateLabel(iso, today))}
          hitSlop={8}
        >
          <Text style={styles.dayAddText}>+</Text>
        </Pressable>
      </View>
      {children}
    </View>
  );
}

function EmptyDay({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <Pressable style={styles.emptyDay} onPress={onPress} accessibilityRole="button">
      <Text style={styles.emptyDayText}>{text}</Text>
    </Pressable>
  );
}

function EventCard({ ev, prefix, day, showMember, onPress }: { ev: AgendaEvent; prefix?: string; day?: string; showMember?: boolean; onPress: () => void }) {
  const time = timeRange(ev, day);
  const details = describe(ev);
  const place = locationLabel(ev.location);
  const title = prefix ? `${prefix} · ${ev.title}` : ev.title;
  return (
    <Pressable style={[styles.card, ev.done && styles.cardDone]} onPress={onPress} accessibilityRole="button">
      <View style={[styles.colorBar, { backgroundColor: eventColor(ev) }]} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.cardTitle, ev.done && styles.doneText]}>{title}</Text>
        {time || details ? <Text style={styles.cardSub}>{[time, details].filter(Boolean).join(' · ')}</Text> : null}
        {place ? <Text style={styles.cardSub} numberOfLines={1}>{`📍 ${place}`}</Text> : null}
      </View>
      {ev.done ? <Text style={styles.check}>✓</Text> : null}
      {showMember && ev.assigneeUid ? <View style={[styles.memberDot, { backgroundColor: memberColor(ev.assigneeUid) }]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12 },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  navBtn: { paddingHorizontal: 12, paddingVertical: 4 },
  navText: { color: colors.text, fontSize: 26 },
  todayBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6, marginLeft: 4 },
  todayText: { color: colors.textSoft, fontWeight: '700' },
  viewRow: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  chip: { backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  chipActive: { backgroundColor: colors.primarySoft },
  chipText: { color: colors.text, fontWeight: '600' },
  quickRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginTop: 12, backgroundColor: colors.surface, borderRadius: 24, paddingLeft: 16 },
  quickInput: { flex: 1, color: colors.text, fontSize: 15, minHeight: 44 },
  quickSend: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  quickSendText: { color: colors.link, fontSize: 20 },
  sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '700', marginHorizontal: 16, marginTop: 18 },
  todayTitle: { color: colors.link },
  warn: { color: colors.warn },
  dayHeader: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingRight: 12 },
  dayAdd: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  dayAddText: { color: colors.textSoft, fontSize: 20, lineHeight: 22 },
  emptyDay: { marginHorizontal: 16, marginTop: 8, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, padding: 12 },
  emptyDayText: { color: colors.textMuted },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, marginHorizontal: 16, marginTop: 8, borderRadius: 12, padding: 12, gap: 10 },
  cardDone: { opacity: 0.55 },
  colorBar: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
  cardTitle: { color: colors.text, fontWeight: '600' },
  doneText: { textDecorationLine: 'line-through' },
  cardSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  check: { color: colors.success, fontSize: 16, fontWeight: '800' },
  memberDot: { width: 10, height: 10, borderRadius: 5 },
  monthBox: { marginHorizontal: 8, marginTop: 12, backgroundColor: colors.surface, borderRadius: 16, paddingVertical: 8 },
  empty: { color: colors.textMuted, marginHorizontal: 16, marginTop: 24, lineHeight: 20 },
});
