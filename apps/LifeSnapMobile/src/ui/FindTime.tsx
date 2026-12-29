import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { findFreeTime, type ClosestSlot, type FreeTimeResult } from '@lifesnap/shared';
import { addDays, shortDateLabel, toDateIso } from '../agenda/agendaLogic';
import { busyBlocks, periodProblem, searchWindows, slotSchedule, takesPart, type Period } from '../agenda/availability';
import { api } from '../api';
import { familyProblem } from '../family/familyMessages';
import { agendaOwner, isShared, listAllRecords, type FamilyState } from '../family/familyStore';
import { can } from '../family/roles';
import { DateField, TimeField } from './DateTimeFields';
import { colors, memberColor } from './theme';
import { t } from '../i18n';

const DURATIONS = [15, 30, 60, 90, 120];
const durationLabel = (m: number) => (m < 60 ? t('{0} min', m) : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);
/** Older than this, the busy times of someone are worth a warning. */
const STALE_MS = 3 * 864e5;

interface Option { from: number; to: number; note: string }
interface Found { options: Option[]; closest: Option[]; warnings: string[] }

export interface Picked {
  dueDate: string;
  dueTime: string;
  endDate: string;
  endTime: string;
  /** The other people chosen. */
  participants: string[];
}

/**
 * "Encontrar um horário": the period, the duration and who takes part; then the times with everybody
 * free. Alone it runs on the phone; with others, or with a written preference, on the server.
 */
export function FindTime({ family, excludeId, onUse, onClose }: {
  family: FamilyState | null;
  /** The item being edited does not get in its own way. */
  excludeId?: string;
  onUse: (picked: Picked) => void;
  onClose: () => void;
}) {
  const today = toDateIso(new Date());
  const [period, setPeriod] = useState<Period>({ mode: 'days', fromDate: today, toDate: toDateIso(addDays(new Date(), 7)), fromTime: '08:00', toTime: '18:00' });
  const [minutes, setMinutes] = useState(60);
  const [others, setOthers] = useState<string[]>([]);
  const [preference, setPreference] = useState('');
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const me = family?.uid ?? '';
  const members = can(family?.info?.role, 'edit') ? family!.info!.members.filter((m) => m.uid !== me) : [];
  const nameOf = (uid: string) => (uid === me ? t('Você') : members.find((m) => m.uid === uid)?.displayName ?? t('Sem nome'));
  const invalid = periodProblem(period, new Date()) ?? (minutes < 5 || minutes > 1440 ? t('Informe uma duração de 5 minutos a 24 horas.') : null);

  /** A change makes the list on screen stale. */
  const change = (part: Partial<Period>) => {
    setFound(null);
    setPeriod((p) => ({ ...p, ...part }));
  };

  const describe = (closest: ClosestSlot, shorter: boolean): Option => ({
    from: closest.from,
    to: closest.to,
    note: shorter
      ? t('Todos livres, mas só por {0}', durationLabel(Math.round((closest.to - closest.from) / 60000)))
      : t('Ocupado: {0}', closest.busy.map(nameOf).join(', ')),
  });

  const search = async () => {
    setSearching(true);
    setProblem(null);
    setFound(null);
    try {
      const now = new Date();
      const records = (await listAllRecords()).filter((r) => r.id !== excludeId);
      const owner = agendaOwner(family);
      const windows = searchWindows(period, now);
      const mine = busyBlocks(records, me, owner, now, true);
      // What this phone already knows the others take part in, even before their phones send it.
      const known = records.filter((r) => r.source === 'family' || isShared(r, family));
      const warnings: string[] = [];
      let result: FreeTimeResult & { updatedAt: Record<string, number | null> };
      if (!others.length && !preference.trim()) {
        result = { ...findFreeTime(windows, minutes, [{ uid: me, blocks: mine }]), updatedAt: {} };
      } else {
        const extra = Object.fromEntries(others.map((uid) => [uid, busyBlocks(known.filter((r) => takesPart(r, uid, owner)), uid, owner, now, false)]));
        const answer = await api.findFamilyTime({
          people: others, windows, minutes, mine, extra,
          preference: preference.trim() || undefined,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
        result = answer;
        if (preference.trim() && answer.slots.length > 1 && !answer.ranked) warnings.push(t('A preferência não foi aplicada: os horários estão em ordem de data.'));
      }
      for (const uid of others) {
        const at = result.updatedAt[uid];
        if (!at) warnings.push(t('{0} ainda não autorizou mostrar os horários: só considerei o que já está compartilhado.', nameOf(uid)));
        else if (now.getTime() - at > STALE_MS) warnings.push(t('A agenda de {0} é de {1}.', nameOf(uid), shortDateLabel(toDateIso(new Date(at)), now)));
      }
      const slots: Array<{ from: number; to: number; why?: string }> = result.slots;
      setFound({
        options: slots.map((s) => ({ from: s.from, to: s.to, note: s.why ?? (others.length ? t('Todos livres') : t('Você está livre')) })),
        closest: [
          ...(result.shorter ? [describe(result.shorter, true)] : []),
          ...(result.fewestBusy ? [describe(result.fewestBusy, false)] : []),
        ],
        warnings,
      });
    } catch (e) {
      setProblem(familyProblem(e));
    } finally {
      setSearching(false);
    }
  };

  const chip = (label: string, selected: boolean, onPress: () => void, color?: string) => (
    <Pressable key={label} style={[styles.chip, selected && styles.chosen]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}>
      {color ? <View style={[styles.dot, { backgroundColor: color }]} /> : null}
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );

  const option = (o: Option) => {
    const s = slotSchedule(o);
    const when = t('{0} · {1} às {2}', shortDateLabel(s.dueDate, new Date()), s.dueTime, s.endTime);
    return (
      <Pressable key={`${o.from}-${o.to}`} style={styles.option} onPress={() => onUse({ ...s, participants: others })} accessibilityRole="button" accessibilityLabel={t('Usar {0}. {1}', when, o.note)}>
        <Text style={styles.when}>{when}</Text>
        <Text style={styles.muted}>{o.note}</Text>
        <Text style={styles.use}>{t('Usar este horário')}</Text>
      </Pressable>
    );
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <ScrollView style={styles.screen} contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>{t('Encontrar um horário')}</Text>
          <Pressable style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Fechar a busca')}>
            <Text style={styles.title}>✕</Text>
          </Pressable>
        </View>

        <Text style={styles.label}>{t('Período')}</Text>
        <View style={styles.chips}>
          {chip(t('Dias'), period.mode === 'days', () => change({ mode: 'days' }))}
          {chip(t('Horas'), period.mode === 'hours', () => change({ mode: 'hours' }))}
        </View>
        <Text style={styles.muted}>{period.mode === 'days' ? t('De que dia até que dia') : t('Do momento')}</Text>
        {period.mode === 'days' ? (
          <>
            <View style={styles.row}>
              <View style={styles.half}><DateField label={t('Primeiro dia')} value={period.fromDate} onChange={(fromDate) => change({ fromDate })} /></View>
              <View style={styles.half}><DateField label={t('Último dia')} value={period.toDate} onChange={(toDate) => change({ toDate })} /></View>
            </View>
            <Text style={styles.muted}>{t('Entre que horas')}</Text>
            <View style={styles.row}>
              <View style={styles.half}><TimeField label={t('Das')} value={period.fromTime} onChange={(t) => change({ fromTime: t ?? '00:00' })} /></View>
              <View style={styles.half}><TimeField label={t('Até')} value={period.toTime} onChange={(t) => change({ toTime: t ?? '23:59' })} /></View>
            </View>
          </>
        ) : (
          <>
            <View style={styles.row}>
              <View style={styles.half}><DateField label={t('Dia inicial')} value={period.fromDate} onChange={(fromDate) => change({ fromDate })} /></View>
              <View style={styles.half}><TimeField label={t('Hora inicial')} value={period.fromTime} onChange={(t) => change({ fromTime: t ?? '00:00' })} /></View>
            </View>
            <Text style={styles.muted}>{t('Até o momento')}</Text>
            <View style={styles.row}>
              <View style={styles.half}><DateField label={t('Dia final')} value={period.toDate} onChange={(toDate) => change({ toDate })} /></View>
              <View style={styles.half}><TimeField label={t('Hora final')} value={period.toTime} onChange={(t) => change({ toTime: t ?? '23:59' })} /></View>
            </View>
          </>
        )}

        <Text style={styles.label}>{t('Duração')}</Text>
        <View style={styles.chips}>
          {DURATIONS.map((m) => chip(durationLabel(m), minutes === m, () => { setFound(null); setMinutes(m); }))}
        </View>
        <TextInput
          style={styles.input}
          value={minutes ? String(minutes) : ''}
          onChangeText={(t) => { setFound(null); setMinutes(Number(t.replace(/\D/g, '').slice(0, 4))); }}
          keyboardType="number-pad"
          accessibilityLabel={t('Duração em minutos')}
          placeholder={t('minutos')}
          placeholderTextColor={colors.placeholder}
        />

        <Text style={styles.label}>{t('Quem participa')}</Text>
        <View style={styles.chips}>
          <View style={[styles.chip, styles.chosen]}>
            <View style={[styles.dot, { backgroundColor: memberColor(me) }]} />
            <Text style={styles.text}>{t('Você')}</Text>
          </View>
          {members.map((m) =>
            chip(nameOf(m.uid), others.includes(m.uid), () => {
              setFound(null);
              setOthers((list) => (list.includes(m.uid) ? list.filter((u) => u !== m.uid) : [...list, m.uid]));
            }, memberColor(m.uid)),
          )}
        </View>

        <Text style={styles.label}>{t('Preferência (opcional)')}</Text>
        <TextInput
          style={styles.input}
          value={preference}
          onChangeText={(t) => { setFound(null); setPreference(t); }}
          placeholder={t('Ex.: de manhã, perto do fim de semana')}
          placeholderTextColor={colors.placeholder}
          accessibilityLabel={t('Preferência para a IA')}
          maxLength={300}
        />
        {preference.trim() ? <Text style={styles.muted}>{t('A IA ordena os horários livres e gasta 1 análise do plano.')}</Text> : null}

        {invalid ? <Text style={styles.warn}>{invalid}</Text> : null}
        <Pressable style={[styles.search, (!!invalid || searching) && { opacity: 0.5 }]} onPress={search} disabled={!!invalid || searching} accessibilityRole="button">
          <Text style={[styles.text, { color: colors.onPrimary }]}>{t('Procurar horários')}</Text>
        </Pressable>
        {searching ? <ActivityIndicator color={colors.primary} style={{ marginTop: 12 }} /> : null}
        {problem ? <Text style={styles.warn}>{problem}</Text> : null}

        {found ? (
          <View>
            {found.warnings.map((w) => <Text key={w} style={styles.warn}>{w}</Text>)}
            {found.options.map(option)}
            {found.options.length === 0 ? (
              <>
                <Text style={styles.warn}>{others.length ? t('Não há horário com todos livres nesse período.') : t('Não há horário com você livre nesse período.')}</Text>
                {found.closest.length ? <Text style={styles.label}>{t('O que mais perto atende')}</Text> : null}
                {found.closest.map(option)}
              </>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' },
  close: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.textSoft, fontWeight: '700', marginTop: 18, marginBottom: 8 },
  muted: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 4 },
  warn: { color: colors.warn, lineHeight: 20, marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 14, minHeight: 40 },
  chosen: { backgroundColor: colors.primarySoft },
  dot: { width: 10, height: 10, borderRadius: 5 },
  text: { color: colors.text, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  input: { backgroundColor: colors.surface, borderRadius: 12, color: colors.text, fontSize: 15, minHeight: 48, paddingHorizontal: 12, marginTop: 8 },
  search: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  option: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginTop: 10 },
  when: { color: colors.text, fontWeight: '700', fontSize: 16 },
  use: { color: colors.link, fontWeight: '700', marginTop: 8 },
});
