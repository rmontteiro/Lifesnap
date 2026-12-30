import { formatBarcode } from '@lifesnap/shared';
import { CHECK_PAYEE, copyBarcode } from '../share/copyBarcode';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { originalSchedule, rescheduleProblem, rescheduleStart } from '../agenda/reschedule';
import { addDays, categoryLabel, formatAmount, locationLabel, toDateIso } from '../agenda/agendaLogic';
import { describeRule } from '../agenda/repeatLabels';
import { expandSeries, isBusy, occurrenceOf, scheduleLabel } from '../agenda/schedule';
import { api } from '../api';
import { familyProblem } from '../family/familyMessages';
import { FamilyActivity, Invitees } from '../family/FamilyActivity';
import { eventFromRecord, getAnyRecord, isShared, onFamilyChanged, readFamilyState, type FamilyState, sharesAvailability } from '../family/familyStore';
import { syncFamily } from '../family/familySync';
import { can } from '../family/roles';
import { deleteLocalRecord, endSeriesBefore, moveOccurrence, rescheduleRecord, setOccurrenceDone, setRecordDone, skipOccurrence, type LocalRecord } from '../records/localRecords';
import { REMINDER_OPTIONS, reminderTimes } from '../reminders/reminderLogic';
import { recordsChanged } from '../sync/recordsChanged';
import { DateField, TimeField } from '../ui/DateTimeFields';
import { Sheet } from '../ui/Sheet';
import { LinkedText, linkPieces } from '../ui/LinkedText';
import { Attachments } from '../ui/Attachments';
import { colors, eventColor } from '../ui/theme';
import { t, dateLocale } from '../i18n';

const SOURCE_LABELS: Record<LocalRecord['source'], string> = {
  photo: t('Foto'),
  audio: t('Áudio'),
  document: t('Arquivo'),
  text: t('Texto'),
  manual: t('Preenchido à mão'),
  family: t('Compartilhado pela família'),
};

/** One record: everything about it, its notes, and the actions Feito, Reagendar, Editar and Excluir (which can be undone). */
export default function DetailScreen({ route, navigation }: any) {
  const id: string = route?.params?.id;
  /** The saved record: for a repeating one, the whole series. */
  const [stored, setRecord] = useState<LocalRecord | null | undefined>(undefined);
  /** "Este evento, este e os seguintes, ou todos?" */
  const [asking, setAsking] = useState<'edit' | 'delete' | null>(null);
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

  if (stored === undefined) {
    return <ActivityIndicator style={{ marginTop: 48 }} color={colors.primary} />;
  }
  if (stored === null) {
    return (
      <View style={styles.safe}>
        <Text style={styles.missing}>{t('Este registro não está mais na agenda.')}</Text>
      </View>
    );
  }

  /** The date of the series being shown; without one, the next that is coming. */
  const today = new Date();
  const date: string | undefined = stored.repeat
    ? route?.params?.date ?? expandSeries([stored], toDateIso(today), toDateIso(addDays(today, 800)))[0]?.occurrence ?? stored.dueDate
    : undefined;
  const record = date ? occurrenceOf(stored, date) : stored;

  /** Shared by someone else: it lives on the server, so changing it needs the internet. */
  const fromFamily = record.source === 'family';
  const nameOf = (uid?: string | null) => (uid && uid === family?.uid ? t('Você') : family?.info?.members.find((m) => m.uid === uid)?.displayName ?? null);
  const inFamily = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    try {
      await action();
      // The change is already saved; if this fails, the next sync shows it.
      await syncFamily().catch(() => undefined);
      return true;
    } catch (e) {
      Alert.alert(t('Não foi possível alterar'), familyProblem(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggleDone = async () => {
    if (fromFamily) {
      const dates = stored.doneDates ?? [];
      const change = date
        ? { doneDates: record.done ? dates.filter((d) => d !== date) : [...dates, date] }
        : { done: !record.done };
      await inFamily(() => api.updateFamilyEvent(record.id, change));
      return;
    }
    const updated = date ? await setOccurrenceDone(record.id, date, !record.done) : await setRecordDone(record.id, !record.done);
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
    if (date) {
      // Only this date moves; it becomes a record of its own.
      const moved = await moveOccurrence(record, date, moving.date, moving.time);
      if (moved) navigation.setParams?.({ id: moved.id, date: undefined });
    } else {
      const updated = await rescheduleRecord(record.id, moving.date, moving.time);
      if (updated) setRecord(updated);
    }
    setMoving(null);
    recordsChanged();
  };

  const remove = async (scope: 'one' | 'following' | 'all' = 'all') => {
    if (date && scope === 'one') await skipOccurrence(record.id, date);
    else if (date && scope === 'following') await endSeriesBefore(record.id, date);
    else await deleteLocalRecord(record.id);
    recordsChanged();
    // pop: go back to the existing Main instead of stacking another one on top of this screen.
    // "Desfazer" puts the whole record back as it was.
    navigation.navigate('Main', { undo: stored }, { pop: true });
  };

  const edit = () => (date && !fromFamily ? setAsking('edit') : navigation.navigate('Review', { editId: record.id }));
  const choose = (scope: 'one' | 'following' | 'all') => {
    const what = asking;
    setAsking(null);
    if (what === 'delete') remove(scope);
    else navigation.navigate('Review', { editId: record.id, date, scope });
  };

  const takeOut = () =>
    Alert.alert(t('Tirar da família?'), t('O compromisso sai da agenda de todos. Quem o registrou continua com ele no próprio celular.'), [
      { text: t('Cancelar'), style: 'cancel' },
      {
        text: t('Tirar'),
        style: 'destructive',
        onPress: async () => {
          if (await inFamily(() => api.deleteFamilyEvent(record.id))) navigation.navigate('Main', {}, { pop: true });
        },
      },
    ]);

  const sent = family?.pushed[record.id];
  const familyLabel = fromFamily
    ? t('Compartilhado por {0}', nameOf(record.sharedBy) ?? t('alguém da família'))
    : isShared(record, family)
      ? sent?.hash === JSON.stringify(eventFromRecord(stored))
        ? t('Compartilhado com a família')
        : !can(family?.info?.role, 'edit')
          ? t('Seu papel não permite enviar mudanças à família')
          : t('Será compartilhado assim que houver conexão')
      : null;
  const canTakeOut = fromFamily && (can(family?.info?.role, 'manage') || record.sharedBy === family?.uid);

  /** Someone else's item can only be changed by who edits; my own records are always mine to change. */
  const canEdit = !fromFamily || can(family?.info?.role, 'edit');
  const eventId = fromFamily ? record.id : isShared(record, family) && sent && sent.rev > 0 ? `${family?.uid}-${record.id}` : null;

  const pad = (n: number) => String(n).padStart(2, '0');
  const upcoming = reminderTimes(record, new Date()).map((d) => t('{0} às {1}:{2}', d.toLocaleDateString(dateLocale()), pad(d.getHours()), pad(d.getMinutes())));
  const reminderLabel = (record.alerts ? record.alerts.length === 0 : record.reminder === 'none')
    ? t('Sem lembrete')
    : upcoming.length > 0
      ? upcoming.join('\n')
      : record.alerts
        ? t('Já passou')
        : t('{0} (já passou)', REMINDER_OPTIONS.find((o) => o.value === (record.reminder ?? 'default'))?.label ?? t('Padrão'));

  /** The meeting link typed, or else the first one written in "Informações complementares". */
  const meeting = linkPieces(record.link ?? record.additionalInfo ?? '').find((p) => p.url)?.url ?? null;
  const join = () => {
    if (meeting) Linking.openURL(meeting).catch(() => Alert.alert(t('Não foi possível abrir o link'), t('Copie o link e abra no navegador.')));
  };

  const notes = record.notes ?? [];
  const isBill = record.category === 'bill';
  const [dy, dm, dd] = record.dueDate.split('-').map(Number);
  const dueLong = new Date(dy, dm - 1, dd).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
  const late = !record.done && record.dueDate < toDateIso(today);
  const share = () =>
    Share.share({ message: [record.title, formatAmount(record.amountMinor, record.currency), scheduleLabel(record, new Date())].filter(Boolean).join(' · ') }).catch(() => undefined);
  const rows: Array<[string, string | null]> = [
    [t('Quando'), scheduleLabel(record, new Date())],
    [t('Repetição'), stored.repeat ? describeRule(stored.repeat, stored.dueDate) : null],
    [t('Data original'), originalSchedule(record)],
    [t('Local'), locationLabel(record.location)],
    [t('O que fazer'), record.action],
    [t('Valor'), isBill ? null : formatAmount(record.amountMinor, record.currency)],
    [t('Categoria'), categoryLabel(record.category)],
    [t('Pessoa citada'), record.assigneeHint],
    [t('Responsável'), family?.info ? nameOf(record.assigneeUid) : null],
    [t('Família'), familyLabel],
    [t('Link da reunião'), record.link ?? null],
    [t('Visibilidade'), !family?.info || fromFamily ? null : isShared(record, family) ? t('Detalhes') : record.visibility === 'private' || !sharesAvailability(family) ? t('Só eu') : t('Só Ocupado')],
    [t('Na agenda'), fromFamily ? null : isBusy(record) ? t('Ocupado') : t('Disponível')],
    [t('Informações complementares'), record.additionalInfo ?? null],
    [t('Lembrete'), record.done ? t('Sem lembrete (feito)') : reminderLabel],
    [t('Registrado por'), fromFamily ? null : SOURCE_LABELS[record.source] ?? record.source],
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <View style={styles.topBar}>
          <Pressable style={styles.topBtn} onPress={share} accessibilityRole="button" accessibilityLabel={t('Compartilhar')}>
            <Image source={{ uri: 'ic_ls_share' }} style={styles.topIcon} />
          </Pressable>
        </View>
        {isBill ? (
          <View style={styles.hero}>
            <Text style={[styles.heroName, record.done && styles.done]}>{record.title}</Text>
            {record.amountMinor !== null && record.amountMinor !== undefined ? <Text style={styles.heroAmount}>{formatAmount(record.amountMinor, record.currency)}</Text> : null}
            <Text style={[styles.heroDue, late && styles.heroLate]}>{late ? t('Venceu {0}', dueLong) : t('Vence em {0}', dueLong)}</Text>
          </View>
        ) : (
          <View style={styles.titleRow}>
            <View style={[styles.colorSquare, { backgroundColor: eventColor(record) }]} />
            <Text style={[styles.title, record.done && styles.done]}>{record.title}</Text>
          </View>
        )}
        {record.done ? <Text style={styles.doneBadge}>{t('✓ Feito')}</Text> : null}
        {meeting ? (
          <Pressable style={styles.join} onPress={join} accessibilityRole="button">
            <Text style={[styles.actionText, styles.onPrimary]}>{t('Entrar na reunião')}</Text>
          </Pressable>
        ) : null}
        {record.barcode && !stored.repeat && !fromFamily ? (
          <View style={styles.codeCard}>
            <Text style={styles.rowLabel}>{t('Código de barras do boleto')}</Text>
            <Text style={styles.code} selectable>{formatBarcode(record.barcode)}</Text>
            <View style={styles.checkedRow}>
              <Image source={{ uri: 'ic_ls_shield' }} style={styles.checkedIcon} />
              <Text style={styles.checked}>{t('Dígitos conferidos. {0}', CHECK_PAYEE)}</Text>
            </View>
            <Pressable style={styles.join} onPress={() => copyBarcode(record.barcode!)} accessibilityRole="button">
              <Image source={{ uri: 'ic_ls_copy' }} style={styles.joinIcon} />
              <Text style={[styles.actionText, styles.onPrimary]}>{t('Copiar para pagar no banco')}</Text>
            </Pressable>
          </View>
        ) : null}
        {isBill && canEdit && !record.done ? (
          <Pressable style={styles.paid} onPress={toggleDone} disabled={busy} accessibilityRole="button">
            <Text style={styles.actionText}>{t('Já paguei')}</Text>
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
            <Text style={styles.section}>{t('Observações')}</Text>
            {notes.length === 0 ? <Text style={styles.notesHint}>{t('Anote algo que aconteceu ou que precisa acontecer.')}</Text> : null}
            {notes.map((n) => (
              <Pressable
                key={n.id}
                style={styles.note}
                onPress={() => navigation.navigate('Note', { recordId: record.id, noteId: n.id })}
                accessibilityRole="button"
                accessibilityHint={t('Abre a observação para alterar ou excluir')}
              >
                <Text style={styles.noteText}>{n.text}</Text>
                <Text style={styles.noteDate}>{`${new Date(n.createdAt).toLocaleDateString(dateLocale())}${n.updatedAt ? t(' · alterada') : ''}`}</Text>
              </Pressable>
            ))}
            <Pressable style={styles.addNote} onPress={() => navigation.navigate('Note', { recordId: record.id })} accessibilityRole="button">
              <Text style={styles.addNoteText}>{t('+ Adicionar observação')}</Text>
            </Pressable>
            {fromFamily ? null : <Attachments record={stored} onChange={(next) => { setRecord(next); recordsChanged(); }} />}
          </>
        )}
        {family?.info && record.participants?.length && (fromFamily || isShared(record, family)) ? (
          <Invitees eventId={eventId} participants={record.participants} family={family} busy={busy} run={inFamily} />
        ) : null}
        {eventId && family ? <FamilyActivity eventId={eventId} family={family} busy={busy} run={inFamily} /> : null}
      </ScrollView>
      {moving ? (
        <View style={styles.actions}>
          <Text style={styles.moveTitle}>{t('Reagendar para')}</Text>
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
            <Action label={t('Cancelar')} onPress={() => setMoving(null)} />
            <Action label={t('Confirmar')} onPress={confirmMove} primary disabled={!!problem || busy} />
          </View>
        </View>
      ) : canEdit || canTakeOut ? (
        <View style={styles.actions}>
          {canEdit ? (
            <View style={styles.actionRow}>
              {isBill && !record.done ? null : <Action label={record.done ? t('Desfazer feito') : t('Marcar como feito')} onPress={toggleDone} primary disabled={busy} />}
              {record.done || (date && fromFamily) ? null : <Action label={t('Reagendar')} onPress={() => setMoving(rescheduleStart(record, new Date()))} />}
            </View>
          ) : null}
          {fromFamily ? (
            <View style={styles.actionRow}>
              {canEdit ? <Action label={t('Editar')} onPress={edit} /> : null}
              {canTakeOut ? <Action label={t('Tirar da família')} onPress={takeOut} danger disabled={busy} /> : null}
            </View>
          ) : (
            <View style={styles.actionRow}>
              <Action label={t('Editar')} onPress={edit} />
              <Action label={t('Excluir')} onPress={() => (date ? setAsking('delete') : remove())} danger />
            </View>
          )}
        </View>
      ) : null}
      <Sheet visible={asking !== null} title={asking === 'delete' ? t('Excluir o que se repete') : t('Editar o que se repete')} onClose={() => setAsking(null)}>
        {([['one', t('Só este evento')], ['following', t('Este e os seguintes')], ['all', t('Todos')]] as const).map(([scope, label]) => (
          <Pressable key={scope} style={styles.choice} onPress={() => choose(scope)} accessibilityRole="button">
            <Text style={styles.actionText}>{label}</Text>
          </Pressable>
        ))}
      </Sheet>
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
      <Text style={[styles.actionText, primary && styles.onPrimary]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', justifyContent: 'flex-end' },
  topBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topIcon: { width: 22, height: 22, tintColor: colors.text },
  hero: { marginBottom: 16 },
  heroName: { color: colors.textMuted, fontSize: 16 },
  heroAmount: { color: colors.text, fontSize: 34, fontWeight: '700', marginTop: 4 },
  heroDue: { color: colors.textSoft, fontSize: 15, marginTop: 4 },
  heroLate: { color: colors.warn, fontWeight: '700' },
  joinIcon: { width: 18, height: 18, tintColor: colors.onPrimary },
  checkedRow: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  checkedIcon: { width: 18, height: 18, tintColor: colors.success },
  checked: { flex: 1, color: colors.success, fontSize: 13, lineHeight: 18 },
  paid: { backgroundColor: colors.surfaceRaised, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  codeCard: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginBottom: 12, gap: 6 },
  code: { color: colors.text, fontSize: 16, fontWeight: '700', lineHeight: 24 },
  safe: { flex: 1, backgroundColor: colors.background },
  missing: { color: colors.textMuted, margin: 24 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  colorSquare: { width: 16, height: 16, borderRadius: 4 },
  title: { color: colors.text, fontSize: 22, fontWeight: '800', flex: 1 },
  done: { textDecorationLine: 'line-through', color: colors.textMuted },
  join: { flexDirection: 'row', gap: 8, backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  choice: { backgroundColor: colors.surfaceRaised, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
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
  danger: { backgroundColor: colors.dangerSoft },
  actionText: { color: colors.text, fontWeight: '700', textAlign: 'center' },
  onPrimary: { color: colors.onPrimary },
});
