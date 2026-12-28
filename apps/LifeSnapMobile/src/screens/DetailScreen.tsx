import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { categoryLabel, formatAmount, isTime, locationLabel, shortDateLabel } from '../agenda/agendaLogic';
import { deleteLocalRecord, getLocalRecord, setRecordDone, type LocalRecord } from '../records/localRecords';
import { REMINDER_OPTIONS, reminderTime } from '../reminders/reminderLogic';
import { recordsChanged } from '../sync/recordsChanged';
import { categoryColor, colors } from '../ui/theme';

const SOURCE_LABELS: Record<LocalRecord['source'], string> = {
  photo: 'Foto',
  audio: 'Áudio',
  document: 'Arquivo',
  text: 'Texto',
  manual: 'Preenchido à mão',
};

/** One record: everything about it, with Editar, Feito and Excluir (which can be undone). */
export default function DetailScreen({ route, navigation }: any) {
  const id: string = route?.params?.id;
  const [record, setRecord] = useState<LocalRecord | null | undefined>(undefined);

  const load = useCallback(() => {
    getLocalRecord(id).then(setRecord).catch(() => setRecord(null));
  }, [id]);

  useEffect(() => {
    load();
    return navigation?.addListener?.('focus', load);
  }, [navigation, load]);

  if (record === undefined) {
    return <ActivityIndicator style={{ marginTop: 48 }} color={colors.primary} />;
  }
  if (record === null) {
    return (
      <View style={styles.safe}>
        <Text style={styles.missing}>Este registro não está mais no celular.</Text>
      </View>
    );
  }

  const toggleDone = async () => {
    const updated = await setRecordDone(record.id, !record.done);
    if (updated) setRecord(updated);
    recordsChanged();
  };

  const remove = async () => {
    await deleteLocalRecord(record.id);
    recordsChanged();
    // pop: go back to the existing Main instead of stacking another one on top of this screen.
    navigation.navigate('Main', { undo: record }, { pop: true });
  };

  const when = reminderTime(record, new Date());
  const reminderLabel = record.reminder === 'none'
    ? 'Sem lembrete'
    : when
      ? `${when.toLocaleDateString('pt-BR')} às ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
      : `${REMINDER_OPTIONS.find((o) => o.value === (record.reminder ?? 'default'))?.label ?? 'Padrão'} (já passou)`;

  const rows: Array<[string, string | null]> = [
    ['Quando', `${shortDateLabel(record.dueDate, new Date())}${isTime(record.dueTime) ? ` às ${record.dueTime}` : ' · dia inteiro'}`],
    ['Local', locationLabel(record.location)],
    ['O que fazer', record.action],
    ['Valor', formatAmount(record.amountMinor, record.currency)],
    ['Categoria', categoryLabel(record.category)],
    ['Pessoa citada', record.assigneeHint],
    ['Lembrete', record.done ? 'Sem lembrete (feito)' : reminderLabel],
    ['Registrado por', SOURCE_LABELS[record.source] ?? record.source],
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
        <View style={styles.titleRow}>
          <View style={[styles.colorSquare, { backgroundColor: categoryColor(record.category) }]} />
          <Text style={[styles.title, record.done && styles.done]}>{record.title}</Text>
        </View>
        {record.done ? <Text style={styles.doneBadge}>✓ Feito</Text> : null}
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <View key={k} style={styles.row}>
            <Text style={styles.rowLabel}>{k}</Text>
            <Text style={styles.rowValue}>{v}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={styles.actions}>
        <Action label="Editar" onPress={() => navigation.navigate('Review', { editId: record.id })} />
        <Action label={record.done ? 'Desfazer feito' : record.category === 'bill' ? 'Marcar como pago' : 'Marcar como feito'} onPress={toggleDone} primary />
        <Action label="Excluir" onPress={remove} danger />
      </View>
    </SafeAreaView>
  );
}

function Action({ label, onPress, primary, danger }: { label: string; onPress: () => void; primary?: boolean; danger?: boolean }) {
  return (
    <Pressable style={[styles.action, primary && styles.primary, danger && styles.danger]} onPress={onPress} accessibilityRole="button">
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  missing: { color: colors.textMuted, margin: 24 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  colorSquare: { width: 16, height: 16, borderRadius: 4 },
  title: { color: colors.text, fontSize: 22, fontWeight: '800', flex: 1 },
  done: { textDecorationLine: 'line-through', color: colors.textMuted },
  doneBadge: { color: colors.success, fontWeight: '700', marginBottom: 8 },
  row: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.surface },
  rowLabel: { color: colors.textMuted, fontSize: 12 },
  rowValue: { color: colors.text, fontSize: 16, marginTop: 2 },
  // In the normal flow, not position absolute: absolute children ignore the SafeAreaView padding and end up behind the navigation bar.
  actions: { flexDirection: 'row', gap: 8, padding: 16, backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.border },
  action: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  primary: { backgroundColor: colors.primary, flex: 1.4 },
  danger: { backgroundColor: '#3a1a1f' },
  actionText: { color: colors.text, fontWeight: '700', textAlign: 'center' },
});
