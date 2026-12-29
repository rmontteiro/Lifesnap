import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { api, type ViewLevel, type Viewer } from '../api';
import { expiryLabel, familyProblem, periodLabel, viewerMessage } from '../family/familyMessages';
import { readFamilyState, type FamilyState } from '../family/familyStore';
import { syncFamily } from '../family/familySync';
import { PeriodPicker, periodOf, usePeriodDraft } from '../ui/PeriodPicker';
import { colors, memberColor } from '../ui/theme';
import { t } from '../i18n';

const LEVELS: Array<{ value: ViewLevel; label: string; help: string }> = [
  { value: 'busy', label: t('Só Ocupado'), help: t('Vê apenas os horários ocupados.') },
  { value: 'details', label: t('Detalhes'), help: t('Vê também título e local dos compromissos compartilhados com a família.') },
];

/** Who is outside the family and can see part of the agenda: invite, change the period or end it. */
export default function ViewersScreen() {
  const [family, setFamily] = useState<FamilyState | null>(null);
  const [viewers, setViewers] = useState<Viewer[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [members, setMembers] = useState<string[]>([]);
  const [level, setLevel] = useState<ViewLevel>('busy');
  const [period, setPeriod] = usePeriodDraft();
  /** The access whose period is being changed. */
  const [editing, setEditing] = useState<string | null>(null);
  const [newPeriod, setNewPeriod] = usePeriodDraft();
  /** Shown only now: the server cannot show the code again. */
  const [invite, setInvite] = useState<{ code: string; expiresAt: number } | null>(null);

  const load = useCallback(async () => {
    try {
      // Also brings who already authorized being seen.
      await syncFamily().catch(() => undefined);
      setFamily(await readFamilyState());
      setViewers((await api.getViewers()).viewers);
      setProblem(null);
    } catch (e) {
      setViewers([]);
      setProblem(familyProblem(e));
    }
  }, []);

  useEffect(() => {
    readFamilyState().then(setFamily);
    load();
  }, [load]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      Alert.alert(t('Não foi possível concluir'), familyProblem(e));
    }
    await load();
    setBusy(false);
  };

  const people = family?.info?.members ?? [];
  const nameOf = (uid: string) => (uid === family?.uid ? t('Você') : people.find((m) => m.uid === uid)?.displayName ?? t('Sem nome'));
  const waiting = members.filter((uid) => uid !== family?.uid && !people.find((m) => m.uid === uid)?.externalOk);
  const chosenPeriod = periodOf(period);

  const create = () => run(async () => {
    if (!chosenPeriod) return;
    setInvite(await api.createViewerCode(members, level, chosenPeriod));
    setMembers([]);
  });
  const end = (v: Viewer) =>
    Alert.alert(t('Encerrar o acesso?'), t('{0} deixa de ver a agenda.', v.name ?? t('A pessoa')), [
      { text: t('Cancelar'), style: 'cancel' },
      { text: t('Encerrar'), style: 'destructive', onPress: () => run(() => api.updateViewer(v.id, { end: true })) },
    ]);
  const savePeriod = (v: Viewer) => {
    const next = periodOf(newPeriod);
    if (!next) return undefined;
    setEditing(null);
    return run(() => api.updateViewer(v.id, { period: next }));
  };

  const chip = (label: string, selected: boolean, onPress: () => void, color?: string) => (
    <Pressable key={label} style={[styles.chip, selected && styles.chosen]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}>
      {color ? <View style={[styles.dot, { backgroundColor: color }]} /> : null}
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
  const button = (label: string, onPress: () => void, disabled = false) => (
    <Pressable style={[styles.primary, (busy || disabled) && styles.disabled]} onPress={onPress} disabled={busy || disabled} accessibilityRole="button">
      <Text style={[styles.text, { color: colors.onPrimary }]}>{label}</Text>
    </Pressable>
  );
  const link = (label: string, onPress: () => void) => (
    <Pressable style={styles.link} onPress={onPress} disabled={busy} accessibilityRole="button">
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
      <Text style={styles.note}>{t('Pessoas de fora da família que veem a agenda, só para leitura. Elas não ocupam vaga no plano.')}</Text>
      {problem ? <Text style={styles.warn}>{problem}</Text> : null}
      {busy || viewers === null ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 8 }} /> : null}

      {invite ? (
        <View style={styles.card}>
          <Text style={styles.title}>{t('Convite pronto')}</Text>
          <Text style={styles.code} selectable>{invite.code}</Text>
          <Text style={styles.note}>{t('Vale para uma pessoa, até {0}. Envie agora: o código não aparece de novo.', expiryLabel(invite.expiresAt))}</Text>
          {button(t('Enviar convite'), () => { Share.share({ message: viewerMessage(invite.code, invite.expiresAt) }).catch(() => undefined); })}
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.title}>{t('Novo convite')}</Text>
        <Text style={styles.label}>{t('De quem a pessoa verá a agenda')}</Text>
        <View style={styles.chips}>
          {people.map((m) =>
            chip(nameOf(m.uid), members.includes(m.uid), () =>
              setMembers((list) => (list.includes(m.uid) ? list.filter((u) => u !== m.uid) : [...list, m.uid])), memberColor(m.uid)),
          )}
        </View>
        {waiting.length ? (
          <Text style={styles.warn}>{t('{0}: ainda falta autorizar, na tela Família do próprio celular. Até lá a agenda não aparece.', waiting.map(nameOf).join(', '))}</Text>
        ) : null}
        {members.some((uid) => people.find((m) => m.uid === uid)?.availabilityAt == null) ? (
          <Text style={styles.note}>{t('Para quem não liga “Mostrar quando estou ocupado”, aparece só o que foi compartilhado com a família.')}</Text>
        ) : null}
        <Text style={styles.label}>{t('O que aparece')}</Text>
        <View style={styles.chips}>{LEVELS.map((l) => chip(l.label, level === l.value, () => setLevel(l.value)))}</View>
        <Text style={styles.note}>{LEVELS.find((l) => l.value === level)!.help}</Text>
        <Text style={styles.label}>{t('Por quanto tempo')}</Text>
        <PeriodPicker value={period} onChange={setPeriod} />
        {chosenPeriod ? null : <Text style={styles.warn}>{t('O período tem de terminar depois de começar, e no futuro.')}</Text>}
        {button(t('Criar convite'), create, !members.length || !chosenPeriod)}
      </View>

      {viewers?.map((v) => (
        <View key={v.id} style={styles.card}>
          <Text style={styles.title}>{v.status === 'active' ? v.name ?? t('Sem nome') : t('Convite em aberto')}</Text>
          <Text style={styles.note}>{t('Vê: {0} · {1}', v.members.map(nameOf).join(', '), v.level === 'details' ? t('Detalhes') : t('Só Ocupado'))}</Text>
          <Text style={styles.note}>{periodLabel(v.from, v.to)}</Text>
          {editing === v.id ? (
            <>
              <PeriodPicker value={newPeriod} onChange={setNewPeriod} />
              {button(t('Salvar período'), () => savePeriod(v), !periodOf(newPeriod))}
              {link(t('Cancelar'), () => setEditing(null))}
            </>
          ) : (
            <View style={styles.actions}>
              {link(t('Mudar período'), () => setEditing(v.id))}
              {link(t('Encerrar acesso'), () => end(v))}
            </View>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginTop: 10 },
  title: { color: colors.text, fontWeight: '700', fontSize: 16 },
  label: { color: colors.textSoft, fontWeight: '700', marginTop: 14, marginBottom: 8 },
  note: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 4 },
  warn: { color: colors.warn, lineHeight: 20, marginTop: 8 },
  code: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: 2, textAlign: 'center', marginVertical: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.background, borderRadius: 18, paddingHorizontal: 14, minHeight: 40 },
  chosen: { backgroundColor: colors.primarySoft },
  dot: { width: 10, height: 10, borderRadius: 5 },
  text: { color: colors.text, fontWeight: '600' },
  primary: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  disabled: { opacity: 0.5 },
  actions: { flexDirection: 'row', gap: 20 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { color: colors.link, fontWeight: '700' },
});
