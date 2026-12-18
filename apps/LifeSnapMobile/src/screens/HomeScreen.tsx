import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, type DemoDocument, type DemoMember } from '../api';
import { ensureSignedIn, getFirebaseAuth } from '../firebase';
import { signOutGoogle } from '../auth/googleAccount';
import { listLocalRecords, type LocalRecord } from '../records/localRecords';

const STATUS_LABELS: Record<string, string> = {
  uploading: 'Enviando…',
  extracting: 'Extraindo dados…',
  pending: 'Aguardando revisão',
  confirmed: 'Confirmado ✓',
  deleting: 'Excluindo…',
};

export default function HomeScreen({ navigation }: { navigation: any }) {
  const [documents, setDocuments] = useState<DemoDocument[]>([]);
  const [members, setMembers] = useState<DemoMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [uid, setUid] = useState<string | null>(null);
  const [records, setRecords] = useState<LocalRecord[]>([]);

  const load = useCallback(async () => {
    listLocalRecords().then(setRecords).catch(() => undefined);
    // Records live on the phone; the server only holds the family list and
    // the AI analysis. If the server can't be reached (offline, or functions
    // not deployed yet) the home screen still works with the local records.
    const [docs, mems] = await Promise.allSettled([api.listDocuments(), api.listMembers()]);
    if (docs.status === 'fulfilled') setDocuments(docs.value.documents);
    if (mems.status === 'fulfilled') setMembers(mems.value.members);
    setLoading(false);
  }, []);

  useEffect(() => navigation.addListener?.('focus', load), [navigation, load]);

  useEffect(() => {
    ensureSignedIn().then(setUid).catch(() => setLoading(false));
    load();
  }, [load]);

  const onSignOut = useCallback(() => {
    Alert.alert('Sair da conta', 'Seus registros continuam guardados neste celular.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sair', onPress: () => signOutGoogle(getFirebaseAuth()).catch(() => undefined) },
    ]);
  }, []);

  const onCapture = useCallback(() => navigation.navigate('Capture'), [navigation]);

  const onDelete = useCallback((did: string) => {
    Alert.alert('Excluir documento', 'Os dados extraídos serão removidos permanentemente.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteDemo(did);
            load();
          } catch (e: any) {
            Alert.alert('Falha ao excluir', e?.message ?? 'Tente novamente.');
          }
        },
      },
    ]);
  }, [load]);

  const renderItem = useCallback(
    ({ item }: { item: DemoDocument }) => (
      <View style={styles.card}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{item.id}</Text>
          <Text style={styles.cardStatus}>
            {STATUS_LABELS[item.status] ?? item.status}
            {item.cleanupStatus ? ` · limpeza: ${item.cleanupStatus}` : ''}
          </Text>
        </View>
        {item.status === 'pending' && (
          <Pressable
            style={styles.smallBtn}
            onPress={() => navigation.navigate('Review', { did: item.id })}
          >
            <Text style={styles.smallBtnText}>Revisar</Text>
          </Pressable>
        )}
        {item.status !== 'deleting' && (
          <Pressable style={styles.smallBtnDanger} onPress={() => onDelete(item.id)}>
            <Text style={styles.smallBtnText}>Excluir</Text>
          </Pressable>
        )}
      </View>
    ),
    [navigation, onDelete]
  );

  const summaryCount = useMemo(
    () => documents.filter((d) => d.status === 'confirmed').length,
    [documents]
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>LifeSnap</Text>
          <View style={styles.headerActions}>
            <Pressable onPress={() => navigation.navigate('Subscription')} accessibilityRole="button">
              <Text style={styles.signOut}>Assinatura</Text>
            </Pressable>
            <Pressable onPress={onSignOut} accessibilityRole="button">
              <Text style={styles.signOut}>Sair</Text>
            </Pressable>
          </View>
        </View>
        <Text style={styles.subtitle}>
          {uid ? accountLabel() : 'Entrando…'} ·{' '}
          {members.length} membro(s) · {summaryCount + records.length} confirmado(s)
        </Text>
      </View>

      <FlatList
        data={documents}
        keyExtractor={(d) => d.id}
        renderItem={renderItem}
        ListHeaderComponent={
          records.length > 0 ? (
            <View>
              <Text style={styles.sectionTitle}>Meus registros</Text>
              {records.slice(0, 20).map((r) => (
                <View key={r.id} style={styles.card}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{r.title}</Text>
                    <Text style={styles.cardStatus}>
                      {r.dueDate.split('-').reverse().join('/')}
                      {r.action ? ` · ${r.action}` : ''}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={{ marginTop: 32 }} />
          ) : records.length > 0 ? undefined : (
            <Text style={styles.empty}>
              Nenhum documento ainda. Toque em “Registrar” para começar.
            </Text>
          )
        }
        contentContainerStyle={{ paddingBottom: 140 }}
      />

      <View style={styles.bottomBar}>
        <Pressable style={styles.captureBtn} onPress={onCapture}>
          <Text style={styles.captureBtnText}>📷 Registrar</Text>
        </Pressable>
        <View style={styles.secondaryRow}>
          <Pressable
            style={styles.secondaryBtn}
            onPress={() => navigation.navigate('Agenda')}
          >
            <Text style={styles.secondaryBtnText}>Agenda</Text>
          </Pressable>
          <Pressable
            style={styles.secondaryBtn}
            onPress={() => navigation.navigate('Summary')}
          >
            <Text style={styles.secondaryBtnText}>Resumo</Text>
          </Pressable>
          <Pressable
            style={styles.secondaryBtn}
            onPress={() => navigation.navigate('Family', { members })}
          >
            <Text style={styles.secondaryBtnText}>Família</Text>
          </Pressable>
          <Pressable
            style={styles.secondaryBtn}
            onPress={() => navigation.navigate('Backup')}
          >
            <Text style={styles.secondaryBtnText}>Drive</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

function accountLabel(): string {
  const user = getFirebaseAuth().currentUser;
  if (!user) return 'Entrando…';
  return user.email ?? (user.isAnonymous ? 'Sessão de teste' : 'Conta Google');
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  signOut: { color: '#8f9bff', fontSize: 14 },
  safe: { flex: 1, backgroundColor: '#0f1220' },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  title: { color: '#fff', fontSize: 28, fontWeight: '800' },
  subtitle: { color: '#9aa0b4', marginTop: 4, fontSize: 13 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a1f33',
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 14,
    padding: 14,
  },
  cardTitle: { color: '#fff', fontWeight: '700' },
  sectionTitle: { color: '#fff', fontSize: 17, fontWeight: '700', marginHorizontal: 16, marginTop: 12 },
  cardStatus: { color: '#9aa0b4', marginTop: 2, fontSize: 12 },
  smallBtn: {
    backgroundColor: '#2d355c',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginLeft: 8,
  },
  smallBtnDanger: {
    backgroundColor: '#5c2d35',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginLeft: 8,
  },
  smallBtnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  empty: { color: '#9aa0b4', textAlign: 'center', marginTop: 48, paddingHorizontal: 32 },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#151930',
    padding: 12,
    gap: 8,
    borderTopColor: '#2d355c',
    borderTopWidth: 1,
  },
  captureBtn: {
    backgroundColor: '#5b6cff',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  captureBtnText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  headerActions: { flexDirection: 'row', gap: 16 },
  secondaryRow: { flexDirection: 'row', gap: 6 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: '#2d355c',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: { color: '#cdd3ea', fontWeight: '600' },
});
