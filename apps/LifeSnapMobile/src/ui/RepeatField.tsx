import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MAX_COUNT, MAX_INTERVAL, formatRule, parseRule, type Frequency, type RepeatRule } from '@lifesnap/shared';
import { addMonths, formatDateBr, fromDateIso, isDateIso, toDateIso, WEEKDAY_INITIALS } from '../agenda/agendaLogic';
import { describeRule, nextDates, repeatChoices } from '../agenda/repeatLabels';
import { DateField } from './DateTimeFields';
import { Sheet } from './Sheet';
import { colors } from './theme';

const UNITS: Array<{ value: Frequency; label: string }> = [
  { value: 'DAILY', label: 'dias' },
  { value: 'WEEKLY', label: 'semanas' },
  { value: 'MONTHLY', label: 'meses' },
  { value: 'YEARLY', label: 'anos' },
];
const DAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const number = (text: string, max: number) => Math.min(max, Number(text.replace(/\D/g, '')) || 0);

/** "Não se repete ▾": the ready choices for that date, or "Personalizar…". */
export function RepeatField(props: { date: string; value: string | null; onChange: (repeat: string | null) => void; highlight?: boolean }) {
  const [open, setOpen] = useState(false);
  /** The rule being built in "Personalizar"; null while the ready choices are shown. */
  const [custom, setCustom] = useState<RepeatRule | null>(null);
  const ready = isDateIso(props.date);
  const close = () => {
    setOpen(false);
    setCustom(null);
  };
  const pick = (value: string | null) => {
    props.onChange(value);
    close();
  };

  const startCustom = () =>
    setCustom(parseRule(props.value) ?? { freq: 'WEEKLY', interval: 1, byDay: [fromDateIso(props.date).getDay()] });
  const change = (part: Partial<RepeatRule>) => setCustom((rule) => (rule ? { ...rule, ...part } : rule));
  /** A number field left empty counts as 1 when the rule is used. */
  const finished = (rule: RepeatRule): RepeatRule => ({
    ...rule,
    interval: rule.interval || 1,
    count: rule.count === undefined ? undefined : rule.count || 1,
    byDay: rule.freq === 'WEEKLY' ? rule.byDay : undefined,
    nth: rule.freq === 'MONTHLY' ? rule.nth : undefined,
    monthDay: rule.freq === 'MONTHLY' ? rule.monthDay : undefined,
  });

  const option = (key: string, label: string, selected: boolean, onPress: () => void) => (
    <Pressable key={key} style={[styles.option, selected && styles.selected]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
  const chip = (label: string, selected: boolean, onPress: () => void, name?: string) => (
    <Pressable key={name ?? label} style={[styles.chip, selected && styles.selected]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={name ?? label}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <Pressable
        style={[styles.field, props.highlight && styles.highlight]}
        onPress={() => setOpen(true)}
        disabled={!ready}
        accessibilityRole="button"
        accessibilityLabel={`Repetição: ${ready ? describeRule(props.value, props.date) : 'escolha a data primeiro'}`}
      >
        <Text style={[styles.text, !ready && styles.muted]}>{`🔁  ${ready ? describeRule(props.value, props.date) : 'Não se repete'} ▾`}</Text>
      </Pressable>
      <Sheet visible={open} title={custom ? 'Personalizar' : 'Repetir'} onClose={close}>
        <ScrollView style={{ maxHeight: 480 }} keyboardShouldPersistTaps="handled">
          {!open || !ready ? null : !custom ? (
            <>
              {option('none', 'Não se repete', !props.value, () => pick(null))}
              {repeatChoices(props.date).map((c) => option(c.value, c.label, props.value === c.value, () => pick(c.value)))}
              {option('custom', 'Personalizar…', false, startCustom)}
            </>
          ) : (
            <>
              <Text style={styles.label}>Repetir a cada</Text>
              <TextInput
                style={styles.input}
                value={custom.interval ? String(custom.interval) : ''}
                onChangeText={(t) => change({ interval: number(t, MAX_INTERVAL) })}
                keyboardType="number-pad"
                accessibilityLabel="Intervalo"
              />
              <View style={styles.chips}>{UNITS.map((u) => chip(u.label, custom.freq === u.value, () => change({ freq: u.value })))}</View>

              {custom.freq === 'WEEKLY' ? (
                <>
                  <Text style={styles.label}>Nos dias</Text>
                  <View style={styles.chips}>
                    {WEEKDAY_INITIALS.map((initial, day) => {
                      const days = custom.byDay ?? [fromDateIso(props.date).getDay()];
                      const on = days.includes(day);
                      // At least one day stays chosen.
                      const next = on ? days.filter((d) => d !== day) : [...days, day].sort();
                      return chip(initial, on, () => change({ byDay: next.length ? next : days }), DAY_NAMES[day]);
                    })}
                  </View>
                </>
              ) : null}

              <Text style={styles.label}>Termina</Text>
              <View style={styles.chips}>
                {chip('Nunca', !custom.until && custom.count === undefined, () => change({ until: undefined, count: undefined }))}
                {chip('Em uma data', !!custom.until, () => change({ until: toDateIso(addMonths(fromDateIso(props.date), 3)), count: undefined }))}
                {chip('Após algumas vezes', custom.count !== undefined, () => change({ count: 10, until: undefined }))}
              </View>
              {custom.until ? (
                <DateField label="Última data" value={custom.until} onChange={(until) => change({ until: until < props.date ? props.date : until })} />
              ) : null}
              {custom.count !== undefined ? (
                <TextInput
                  style={styles.input}
                  value={custom.count ? String(custom.count) : ''}
                  onChangeText={(t) => change({ count: number(t, MAX_COUNT) })}
                  keyboardType="number-pad"
                  accessibilityLabel="Quantas vezes"
                />
              ) : null}

              <Text style={styles.label}>Primeiras datas</Text>
              <Text style={styles.muted}>{nextDates(formatRule(finished(custom)), props.date).map(formatDateBr).join(' · ')}</Text>
              <Pressable style={styles.use} onPress={() => pick(formatRule(finished(custom)))} accessibilityRole="button">
                <Text style={[styles.text, { color: colors.onPrimary }]}>Usar esta repetição</Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  field: { backgroundColor: colors.surface, borderRadius: 12, minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, marginTop: 8 },
  highlight: { borderColor: colors.doubtBorder, borderWidth: 1, backgroundColor: colors.doubtBackground },
  text: { color: colors.text, fontSize: 15, fontWeight: '600' },
  muted: { color: colors.textMuted, lineHeight: 20 },
  option: { minHeight: 48, justifyContent: 'center', borderRadius: 10, paddingHorizontal: 12 },
  selected: { backgroundColor: colors.primarySoft },
  label: { color: colors.textSoft, fontWeight: '700', marginTop: 16, marginBottom: 8 },
  input: { backgroundColor: colors.background, borderRadius: 10, color: colors.text, fontSize: 16, minHeight: 48, paddingHorizontal: 12, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  chip: { backgroundColor: colors.background, borderRadius: 18, paddingHorizontal: 13, minHeight: 40, minWidth: 40, alignItems: 'center', justifyContent: 'center' },
  use: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
});
