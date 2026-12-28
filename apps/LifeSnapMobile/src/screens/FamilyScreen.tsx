import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { api, type DemoMember, type FamilyInvite } from '../api';
import { SKUS_FOR_SALE } from '../billing/playBilling';
import { expiryLabel, familyProblem, inviteMessage } from '../family/familyMessages';
import { readFamilyState, type FamilyState } from '../family/familyStore';
import { syncFamily } from '../family/familySync';
import { getFirebaseAuth } from '../firebase';
import { colors, memberColor } from '../ui/theme';

/** Family: join with a code, see who is in it and, for the person responsible, invite and remove people. */
export default function FamilyScreen({ navigation }: { navigation?: any }) {
  const [state, setState] = useState<FamilyState | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  /** Only this phone, only now: the server cannot show the code again. */
  const [newInvite, setNewInvite] = useState<{ inviteId: string; code: string; expiresAt: number } | null>(null);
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
      { text: 'Cancelar', style: 'cancel' },
      { text: label, style: 'destructive', onPress: () => run('Não foi possível concluir', async () => { await action(); }) },
    ]);

  const onJoin = () => run('Não foi possível entrar', async () => {
    await api.acceptFamilyInvite(code.trim());
    setCode('');
  });
  const onInvite = () => run('Não foi possível convidar', async () => setNewInvite(await api.createFamilyInvite()));
  const onSend = () => {
    if (newInvite) Share.share({ message: inviteMessage(newInvite.code, newInvite.expiresAt) }).catch(() => undefined);
  };
  const onRemove = (m: DemoMember) =>
    confirm(`Remover ${m.displayName ?? 'esta pessoa'}?`, 'A pessoa perde o acesso na hora, e os compromissos que ela compartilhou saem da agenda da família.', 'Remover',
      () => api.removeFamilyMember(m.uid));
  const onCancelInvite = (invite: FamilyInvite) =>
    run('Não foi possível cancelar', async () => {
      await api.revokeFamilyInvite(invite.id);
      if (newInvite?.inviteId === invite.id) setNewInvite(null);
    });

  const family = state?.info ?? null;
  const owner = family?.role === 'owner';
  const onLeave = () =>
    confirm(
      owner ? 'Encerrar a família?' : 'Sair da família?',
      owner
        ? 'Todos perdem o acesso, e os compromissos compartilhados são apagados do servidor. Cada pessoa mantém no celular os que ela mesma registrou.'
        : 'Você deixa de ver os compromissos da família, e os que você compartilhou saem da agenda dela. Seus registros continuam no seu celular.',
      owner ? 'Encerrar' : 'Sair',
      async () => {
        await api.leaveFamily();
        setNewInvite(null);
      },
    );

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
      <Text style={styles.cardTitle}>Convite pronto</Text>
      <Text style={styles.code} selectable accessibilityLabel={`Código do convite: ${newInvite.code.split('').join(' ')}`}>{newInvite.code}</Text>
      <Text style={styles.cardMeta}>
        Vale para uma pessoa, até {expiryLabel(newInvite.expiresAt)}. Envie agora: por segurança, o código não aparece de novo.
      </Text>
      {button('Enviar convite', onSend)}
    </View>
  ) : null;

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
      <Text style={styles.h1}>Família</Text>
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {busy ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 8 }} /> : null}

      {!family ? (
        <>
          <Text style={styles.note}>Em família, cada pessoa usa a própria conta e vê na agenda os compromissos que os outros compartilharem.</Text>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Recebi um convite</Text>
            <TextInput
              style={styles.input}
              value={code}
              onChangeText={setCode}
              placeholder="XXXX-XXXX-XXXX"
              placeholderTextColor={colors.placeholder}
              autoCapitalize="characters"
              autoCorrect={false}
              accessibilityLabel="Código do convite"
            />
            <Text style={styles.cardMeta}>A família verá seu nome e só os compromissos que você escolher compartilhar.</Text>
            {button('Entrar na família', onJoin, !code.trim())}
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Quero convidar</Text>
            {state?.canCreate ? (
              <>
                <Text style={styles.cardMeta}>Crie um código e envie a quem você quer na família.</Text>
                {button('Criar convite', onInvite)}
              </>
            ) : (
              <>
                <Text style={styles.cardMeta}>{forSale ? 'Convidar pessoas faz parte do plano Família.' : 'Convidar pessoas faz parte do plano Família, que ainda não está à venda.'}</Text>
                {forSale ? button('Ver planos', () => navigation?.navigate?.('Subscription')) : null}
              </>
            )}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.note}>
            Cada pessoa tem uma cor na agenda. Para dividir um compromisso, ligue “Compartilhar com a família” ao salvar ou editar.
            {family.sharedAi && !owner ? ' A leitura por IA usa o plano da família.' : ''}
          </Text>
          {inviteCard}
          {family.members.map((m) => (
            <View key={m.uid} style={[styles.card, styles.row]}>
              <View style={[styles.avatar, { backgroundColor: memberColor(m.uid) }]}>
                <Text style={styles.avatarText}>{(m.displayName ?? '?').slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{`${m.displayName ?? 'Sem nome'}${m.uid === me?.uid ? ' (você)' : ''}`}</Text>
                <Text style={styles.cardMeta}>{m.role === 'owner' ? 'Responsável pela família' : 'Membro'}</Text>
              </View>
              {owner && m.uid !== me?.uid ? <TextAction label="Remover" hint={`Remover ${m.displayName ?? 'esta pessoa'}`} onPress={() => onRemove(m)} disabled={busy} /> : null}
            </View>
          ))}

          {owner ? (
            <>
              {family.invites.map((i) => (
                <View key={i.id} style={[styles.card, styles.row]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>Convite em aberto</Text>
                    <Text style={styles.cardMeta}>Vale até {expiryLabel(i.expiresAt)}</Text>
                  </View>
                  <TextAction label="Cancelar" hint="Cancelar este convite" onPress={() => onCancelInvite(i)} disabled={busy} />
                </View>
              ))}
              {family.maxMembers < 2 ? (
                <Text style={styles.note}>Seu plano Família não está ativo. A família continua, mas não dá para convidar.</Text>
              ) : full ? (
                <Text style={styles.note}>{`Seu plano cobre até ${family.maxMembers} pessoas, contando os convites em aberto.`}</Text>
              ) : (
                button('Convidar outra pessoa', onInvite)
              )}
            </>
          ) : null}

          <View style={{ marginTop: 16, alignItems: 'center' }}>
            <TextAction label={owner ? 'Encerrar a família' : 'Sair da família'} onPress={onLeave} disabled={busy} />
          </View>
        </>
      )}
    </ScrollView>
  );
}

function TextAction({ label, hint, onPress, disabled }: { label: string; hint?: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable style={styles.textAction} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={hint ?? label}>
      <Text style={styles.textActionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  h1: { color: colors.text, fontSize: 24, fontWeight: '800' },
  note: { color: colors.textMuted, marginTop: 4, marginBottom: 16, lineHeight: 20 },
  problem: { color: colors.warn, marginTop: 8, marginBottom: 8, lineHeight: 20 },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#151930', fontWeight: '800', fontSize: 16 },
  cardTitle: { color: colors.text, fontWeight: '700', fontSize: 16 },
  cardMeta: { color: colors.textMuted, marginTop: 4, fontSize: 13, lineHeight: 18 },
  code: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: 2, textAlign: 'center', marginVertical: 12 },
  input: { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 12, minHeight: 48, color: colors.text, paddingHorizontal: 12, fontSize: 18, letterSpacing: 1, marginTop: 10, marginBottom: 6 },
  primary: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  primaryText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  disabled: { opacity: 0.5 },
  textAction: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 6 },
  textActionLabel: { color: colors.link, fontWeight: '700' },
});
