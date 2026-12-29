import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { api, type DemoDocument } from '../api';
import { getFirebaseAuth } from '../firebase';
import { signOutGoogle } from '../auth/googleAccount';
import { forgetFamily } from '../family/familySync';
import { useGoogleAccount } from '../auth/session';
import { hidesReminderContent, setHideReminderContent } from '../reminders/reminderPrivacy';
import { rescheduleReminders } from '../reminders/reminders';
import { colors } from '../ui/theme';
import { t } from '../i18n';

/** Everything that is not used every day: account, subscription, Drive backup, documents waiting on the server. */
export default function MoreScreen({ navigation }: { navigation: any }) {
  const [pending, setPending] = useState<DemoDocument[]>([]);

  const load = useCallback(() => {
    api.listDocuments()
      .then((r) => setPending(r.documents.filter((d) => d.status === 'pending')))
      .catch(() => setPending([]));
  }, []);

  useEffect(() => {
    load();
    return navigation?.addListener?.('focus', load);
  }, [navigation, load]);

  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    hidesReminderContent().then(setHidden);
  }, []);
  const onHide = (on: boolean) => {
    setHidden(on);
    setHideReminderContent(on).then(() => rescheduleReminders()).catch(() => setHidden(!on));
  };

  const user = getFirebaseAuth().currentUser;
  const signedIn = useGoogleAccount();
  const account = signedIn ? user?.email ?? (user?.isAnonymous ? t('Sessão de teste') : t('Conta Google')) : t('Sem conta: tudo fica neste celular');

  const onSignOut = () =>
    Alert.alert(t('Sair da conta'), t('Seus registros continuam guardados neste celular.'), [
      { text: t('Cancelar'), style: 'cancel' },
      { text: t('Sair'), onPress: () => signOutGoogle(getFirebaseAuth()).then(forgetFamily).catch(() => undefined) },
    ]);

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
      <Text style={styles.h1}>{t('Mais')}</Text>
      <Text style={styles.account}>{account}</Text>

      {pending.length > 0 ? (
        <>
          <Text style={styles.section}>{t('Aguardando revisão ({0})', pending.length)}</Text>
          {pending.map((d, i) => (
            <Pressable
              key={d.id}
              style={styles.item}
              onPress={() => navigation.navigate('Review', { did: d.id })}
              accessibilityRole="button"
            >
              <Text style={styles.itemTitle}>{t('Documento enviado {0}', i + 1)}</Text>
              <Text style={styles.itemSub}>{t('Toque para revisar e salvar na agenda')}</Text>
            </Pressable>
          ))}
        </>
      ) : null}

      <Text style={styles.section}>{t('De outras famílias')}</Text>
      <Item title={t('Agendas que acompanho')} sub={t('Ver a agenda para a qual convidaram você')} onPress={() => navigation.navigate('Viewing')} />

      <Text style={styles.section}>{t('Avisos')}</Text>
      <View style={[styles.item, styles.toggle]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle}>{t('Esconder o conteúdo dos avisos')}</Text>
          <Text style={styles.itemSub}>{t('O aviso diz só que há um lembrete, sem nome, valor nem horário.')}</Text>
        </View>
        <Switch value={hidden} onValueChange={onHide} accessibilityLabel={t('Esconder o conteúdo dos avisos')} />
      </View>

      <Text style={styles.section}>{t('Conta')}</Text>
      <Item title={t('Assinatura')} sub={t('Planos da leitura por IA')} onPress={() => navigation.navigate('Subscription')} />
      <Item title={t('Cópia no Google Drive')} sub={t('Guarde seus registros na sua conta')} onPress={() => navigation.navigate(t('Backup'))} />
      <Item title={t('Privacidade e conta')} sub={t('Política, consentimento da IA e excluir conta')} onPress={() => navigation.navigate('Privacy')} />
      {signedIn ? (
        <Item title={t('Sair')} sub={t('Os registros ficam no celular')} onPress={onSignOut} />
      ) : (
        <Item title={t('Entrar com o Google')} sub={t('Para assinar, usar a família e o backup')} onPress={() => navigation.navigate('SignIn')} />
      )}
    </ScrollView>
  );
}

function Item({ title, sub, onPress }: { title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable style={styles.item} onPress={onPress} accessibilityRole="button">
      <Text style={styles.itemTitle}>{title}</Text>
      <Text style={styles.itemSub}>{sub}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  h1: { color: colors.text, fontSize: 24, fontWeight: '800' },
  account: { color: colors.textMuted, marginTop: 4 },
  section: { color: colors.textSoft, fontWeight: '700', marginTop: 24, marginBottom: 4 },
  item: { backgroundColor: colors.surface, borderRadius: 12, padding: 14, marginTop: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemTitle: { color: colors.text, fontWeight: '700', fontSize: 16 },
  itemSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
});
