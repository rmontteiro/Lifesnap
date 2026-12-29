import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WEEKDAY_INITIALS, fromDateIso, monthMatrix, toDateIso } from '../agenda/agendaLogic';
import { colors } from './theme';
import { t } from '../i18n';

/**
 * Month in a grid, Sunday first, like Google Calendar's month view. Days with items show up to
 * three coloured dots; the selected day is filled and today is outlined.
 */
export function MonthGrid(props: {
  cursor: Date;
  selected?: string | null;
  today?: Date;
  dots?: Record<string, string[]>;
  onSelect: (iso: string) => void;
}) {
  const todayIso = toDateIso(props.today ?? new Date());
  return (
    <View accessibilityRole="none">
      <View style={styles.row}>
        {WEEKDAY_INITIALS.map((d, i) => (
          <Text key={i} style={styles.weekday}>{d}</Text>
        ))}
      </View>
      {monthMatrix(props.cursor).map((week, wi) => (
        <View key={wi} style={styles.row}>
          {week.map((iso, di) => {
            if (!iso) return <View key={di} style={styles.cell} />;
            const selected = iso === props.selected;
            const dots = props.dots?.[iso] ?? [];
            return (
              <Pressable
                key={iso}
                style={styles.cell}
                onPress={() => props.onSelect(iso)}
                accessibilityRole="button"
                accessibilityLabel={t('Dia {0}{1}', fromDateIso(iso).getDate(), dots.length ? t(', {0} item(ns)', dots.length) : '')}
                accessibilityState={{ selected }}
              >
                <View style={[styles.day, iso === todayIso && styles.today, selected && styles.selected]}>
                  <Text style={[styles.dayText, selected && styles.selectedText]}>{fromDateIso(iso).getDate()}</Text>
                </View>
                <View style={styles.dots}>
                  {dots.slice(0, 3).map((c, i) => (
                    <View key={i} style={[styles.dot, { backgroundColor: c }]} />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', color: colors.textMuted, fontSize: 12, fontWeight: '600', paddingVertical: 6 },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 2, minHeight: 48 },
  day: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1.5, borderColor: colors.primary },
  selected: { backgroundColor: colors.primarySoft },
  dayText: { color: colors.text, fontSize: 15 },
  selectedText: { fontWeight: '800' },
  dots: { flexDirection: 'row', gap: 3, height: 6, marginTop: 2 },
  dot: { width: 5, height: 5, borderRadius: 3 },
});
