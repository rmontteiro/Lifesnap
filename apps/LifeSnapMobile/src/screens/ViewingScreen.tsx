import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { dayLabel, toDateIso } from '../agenda/agendaLogic';
import { api, type ViewedAgenda, type Viewing } from '../api';
import { familyProblem, periodLabel } from '../family/familyMessages';
import { colors, memberColor } from '../ui/theme';
import { useGoogleAccount } from '../auth/session';
import { AccountGate } from '../ui/AccountGate';
import { t, dayMonthYear } from '../i18n';

const clock = (t: number) => {
  const d = new Date(t);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** When an item is, in this phone's time. */
function when(item: ViewedAgenda['items'][number]): string {
  if (item.allDay) return item.endDate ? t('Dia inteiro, até {0}', item.endDate.split('-').reverse().join('/')) : t('Dia inteiro');
  if (item.to <= item.from) return clock(item.from);
  const sameDay = toDateIso(new Date(item.from)) === toDateIso(new Date(item.to));
  return t('{0} às {1}{2}', clock(item.from), clock(item.to), sameDay ? '' : ` (${dayMonthYear(new Date(item.to))})`);
}

/**
 * Agendas of other families this person was invited to see. Read only, asked to the server at each
 * visit and not kept on the phone, so an access that ended shows nothing.
 */
function ViewingScreenContent() {
  const [list, setList] = useState<Viewing[] | null>(null);
  const [open, setOpen] = useState<{ id: string; agenda: ViewedAgenda } | null>(null);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setList((await api.getViewing()).viewing);
    } catch (e) {
      setList([]);
      setProblem(familyProblem(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (e) {
      setOpen(null);
      setProblem(familyProblem(e));
      await load();
    }
    setBusy(false);
  };

  const see = (id: string) => run(async () => setOpen({ id, agenda: await api.getViewedAgenda(id) }));
  const join = () => run(async () => {
    const { viewingId } = await api.acceptViewerCode(code.trim());
    setCode('');
    await load();
    setOpen({ id: viewingId, agenda: await api.getViewedAgenda(viewingId) });
  });
  const stop = (id: string) =>
    Alert.alert(t('Deixar de acompanhar?'), t('Para ver de novo, será preciso um novo convite.'), [
      { text: t('Cancelar'), style: 'cancel' },
      {
        text: t('Deixar'),
        style: 'destructive',
        onPress: () => run(async () => {
          await api.stopViewing(id);
          setOpen(null);
          await load();
        }),
      },
    ]);

  const link = (label: string, onPress: () => void) => (
    <Pressable style={styles.link} onPress={onPress} disabled={busy} accessibilityRole="button">
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );

  let body: React.ReactNode;
  if (open) {
    const { agenda } = open;
    const nameOf = (i: number) => agenda.members[i]?.name ?? t('Sem nome');
    const dayOf = (item: ViewedAgenda['items'][number]) => item.date ?? toDateIso(new Date(item.from));
    const days = [...new Set(agenda.items.map(dayOf))].sort();
    const hidden = agenda.members.filter((m) => !m.authorized).map((m) => m.name ?? t('Sem nome'));
    body = (
      <>
        {link(t('‹ Voltar'), () => setOpen(null))}
        <Text style={styles.title}>{t('Família de {0}', agenda.familyOf ?? t('quem convidou'))}</Text>
        <Text style={styles.note}>{periodLabel(agenda.from, agenda.to)}</Text>
        {hidden.length ? <Text style={styles.warn}>{t('Ainda sem autorização para mostrar: {0}.', hidden.join(', '))}</Text> : null}
        {days.length === 0 ? <Text style={styles.note}>{t('Nada marcado neste período.')}</Text> : null}
        {days.map((day) => (
          <View key={day}>
            <Text style={styles.day}>{dayLabel(day, new Date())}</Text>
            {agenda.items.filter((i) => dayOf(i) === day).map((item, n) => (
              <View key={`${item.from}-${n}`} style={[styles.item, { borderLeftColor: memberColor(String(item.who[0])) }]}>
                <Text style={styles.itemTitle}>{item.title ?? t('Ocupado')}</Text>
                <Text style={styles.note}>{`${when(item)} · ${item.who.map(nameOf).join(', ')}`}</Text>
                {item.location ? <Text style={styles.note}>{`📍 ${item.location}`}</Text> : null}
              </View>
            ))}
          </View>
        ))}
        {link(t('Atualizar'), () => { see(open.id); })}
        {link(t('Deixar de acompanhar'), () => stop(open.id))}
      </>
    );
  } else {
    body = (
      <>
        <View style={styles.card}>
          <Text style={styles.itemTitle}>{t('Recebi um convite')}</Text>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={setCode}
            placeholder="XXXX-XXXX-XXXX"
            placeholderTextColor={colors.placeholder}
            autoCapitalize="characters"
            autoCorrect={false}
            accessibilityLabel={t('Código do convite')}
          />
          <Text style={styles.note}>{t('Quem convidou verá o seu nome.')}</Text>
          <Pressable style={[styles.primary, (busy || !code.trim()) && { opacity: 0.5 }]} onPress={join} disabled={busy || !code.trim()} accessibilityRole="button">
            <Text style={[styles.itemTitle, { color: colors.onPrimary }]}>{t('Acompanhar')}</Text>
          </Pressable>
        </View>
        {list?.length === 0 ? <Text style={styles.note}>{t('Você ainda não acompanha nenhuma agenda.')}</Text> : null}
        {list?.map((v) => (
          <Pressable key={v.id} style={styles.card} onPress={() => see(v.id)} disabled={busy} accessibilityRole="button">
            <Text style={styles.itemTitle}>{t('Família de {0}', v.familyOf ?? t('quem convidou'))}</Text>
            <Text style={styles.note}>{`${v.level === 'details' ? t('Detalhes') : t('Só Ocupado')} · ${periodLabel(v.from, v.to)}`}</Text>
          </Pressable>
        ))}
      </>
    );
  }

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      {problem ? <Text style={styles.warn}>{problem}</Text> : null}
      {busy || list === null ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 8 }} /> : null}
      {body}
    </ScrollView>
  );
}

export default function ViewingScreen(props: any) {
  const signedIn = useGoogleAccount();
  if (!signedIn) {
    return <AccountGate title={t('Agendas que acompanho')} text={t('Entre com a sua conta Google para ver a agenda para a qual convidaram você.')} navigation={props.navigation} />;
  }
  return <ViewingScreenContent {...props} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' },
  day: { color: colors.text, fontWeight: '700', marginTop: 18 },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginBottom: 10 },
  item: { backgroundColor: colors.surface, borderRadius: 12, borderLeftWidth: 4, padding: 12, marginTop: 8 },
  itemTitle: { color: colors.text, fontWeight: '700', fontSize: 16 },
  note: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 4 },
  warn: { color: colors.warn, lineHeight: 20, marginVertical: 8 },
  input: { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 12, minHeight: 48, color: colors.text, paddingHorizontal: 12, fontSize: 18, marginTop: 10 },
  primary: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { color: colors.link, fontWeight: '700' },
});
