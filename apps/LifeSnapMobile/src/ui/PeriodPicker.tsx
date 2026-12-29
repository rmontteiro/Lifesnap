import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { addDays, toDateIso } from '../agenda/agendaLogic';
import { momentOf } from '../agenda/schedule';
import type { ViewPeriod } from '../api';
import { DateField, TimeField } from './DateTimeFields';
import { colors } from './theme';
import { t } from '../i18n';

export interface PeriodDraft {
  mode: 'always' | 'days' | 'hours';
  fromDate: string;
  toDate: string;
  fromTime: string;
  toTime: string;
}

export function usePeriodDraft() {
  return useState<PeriodDraft>(() => ({
    mode: 'days', fromDate: toDateIso(new Date()), toDate: toDateIso(addDays(new Date(), 7)), fromTime: '08:00', toTime: '18:00',
  }));
}

/** The period as moments; null when it does not end after it starts, or already ended. */
export function periodOf(d: PeriodDraft, now = new Date()): ViewPeriod | null {
  if (d.mode === 'always') return { from: null, to: null };
  const from = momentOf(d.fromDate, d.mode === 'days' ? '00:00' : d.fromTime).getTime();
  const to = d.mode === 'days' ? momentOf(toDateIso(addDays(momentOf(d.toDate, null), 1)), '00:00').getTime() : momentOf(d.toDate, d.toTime).getTime();
  return to > from && to > now.getTime() ? { from, to } : null;
}

/** "Sem prazo", a window of days or a window of hours. */
export function PeriodPicker({ value, onChange }: { value: PeriodDraft; onChange: (value: PeriodDraft) => void }) {
  const change = (part: Partial<PeriodDraft>) => onChange({ ...value, ...part });
  const chip = (mode: PeriodDraft['mode'], label: string) => (
    <Pressable
      style={[styles.chip, value.mode === mode && styles.chosen]}
      onPress={() => change({ mode })}
      accessibilityRole="button"
      accessibilityState={{ selected: value.mode === mode }}
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View>
      <View style={styles.chips}>
        {chip('always', t('Sem prazo'))}
        {chip('days', t('Por dias'))}
        {chip('hours', t('Por horas'))}
      </View>
      {value.mode === 'always' ? (
        <Text style={styles.note}>{t('Vale até você encerrar. Mostra o que vem nos próximos 6 meses.')}</Text>
      ) : (
        <>
          <View style={styles.row}>
            <View style={styles.half}><DateField label={t('Primeiro dia')} value={value.fromDate} onChange={(fromDate) => change({ fromDate })} /></View>
            {value.mode === 'hours' ? (
              <View style={styles.half}><TimeField label={t('Hora inicial')} value={value.fromTime} onChange={(t) => change({ fromTime: t ?? '00:00' })} /></View>
            ) : null}
          </View>
          <View style={styles.row}>
            <View style={styles.half}><DateField label={t('Último dia')} value={value.toDate} onChange={(toDate) => change({ toDate })} /></View>
            {value.mode === 'hours' ? (
              <View style={styles.half}><TimeField label={t('Hora final')} value={value.toTime} onChange={(t) => change({ toTime: t ?? '23:59' })} /></View>
            ) : null}
          </View>
          <Text style={styles.note}>{t('A pessoa vê só o que está neste período, e o acesso acaba quando ele termina.')}</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  chip: { backgroundColor: colors.background, borderRadius: 18, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
  chosen: { backgroundColor: colors.primarySoft },
  text: { color: colors.text, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  note: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 6 },
});
