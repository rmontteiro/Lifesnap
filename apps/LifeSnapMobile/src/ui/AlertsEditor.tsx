import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ALERT_UNITS, MAX_ALERTS, type AlertUnit, type ReminderAlert } from '../reminders/reminderLogic';
import { colors } from './theme';
import { t } from '../i18n';

/** Up to five notifications, each "so long before": number and unit, like Google Calendar. */
export function AlertsEditor(props: { value: ReminderAlert[]; allDay: boolean; onChange: (alerts: ReminderAlert[]) => void }) {
  const units = ALERT_UNITS.filter((u) => !props.allDay || !u.needsTime);
  const set = (index: number, change: Partial<ReminderAlert>) =>
    props.onChange(props.value.map((a, i) => (i === index ? { ...a, ...change } : a)));
  const add = () => props.onChange([...props.value, props.allDay ? { amount: 1, unit: 'day', at: '09:00' } : { amount: 30, unit: 'min' }]);

  return (
    <View>
      {props.value.length === 0 ? <Text style={styles.none}>{t('Sem lembrete.')}</Text> : null}
      {props.value.map((alert, i) => (
        <View key={i} style={styles.card}>
          <View style={styles.row}>
            <TextInput
              style={styles.amount}
              value={String(alert.amount)}
              onChangeText={(t) => set(i, { amount: Math.min(999, Number(t.replace(/\D/g, '')) || 0) })}
              keyboardType="number-pad"
              selectTextOnFocus
              accessibilityLabel={t('Aviso {0}: quanto antes', i + 1)}
            />
            <Text style={styles.text}>
              {props.allDay ? t('antes, às {0}', alert.at ?? '09:00') : t('antes')}
            </Text>
            <Pressable style={styles.remove} onPress={() => props.onChange(props.value.filter((_, x) => x !== i))} accessibilityRole="button" accessibilityLabel={t('Remover aviso {0}', i + 1)}>
              <Text style={styles.removeText}>✕</Text>
            </Pressable>
          </View>
          <View style={styles.units}>
            {units.map((u) => (
              <Pressable
                key={u.value}
                style={[styles.chip, alert.unit === u.value && styles.chipActive]}
                onPress={() => set(i, { unit: u.value as AlertUnit })}
                accessibilityRole="button"
                accessibilityState={{ selected: alert.unit === u.value }}
                accessibilityLabel={t('Aviso {0}: {1}', i + 1, u.label)}
              >
                <Text style={styles.text}>{u.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      {props.value.length < MAX_ALERTS ? (
        <Pressable style={styles.add} onPress={add} accessibilityRole="button">
          <Text style={styles.link}>{t('+ Aviso')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  none: { color: colors.textMuted },
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: 10, marginBottom: 8, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  amount: { color: colors.text, backgroundColor: colors.background, borderRadius: 8, minWidth: 64, minHeight: 44, textAlign: 'center', fontSize: 16 },
  text: { color: colors.text, fontWeight: '600' },
  remove: { marginLeft: 'auto', minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  removeText: { color: colors.textMuted, fontSize: 18 },
  units: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: colors.background, borderRadius: 16, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' },
  chipActive: { backgroundColor: colors.primarySoft },
  add: { minHeight: 44, justifyContent: 'center' },
  link: { color: colors.link, fontWeight: '700' },
});
