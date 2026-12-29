import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { addMonths, fieldDateLabel, fromDateIso, isDateIso, isTime, monthTitle, quickDates, shortDateLabel } from '../agenda/agendaLogic';
import { MonthGrid } from './MonthGrid';
import { Sheet } from './Sheet';
import { colors } from './theme';
import { t } from '../i18n';

/** Tappable date: opens shortcuts (Hoje, Amanhã…) and a month calendar. No typing of AAAA-MM-DD. */
export function DateField(props: { value: string | null; onChange: (iso: string) => void; highlight?: boolean; today?: Date; label?: string }) {
  const today = props.today ?? new Date();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => (isDateIso(props.value) ? fromDateIso(props.value) : today));
  const pick = (iso: string) => {
    props.onChange(iso);
    setOpen(false);
  };
  return (
    <>
      <Pressable
        style={[styles.field, props.highlight && styles.highlight]}
        onPress={() => {
          setCursor(isDateIso(props.value) ? fromDateIso(props.value) : today);
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${props.label ?? t('Data')}: ${props.value ? shortDateLabel(props.value, today) : t('escolher')}`}
      >
        <Text style={styles.icon}>📅</Text>
        <Text style={[styles.value, !props.value && styles.placeholder]}>
          {props.value ? fieldDateLabel(props.value, today) : t('Escolher data')}
        </Text>
      </Pressable>
      <Sheet visible={open} title={t('Escolher data')} onClose={() => setOpen(false)}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
          {quickDates(today).map(q => (
            <Pressable key={q.label} style={styles.chip} onPress={() => pick(q.date)} accessibilityRole="button">
              <Text style={styles.chipText}>{q.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={styles.monthNav}>
          <Pressable onPress={() => setCursor(addMonths(cursor, -1))} accessibilityLabel={t('Mês anterior')} style={styles.navBtn}>
            <Text style={styles.navText}>‹</Text>
          </Pressable>
          <Text style={styles.monthTitle}>{monthTitle(cursor)}</Text>
          <Pressable onPress={() => setCursor(addMonths(cursor, 1))} accessibilityLabel={t('Próximo mês')} style={styles.navBtn}>
            <Text style={styles.navText}>›</Text>
          </Pressable>
        </View>
        <MonthGrid cursor={cursor} selected={props.value} today={today} onSelect={pick} />
      </Sheet>
    </>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, m) => String(m).padStart(2, '0'));

/** Optional time. "Dia inteiro" (no time) is the default, like an all-day event. */
export function TimeField(props: {
  value: string | null;
  onChange: (time: string | null) => void;
  highlight?: boolean;
  /** Where "Dia inteiro" is a switch of its own, the picker does not offer it. */
  timeOnly?: boolean;
  /** Read aloud before the value ("Hora de início"). */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState<string | null>(null);
  const current = isTime(props.value) ? props.value : null;
  const close = () => {
    setOpen(false);
    setHour(null);
  };
  return (
    <>
      <Pressable
        style={[styles.field, props.highlight && styles.highlight]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${props.label ?? t('Hora')}: ${current ?? t('dia inteiro')}`}
      >
        <Text style={styles.icon}>🕒</Text>
        <Text style={styles.value}>{current ?? t('Dia inteiro')}</Text>
      </Pressable>
      <Sheet visible={open} title={hour ? t('Minutos ({0}h)', hour) : t('Escolher hora')} onClose={close}>
        {hour === null ? (
          <>
            {props.timeOnly ? null : (
            <Pressable
              style={[styles.allDay, !current && styles.chipActive]}
              onPress={() => {
                props.onChange(null);
                close();
              }}
              accessibilityRole="button"
            >
              <Text style={styles.chipText}>{t('Dia inteiro (sem hora)')}</Text>
            </Pressable>
            )}
            <View style={styles.grid}>
              {HOURS.map(h => (
                <Pressable
                  key={h}
                  style={[styles.hour, current?.startsWith(h) && styles.chipActive]}
                  onPress={() => setHour(h)}
                  accessibilityRole="button"
                  accessibilityLabel={t('{0} horas', h)}
                >
                  <Text style={styles.chipText}>{h}h</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : (
          <ScrollView style={styles.minutes} contentContainerStyle={styles.grid}>
            {MINUTES.map(m => (
              <Pressable
                key={m}
                style={[styles.minute, current === `${hour}:${m}` && styles.chipActive]}
                onPress={() => {
                  props.onChange(`${hour}:${m}`);
                  close();
                }}
                accessibilityRole="button"
              >
                <Text style={styles.chipText}>{`${hour}:${m}`}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.background, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, borderWidth: 1, borderColor: colors.border },
  highlight: { borderColor: colors.doubtBorder, backgroundColor: colors.doubtBackground },
  icon: { fontSize: 18, marginRight: 10 },
  value: { color: colors.text, fontSize: 16, fontWeight: '600', flexShrink: 1 },
  placeholder: { color: colors.textMuted, fontWeight: '400' },
  chip: { backgroundColor: colors.surfaceRaised, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  chipActive: { backgroundColor: colors.primarySoft },
  chipText: { color: colors.text, fontWeight: '600' },
  monthNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navBtn: { paddingHorizontal: 16, paddingVertical: 4 },
  navText: { color: colors.text, fontSize: 26 },
  monthTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  allDay: { backgroundColor: colors.surfaceRaised, borderRadius: 12, padding: 14, alignItems: 'center', marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hour: { width: '14.5%', backgroundColor: colors.surfaceRaised, borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  minute: { width: '22.5%', backgroundColor: colors.surfaceRaised, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  minutes: { maxHeight: 360 },
});
