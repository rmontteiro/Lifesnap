import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { isTime } from '../agenda/agendaLogic';
import { DEFAULT_MINUTES, ZONES, addMinutes, endOf, kindOf, movedEnd, zoneLabel, type ScheduleFields as Schedule } from '../agenda/schedule';
import { DateField, TimeField } from './DateTimeFields';
import { Sheet } from './Sheet';
import { colors } from './theme';
import { t } from '../i18n';

export type Doubtful = 'dueDate' | 'dueTime' | 'endDate' | 'endTime';

/**
 * Início, fim, "Dia inteiro", "Evento instantâneo" and the zones, like Google Calendar.
 * `onChange` receives the whole new schedule and which parts the person touched.
 */
export function ScheduleEditor(props: {
  value: Schedule;
  onChange: (next: Schedule, touched: Doubtful[]) => void;
  doubt: (field: Doubtful) => boolean;
  now?: Date;
}) {
  const { value, onChange } = props;
  const kind = kindOf(value);
  const end = endOf(value);
  const [zoneFor, setZoneFor] = useState<'startZone' | 'endZone' | null>(null);
  const hasDate = !!value.dueDate;

  const setStart = (date: string, time: string | null, touched: Doubtful[]) => {
    // The end follows the start, keeping the duration; an instant stays an instant.
    const moved = hasDate ? movedEnd(value, date, time) : { endDate: value.endDate ?? null, endTime: value.endTime ?? null };
    onChange({ ...value, dueDate: date, dueTime: time, ...moved }, touched);
  };
  const withEnd = (date: string, time: string) => {
    const later = addMinutes(date, time, DEFAULT_MINUTES);
    return { endDate: later.date, endTime: later.time };
  };
  const toggleAllDay = (on: boolean) => {
    if (on) {
      onChange({ ...value, dueTime: null, endDate: null, endTime: null, startZone: null, endZone: null }, ['dueTime', 'endDate', 'endTime']);
      return;
    }
    const now = props.now ?? new Date();
    const time = `${String((now.getHours() + 1) % 24).padStart(2, '0')}:00`;
    const later = hasDate ? withEnd(value.dueDate, time) : { endDate: null, endTime: addMinutes('2000-01-01', time, DEFAULT_MINUTES).time };
    onChange({ ...value, dueTime: time, ...later }, ['dueTime', 'endDate', 'endTime']);
  };
  const toggleInstant = (on: boolean) => {
    const time = isTime(value.dueTime) ? value.dueTime : '09:00';
    const later = on ? { endDate: null, endTime: null } : hasDate ? withEnd(value.dueDate, time) : { endDate: null, endTime: addMinutes('2000-01-01', time, DEFAULT_MINUTES).time };
    onChange({ ...value, dueTime: time, endZone: on ? value.startZone : value.endZone, ...later }, ['dueTime', 'endDate', 'endTime']);
  };

  const row = (name: string, start: boolean) => {
    const dateKey: Doubtful = start ? 'dueDate' : 'endDate';
    const timeKey: Doubtful = start ? 'dueTime' : 'endTime';
    return (
      <View style={styles.row}>
        <Text style={styles.side}>{name}</Text>
        <View style={{ flex: 3 }}>
          <DateField
            label={start ? t('Data') : t('Data do fim')}
            value={start ? value.dueDate || null : hasDate ? end.date : null}
            onChange={(date) =>
              start
                ? setStart(date, value.dueTime ?? null, ['dueDate'])
                : onChange({ ...value, endDate: date, endTime: kind === 'allDay' ? null : end.time }, ['endDate'])
            }
            highlight={props.doubt(dateKey)}
          />
        </View>
        {kind === 'allDay' ? null : (
          <View style={{ flex: 2 }}>
            <TimeField
              timeOnly
              label={start ? t('Hora de início') : t('Hora do fim')}
              value={start ? value.dueTime ?? null : hasDate ? end.time : value.endTime ?? null}
              onChange={(time) =>
                start
                  ? setStart(value.dueDate, time, ['dueTime'])
                  : onChange({ ...value, endDate: hasDate ? end.date : null, endTime: time }, ['endTime'])
              }
              highlight={props.doubt(timeKey)}
            />
          </View>
        )}
      </View>
    );
  };

  const toggle = (label: string, help: string | null, on: boolean, onToggle: (v: boolean) => void) => (
    <View style={styles.toggle}>
      <View style={{ flex: 1 }}>
        <Text style={styles.toggleText}>{label}</Text>
        {help ? <Text style={styles.help}>{help}</Text> : null}
      </View>
      <Switch value={on} onValueChange={onToggle} accessibilityLabel={label} />
    </View>
  );

  return (
    <View>
      {row(t('Início'), true)}
      {kind === 'instant' ? <Text style={styles.sameMinute}>{t('Termina no mesmo minuto: {0}', value.dueTime)}</Text> : row(t('Fim'), false)}
      {toggle(t('Dia inteiro'), null, kind === 'allDay', toggleAllDay)}
      {toggle(t('Evento instantâneo'), t('Começa e termina no mesmo minuto'), kind === 'instant', toggleInstant)}
      {kind === 'allDay' ? null : (
        <View style={styles.zones}>
          {(['startZone', 'endZone'] as const)
            .filter((key) => key === 'startZone' || kind === 'timed')
            .map((key) => (
              <Pressable key={key} style={styles.zone} onPress={() => setZoneFor(key)} accessibilityRole="button">
                <Text style={styles.link}>{`${key === 'startZone' ? t('Fuso do início') : t('Fuso do fim')}: ${zoneLabel(value[key]) ?? t('deste celular')}`}</Text>
              </Pressable>
            ))}
        </View>
      )}
      <Sheet visible={zoneFor !== null} title={t('Fuso horário')} onClose={() => setZoneFor(null)}>
        <ScrollView style={{ maxHeight: 420 }}>
          {[{ value: '', label: t('Deste celular') }, ...ZONES].map((z) => (
            <Pressable
              key={z.value || 'local'}
              style={styles.option}
              accessibilityRole="button"
              onPress={() => {
                if (!zoneFor) return;
                const zone = z.value || null;
                // Choosing the zone of the start also sets the end; the end can then differ.
                onChange(zoneFor === 'startZone' ? { ...value, startZone: zone, endZone: zone } : { ...value, endZone: zone }, []);
                setZoneFor(null);
              }}
            >
              <Text style={styles.toggleText}>{z.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  side: { color: colors.textMuted, width: 42 },
  sameMinute: { color: colors.textMuted, fontSize: 13, marginLeft: 50, marginBottom: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  toggleText: { color: colors.text, fontSize: 16 },
  help: { color: colors.textMuted, fontSize: 12 },
  zones: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  zone: { minHeight: 44, justifyContent: 'center' },
  link: { color: colors.link, fontWeight: '700' },
  option: { minHeight: 48, justifyContent: 'center' },
});
