import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { originalSchedule, rescheduleProblem, rescheduleStart } from '../agenda/reschedule';
import { categoryLabel, formatAmount, locationLabel } from '../agenda/agendaLogic';
import { isBusy, scheduleLabel } from '../agenda/schedule';
import { api } from '../api';
import { familyProblem } from '../family/familyMessages';
import { FamilyActivity } from '../family/FamilyActivity';
import { eventFromRecord, getAnyRecord, isShared, onFamilyChanged, readFamilyState, type FamilyState } from '../family/familyStore';
import { syncFamily } from '../family/familySync';
import { can } from '../family/roles';
import { deleteLocalRecord, rescheduleRecord, setRecordDone, type LocalRecord } from '../records/localRecords';
import { REMINDER_OPTIONS, reminderTimes } from '../reminders/reminderLogic';
import { recordsChanged } from '../sync/recordsChanged';
import { DateField, TimeField } from '../ui/DateTimeFields';
import { LinkedText, linkPieces } from '../ui/LinkedText';
import { colors, eventColor } from '../ui/theme';

const SOURCE_LABELS: Record<LocalRecord['source'], string> = {
  photo: 'Foto',
  audio: 'Áudio',
  document: 'Arquivo',
  text: 'Texto',
  manual: 'Preenchido à mão',
  family: 'Compartilhado pela família',
};

/** One record: everything about it, its notes, and the actions Feito, Reagendar, Editar and Excluir (which can be undone). */
export default function DetailScreen({ route, navigation }: any) {
  const id: string = route?.params?.id;
  const [record, setRecord] = useState<LocalRecord | null | undefined>(undefined);
  const [family, setFamily] = useState<FamilyState | null>(null);
  const [busy, setBusy] = useState(false);
  /** New day and time being chosen; null when not rescheduling. */
  const [moving, setMoving] = useState<{ date: string; time: string | null } | null>(null);

  const load = useCallback(() => {
    readFamilyState().then(setFamily).catch(() => setFamily(null));
    getAnyRecord(id).then(setRecord).catch(() => setRecord(null));
  }, [id]);

  useEffect(() => {
    load();
    return navigation?.addListener?.('focus', load);
  }, [navigation, load]);

  useEffect(() => onFamilyChanged(load), [load]);

  if (record === undefined) {
    return <ActivityIndicator style={{ marginTop: 48 }} color={colors.primary} />;
  }
  if (record === null) {
    return (
      <View style={styles.safe}>
        <Text style={styles.missing}>Este registro não está mais na agenda.</Text>
      </View>
    );
  }

  /** Shared by someone else: it lives on the server, so changing it needs the internet. */
  const fromFamily = record.source === 'family';
  const nameOf = (uid?: string | null) => (uid && uid === family?.uid ? 'Você' : family?.info?.members.find((m) => m.uid === uid)?.displayName ?? null);
  const inFamily = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    try {
      await action();
      // The change is already saved; if this fails, the next sync shows it.
      await syncFamily().catch(() => undefined);
      return true;
    } catch (e) {
      Alert.alert('Não foi possível alterar', familyProblem(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggleDone = async () => {
    if (fromFamily) {
      await inFamily(() => api.updateFamilyEvent(record.id, { done: !record.done }));
      return;
    }
    const updated = await setRecordDone(record.id, !record.done);
    if (updated) setRecord(updated);
    recordsChanged();
  };

  const problem = moving ? rescheduleProblem(record, moving.date, moving.time, new Date()) : null;
  const confirmMove = async () => {
    if (!moving || problem) return;
    if (fromFamily) {
      if (await inFamily(() => api.updateFamilyEvent(record.id, { dueDate: moving.date, dueTime: moving.time }))) setMoving(null);
      return;
    }
    const updated = await rescheduleRecord(record.id, moving.date, moving.time);
    if (updated) setRecord(updated);
    setMoving(null);
    recordsChanged();
  };

  const remove = async () => {
    await deleteLocalRecord(record.id);
    recordsChanged();
    // pop: go back to the existing Main instead of stacking another one on top of this screen.
    navigation.navigate('Main', { undo: record }, { pop: true });
  };

  const takeOut = () =>
    Alert.alert('Tirar da família?', 'O compromisso sai da agenda de todos. Quem o registrou continua com ele no próprio celular.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Tirar',
        style: 'destructive',
        onPress: async () => {
          if (await inFamily(() => api.deleteFamilyEvent(record.id))) navigation.navigate('Main', {}, { pop: true });
        },
      },
    ]);

  const sent = family?.pushed[record.id];
  const familyLabel = fromFamily
    ? `Compartilhado por ${nameOf(record.sharedBy) ?? 'alguém da família'}`
    : isShared(record, family)
      ? sent?.hash === JSON.stringify(eventFromRecord(record))
        ? 'Compartilhado com a família'
        : !can(family?.info?.role, 'edit')
          ? 'Seu papel não permite enviar mudanças à família'
          : 'Será compartilhado assim que houver conexão'
      : null;
  const canTakeOut = fromFamily && (can(family?.info?.role, 'manage') || record.sharedBy === family?.uid);

  /** Someone else's item can only be changed by who edits; my own records are always mine to change. */
  const canEdit = !fromFamily || can(family?.info?.role, 'edit');
  const eventId = fromFamily ? record.id : isShared(record, family) && sent && sent.rev > 0 ? `${family?.uid}-${record.id}` : null;

  const pad = (n: number) => String(n).padStart(2, '0');
  const upcoming = reminderTimes(record, new Date()).map((d) => `${d.toLocaleDateString('pt-BR')} às ${pad(d.getHours())}:${pad(d.getMinutes())}`);
  const reminderLabel = (record.alerts ? record.alerts.length === 0 : record.reminder === 'none')
    ? 'Sem lembrete'
    : upcoming.length > 0
      ? upcoming.join('\n')
      : record.alerts
        ? 'Já passou'
        : `${REMINDER_OPTIONS.find((o) => o.value === (record.reminder ?? 'default'))?.label ?? 'Padrão'} (já passou)`;

  /** The meeting link typed, or else the first one written in "Informações complementares". */
  const meeting = linkPieces(record.link ?? record.additionalInfo ?? '').find((p) => p.url)?.url ?? null;
  const join = () => {
    if (meeting) Linking.openURL(meeting).catch(() => Alert.alert('Não foi possível abrir o link', 'Copie o link e abra no navegador.'));
  };

  const notes = record.notes ?? [];
  const rows: Array<[string, string | null]> = [
    ['Quando', scheduleLabel(record, new Date())],
    ['Data original', originalSchedule(record)],
    ['Local', locationLabel(record.location)],
    ['O que fazer', record.action],
    ['Valor', formatAmount(record.amountMinor, record.currency)],
    ['Categoria', categoryLabel(record.category)],
    ['Pessoa citada', record.assigneeHint],
    ['Responsável', family?.info ? nameOf(record.assigneeUid) : null],
    ['Família', familyLabel],
    ['Link da reunião', record.link ?? null],
    ['Na agenda', fromFamily ? null : isBusy(record) ? 'Ocupado' : 'Disponível'],
    ['Informações complementares', record.additionalInfo ?? null],
    ['Lembrete', record.done ? 'Sem lembrete (feito)' : reminderLabel],
    ['Registrado por', fromFamily ? null : SOURCE_LABELS[record.source] ?? record.source],
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <View style={styles.titleRow}>
          <View style={[styles.colorSquare, { backgroundColor: eventColor(record) }]} />
          <Text style={[styles.title, record.done && styles.done]}>{record.title}</Text>
        </View>
        {record.done ? <Text style={styles.doneBadge}>✓ Feito</Text> : null}
        {meeting ? (
          <Pressable style={styles.join} onPress={join} accessibilityRole="button">
            <Text style={styles.actionText}>Entrar na reunião</Text>
          </Pressable>
        ) : null}
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <View key={k} style={styles.row}>
            <Text style={styles.rowLabel}>{k}</Text>
            {v === record.additionalInfo || v === record.link ? <LinkedText text={v} style={styles.rowValue} /> : <Text style={styles.rowValue}>{v}</Text>}
          </View>
        ))}

        {fromFamily ? null : (
          <>
            <Text style={styles.section}>Observações</Text>
            {notes.length === 0 ? <Text style={styles.notesHint}>Anote algo que aconteceu ou que precisa acontecer.</Text> : null}
            {notes.map((n) => (
              <Pressable
                key={n.id}
                style={styles.note}
                onPress={() => navigation.navigate('Note', { recordId: record.id, noteId: n.id })}
                accessibilityRole="button"
                accessibilityHint="Abre a observação para alterar ou excluir"
              >
                <Text style={styles.noteText}>{n.text}</Text>
                <Text style={styles.noteDate}>{`${new Date(n.createdAt).toLocaleDateString('pt-BR')}${n.updatedAt ? ' · alterada' : ''}`}</Text>
              </Pressable>
            ))}
            <Pressable style={styles.addNote} onPress={() => navigation.navigate('Note', { recordId: record.id })} accessibilityRole="button">
              <Text style={styles.addNoteText}>+ Adicionar observação</Text>
            </Pressable>
          </>
        )}
        {eventId && family ? <FamilyActivity eventId={eventId} family={family} busy={busy} run={inFamily} /> : null}
      </ScrollView>
      {moving ? (
        <View style={styles.actions}>
          <Text style={styles.moveTitle}>Reagendar para</Text>
          <View style={styles.actionRow}>
            <View style={{ flex: 3 }}>
              <DateField value={moving.date} onChange={(date) => setMoving({ ...moving, date })} />
            </View>
            <View style={{ flex: 2 }}>
              <TimeField value={moving.time} onChange={(time) => setMoving({ ...moving, time })} />
            </View>
          </View>
          {problem ? <Text style={styles.moveHint}>{problem}</Text> : null}
          <View style={styles.actionRow}>
            <Action label="Cancelar" onPress={() => setMoving(null)} />
            <Action label="Confirmar" onPress={confirmMove} primary disabled={!!problem || busy} />
          </View>
        </View>
      ) : canEdit || canTakeOut ? (
        <View style={styles.actions}>
          {canEdit ? (
            <View style={styles.actionRow}>
              <Action label={record.done ? 'Desfazer feito' : record.category === 'bill' ? 'Marcar como pago' : 'Marcar como feito'} onPress={toggleDone} primary disabled={busy} />
              {record.done ? null : <Action label="Reagendar" onPress={() => setMoving(rescheduleStart(record, new Date()))} />}
            </View>
          ) : null}
          {fromFamily ? (
            <View style={styles.actionRow}>
              {canEdit ? <Action label="Editar" onPress={() => navigation.navigate('Review', { editId: record.id })} /> : null}
              {canTakeOut ? <Action label="Tirar da família" onPress={takeOut} danger disabled={busy} /> : null}
            </View>
          ) : (
            <View style={styles.actionRow}>
              <Action label="Editar" onPress={() => navigation.navigate('Review', { editId: record.id })} />
              <Action label="Excluir" onPress={remove} danger />
            </View>
          )}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function Action({ label, onPress, primary, danger, disabled }: { label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      style={[styles.action, primary && styles.primary, danger && styles.danger, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
    >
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
  join: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  doneBadge: { color: colors.success, fontWeight: '700', marginBottom: 8 },
  row: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.surface },
  rowLabel: { color: colors.textMuted, fontSize: 12 },
  rowValue: { color: colors.text, fontSize: 16, marginTop: 2 },
  section: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 24, marginBottom: 8 },
  notesHint: { color: colors.textMuted, lineHeight: 20 },
  note: { backgroundColor: colors.surface, borderRadius: 12, padding: 12, marginBottom: 8 },
  noteText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  noteDate: { color: colors.textMuted, fontSize: 12, marginTop: 6 },
  addNote: { minHeight: 48, justifyContent: 'center' },
  addNoteText: { color: colors.link, fontWeight: '700' },
  moveTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  moveHint: { color: colors.textMuted, fontSize: 13 },
  // In the normal flow, not position absolute: absolute children ignore the SafeAreaView padding and end up behind the navigation bar.
  actions: { gap: 8, padding: 16, backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.border },
  actionRow: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  primary: { backgroundColor: colors.primary, flex: 1.4 },
  danger: { backgroundColor: '#3a1a1f' },
  actionText: { color: colors.text, fontWeight: '700', textAlign: 'center' },
});
