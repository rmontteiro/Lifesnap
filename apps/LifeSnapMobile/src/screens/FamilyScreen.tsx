import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { api, type DemoMember, type FamilyInvite } from '../api';
import { SKUS_FOR_SALE } from '../billing/playBilling';
import { expiryLabel, familyProblem, inviteMessage } from '../family/familyMessages';
import { readFamilyState, sharesAvailability, type FamilyState } from '../family/familyStore';
import { myBusyBlocks, syncFamily } from '../family/familySync';
import { ROLES, can, canChangeRole, canRemove, grantableRoles, type FamilyRole } from '../family/roles';
import { getFirebaseAuth } from '../firebase';
import { Sheet } from '../ui/Sheet';
import { useGoogleAccount } from '../auth/session';
import { AccountGate } from '../ui/AccountGate';
import { markUsage } from '../usage/usage';
import { colors, memberColor } from '../ui/theme';
import { t } from '../i18n';

/** Family panel: join with a code, see who is in it and, for who manages, invite, choose roles and remove people. */
function FamilyScreenContent({ navigation }: { navigation?: any }) {
  const [state, setState] = useState<FamilyState | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  /** Only this phone, only now: the server cannot show the code again. */
  const [newInvite, setNewInvite] = useState<{ inviteId: string; code: string; expiresAt: number; role: FamilyRole } | null>(null);
  /** Open sheet: the role of a new invite, or one member. */
  const [sheet, setSheet] = useState<'invite' | DemoMember | null>(null);
  const me = getFirebaseAuth().currentUser;

  const refresh = useCallback(async () => {
    try {
      await syncFamily();
      setProblem(null);
    } catch (e) {
      setProblem(familyProblem(e));
    }
    setState(await readFamilyState());
    setLoading(false);
  }, []);

  useEffect(() => {
    readFamilyState().then(setState).then(refresh);
  }, [refresh]);

  /** Runs an action on the server and shows the result; the reason of a refusal appears in an alert. */
  const run = async (title: string, action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      Alert.alert(title, familyProblem(e));
    }
    await refresh();
    setBusy(false);
  };

  const confirm = (title: string, text: string, label: string, action: () => Promise<unknown>) =>
    Alert.alert(title, text, [
      { text: t('Cancelar'), style: 'cancel' },
      { text: label, style: 'destructive', onPress: () => run(t('Não foi possível concluir'), async () => { await action(); }) },
    ]);

  const onJoin = () => run(t('Não foi possível entrar'), async () => {
    await api.acceptFamilyInvite(code.trim());
    setCode('');
  });
  const onInvite = (role: FamilyRole) => {
    setSheet(null);
    return run(t('Não foi possível convidar'), async () => {
      setNewInvite(await api.createFamilyInvite(role));
      markUsage('invite');
    });
  };
  /** One tap: a new invite as "Editor" goes straight to WhatsApp or any other app. */
  const onQuickInvite = () =>
    run(t('Não foi possível convidar'), async () => {
      const invite = await api.createFamilyInvite('editor');
      setNewInvite(invite);
      markUsage('invite');
      // Closing the share menu is not an error: the code stays on screen.
      Share.share({ message: inviteMessage(invite.code, invite.expiresAt) }).catch(() => undefined);
    });
  const onRole = (m: DemoMember, role: FamilyRole) => {
    setSheet(null);
    if (role === m.role) return undefined;
    return run(t('Não foi possível mudar o papel'), async () => { await api.setFamilyMemberRole(m.uid, role); });
  };
  const onSend = () => {
    if (newInvite) Share.share({ message: inviteMessage(newInvite.code, newInvite.expiresAt) }).catch(() => undefined);
  };
  const onRemove = (m: DemoMember) => {
    setSheet(null);
    confirm(t('Remover {0}?', m.displayName ?? t('esta pessoa')), t('A pessoa perde o acesso na hora, e os compromissos e comentários dela saem da família.'), t('Remover'),
      () => api.removeFamilyMember(m.uid));
  };
  const onCancelInvite = (invite: FamilyInvite) =>
    run(t('Não foi possível cancelar'), async () => {
      await api.revokeFamilyInvite(invite.id);
      if (newInvite?.inviteId === invite.id) setNewInvite(null);
    });

  const family = state?.info ?? null;
  const owner = family?.role === 'owner';
  const manages = can(family?.role, 'manage');
  const myRole = family?.role ?? 'owner';
  const onLeave = () =>
    confirm(
      owner ? t('Encerrar a família?') : t('Sair da família?'),
      owner
        ? t('Todos perdem o acesso, e os compromissos compartilhados são apagados do servidor. Cada pessoa mantém no celular os que ela mesma registrou.')
        : t('Você deixa de ver os compromissos da família, e os compromissos e comentários que você compartilhou saem dela. Seus registros continuam no seu celular.'),
      owner ? t('Encerrar') : t('Sair'),
      async () => {
        await api.leaveFamily();
        setNewInvite(null);
      },
    );

  const availability = sharesAvailability(state);
  const onAvailability = (on: boolean) =>
    run(t('Não foi possível alterar'), async () => { await api.setFamilyAvailability(on ? await myBusyBlocks(state) : null); });

  const externalOk = !!state?.info?.members.find((m) => m.uid === state.uid)?.externalOk;
  const onExternal = (on: boolean) => run(t('Não foi possível alterar'), async () => { await api.setExternalViewConsent(on); });

  if (loading && !state) return <ActivityIndicator style={{ marginTop: 48 }} color={colors.primary} />;

  const button = (label: string, onPress: () => void, disabled = false) => (
    <Pressable style={[styles.primary, (busy || disabled) && styles.disabled]} onPress={onPress} disabled={busy || disabled} accessibilityRole="button">
      <Text style={styles.primaryText}>{label}</Text>
    </Pressable>
  );
  const full = !!family && family.members.length + family.invites.length >= family.maxMembers;
  const forSale = SKUS_FOR_SALE.includes('lifesnap_familia');

  const inviteCard = newInvite ? (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{t('Convite pronto')}</Text>
      <Text style={styles.code} selectable accessibilityLabel={t('Código do convite: {0}', newInvite.code.split('').join(' '))}>{newInvite.code}</Text>
      <Text style={styles.cardMeta}>
        {t('{0}Vale para uma pessoa, até {1}. Envie agora: por segurança, o código não aparece de novo.', t('Papel: {0}. ', ROLES[newInvite.role]?.label), expiryLabel(newInvite.expiresAt))}
      </Text>
      {button(t('Enviar convite'), onSend)}
    </View>
  ) : null;

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
      <Text style={styles.h1}>{t('Família')}</Text>
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {busy ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 8 }} /> : null}

      {!family ? (
        <>
          <Text style={styles.note}>{t('Em família, cada pessoa usa a própria conta e vê na agenda os compromissos que os outros compartilharem.')}</Text>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('Recebi um convite')}</Text>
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
            <Text style={styles.cardMeta}>{t('A família verá seu nome e só os compromissos que você escolher compartilhar.')}</Text>
            {button(t('Entrar na família'), onJoin, !code.trim())}
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('Quero convidar')}</Text>
            {state?.canCreate ? (
              <>
                <Text style={styles.cardMeta}>{t('Quem entrar poderá ver e editar o que for compartilhado.')}</Text>
                {button(t('Convidar pelo WhatsApp'), onQuickInvite)}
                <TextAction label={t('Escolher o que a pessoa poderá fazer')} onPress={() => setSheet('invite')} disabled={busy} />
              </>
            ) : (
              <>
                <Text style={styles.cardMeta}>{forSale ? t('Convidar pessoas faz parte do plano Família.') : t('Convidar pessoas faz parte do plano Família, que ainda não está à venda.')}</Text>
                {forSale ? button(t('Ver planos'), () => navigation?.navigate?.('Subscription')) : null}
              </>
            )}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.note}>
            {can(family.role, 'edit')
              ? t('Para dividir um compromisso, ligue “Compartilhar com a família” ao salvar ou editar.')
              : t('Seu papel é {0}. {1}', ROLES[myRole].label, ROLES[myRole].help)}
            {family.sharedAi && !owner ? t(' A leitura por IA usa o plano da família.') : ''}
          </Text>
          {inviteCard}
          <View style={[styles.card, styles.row]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{t('Mostrar quando estou ocupado')}</Text>
              <Text style={styles.cardMeta}>
                {t('Para “Encontrar um horário”. A família recebe só o início e o fim dos seus compromissos dos próximos 6 meses, sem título. Os marcados como “Só eu” ficam de fora.')}
              </Text>
            </View>
            <Switch value={availability} onValueChange={onAvailability} disabled={busy} accessibilityLabel={t('Mostrar quando estou ocupado')} />
          </View>
          <View style={[styles.card, styles.row]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{t('Permitir que pessoas de fora vejam minha agenda')}</Text>
              <Text style={styles.cardMeta}>
                {t('Só quem o responsável ou um administrador convidar, no período e no nível do convite. Nunca valores, links, observações ou comentários. O que não é compartilhado só aparece, como “Ocupado”, se o item acima estiver ligado.')}
              </Text>
            </View>
            <Switch value={externalOk} onValueChange={onExternal} disabled={busy} accessibilityLabel={t('Permitir que pessoas de fora vejam minha agenda')} />
          </View>
          {manages ? button(t('Visualizadores externos'), () => navigation?.navigate?.('Viewers')) : null}
          <Text style={styles.section}>
            {manages && family.maxMembers >= 2
              ? t('Membros · {0} de {1} vagas usadas', family.members.length + family.invites.length, family.maxMembers)
              : t('Membros ({0})', family.members.length)}
          </Text>
          {family.members.map((m) => {
            const opens = m.uid !== me?.uid && (canChangeRole(myRole, m.role) || canRemove(myRole, m.role));
            return (
              <Pressable
                key={m.uid}
                style={[styles.card, styles.row]}
                onPress={() => setSheet(m)}
                disabled={!opens || busy}
                accessibilityRole={opens ? 'button' : undefined}
                accessibilityLabel={`${m.displayName ?? t('Sem nome')}, ${ROLES[m.role]?.label}${opens ? t('. Mudar papel ou remover') : ''}`}
              >
                <View style={[styles.avatar, { backgroundColor: memberColor(m.uid) }]}>
                  <Text style={styles.avatarText}>{(m.displayName ?? '?').slice(0, 1).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{`${m.displayName ?? t('Sem nome')}${m.uid === me?.uid ? t(' (você)') : ''}`}</Text>
                  <Text style={styles.cardMeta}>{ROLES[m.role]?.label ?? t('Membro')}</Text>
                </View>
                {opens ? <Text style={styles.chevron}>›</Text> : null}
              </Pressable>
            );
          })}

          {manages ? (
            <>
              {family.invites.map((i) => (
                <View key={i.id} style={[styles.card, styles.row]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{t('Convite em aberto · {0}', ROLES[i.role]?.label)}</Text>
                    <Text style={styles.cardMeta}>{t('Vale até {0}', expiryLabel(i.expiresAt))}</Text>
                  </View>
                  <TextAction label={t('Cancelar')} hint={t('Cancelar este convite')} onPress={() => onCancelInvite(i)} disabled={busy} />
                </View>
              ))}
              {family.maxMembers < 2 ? (
                <Text style={styles.note}>{t('O plano Família não está ativo. A família continua, mas não dá para convidar.')}</Text>
              ) : full ? (
                <Text style={styles.note}>{t('Todas as vagas do plano estão usadas, contando os convites em aberto.')}</Text>
              ) : (
                <View>
                  {button(t('Chamar mais alguém pelo WhatsApp'), onQuickInvite)}
                  <TextAction label={t('Escolher o que a pessoa poderá fazer')} onPress={() => setSheet('invite')} disabled={busy} />
                </View>
              )}
            </>
          ) : null}

          <View style={{ marginTop: 16, alignItems: 'center' }}>
            <TextAction label={owner ? t('Encerrar a família') : t('Sair da família')} onPress={onLeave} disabled={busy} />
          </View>
        </>
      )}

      <Sheet
        visible={sheet !== null}
        title={sheet === 'invite' ? t('O que a pessoa poderá fazer?') : sheet?.displayName ?? t('Membro')}
        onClose={() => setSheet(null)}
      >
        {sheet === 'invite' || (sheet && canChangeRole(myRole, sheet.role))
          ? grantableRoles(myRole).map((role) => {
              const current = sheet !== 'invite' && sheet?.role === role;
              return (
                <Pressable
                  key={role}
                  style={[styles.role, current && styles.roleCurrent]}
                  onPress={() => (sheet === 'invite' ? onInvite(role) : sheet && onRole(sheet, role))}
                  accessibilityRole="button"
                  accessibilityState={{ selected: current }}
                  accessibilityLabel={`${ROLES[role].label}. ${ROLES[role].help}`}
                >
                  <Text style={styles.cardTitle}>{`${ROLES[role].label}${current ? ' ✓' : ''}`}</Text>
                  <Text style={styles.cardMeta}>{ROLES[role].help}</Text>
                </Pressable>
              );
            })
          : null}
        {sheet && sheet !== 'invite' && canRemove(myRole, sheet.role) ? (
          <TextAction label={t('Remover da família')} onPress={() => onRemove(sheet)} disabled={busy} danger />
        ) : null}
      </Sheet>
    </ScrollView>
  );
}

function TextAction({ label, hint, onPress, disabled, danger }: { label: string; hint?: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable style={styles.textAction} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={hint ?? label}>
      <Text style={[styles.textActionLabel, danger && styles.dangerLabel]}>{label}</Text>
    </Pressable>
  );
}

export default function FamilyScreen(props: any) {
  const signedIn = useGoogleAccount();
  if (!signedIn) {
    return <AccountGate title={t('Família')} text={t('Com a sua conta Google você convida quem mora com você e divide os compromissos. Os registros deste celular continuam aqui.')} navigation={props.navigation} />;
  }
  return <FamilyScreenContent {...props} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  h1: { color: colors.text, fontSize: 24, fontWeight: '800' },
  note: { color: colors.textMuted, marginTop: 4, marginBottom: 16, lineHeight: 20 },
  problem: { color: colors.warn, marginTop: 8, marginBottom: 8, lineHeight: 20 },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.onCategory, fontWeight: '800', fontSize: 16 },
  cardTitle: { color: colors.text, fontWeight: '700', fontSize: 16 },
  cardMeta: { color: colors.textMuted, marginTop: 4, fontSize: 13, lineHeight: 18 },
  code: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: 2, textAlign: 'center', marginVertical: 12 },
  input: { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 12, minHeight: 48, color: colors.text, paddingHorizontal: 12, fontSize: 18, letterSpacing: 1, marginTop: 10, marginBottom: 6 },
  primary: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  primaryText: { color: colors.onPrimary, fontWeight: '700', fontSize: 16 },
  disabled: { opacity: 0.5 },
  section: { color: colors.textSoft, fontWeight: '700', marginTop: 8, marginBottom: 8 },
  chevron: { color: colors.textMuted, fontSize: 24 },
  role: { borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8, minHeight: 48 },
  roleCurrent: { borderColor: colors.link },
  dangerLabel: { color: colors.dangerText },
  textAction: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 6 },
  textActionLabel: { color: colors.link, fontWeight: '700' },
});
