import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { canConfirm, highUncertaintyFields, type Category, type ExtractionV1 } from '@lifesnap/shared';
import { saveConfirmedRecord } from '../records/localRecords';
import { backupIfEnabled } from '../drive/autoBackup';
import { ensureSignedIn, getFirebaseAuth } from '../firebase';
import { api, type DemoMember, type RecordForAnalysis } from '../api';
import { aiUnavailable, manualExtraction, reviewMembers, type AiUnavailable } from '../review/reviewStart';

const CATEGORIES: { value: Category; label: string }[] = [
  { value: 'bill', label: 'Conta' },
  { value: 'prescription', label: 'Receita' },
  { value: 'school', label: 'Escola' },
  { value: 'other', label: 'Outro' },
];

const FIELD_LABELS: Record<string, string> = {
  category: 'Categoria',
  title: 'Título',
  dueDate: 'Data de vencimento',
  amountMinor: 'Valor (centavos)',
  currency: 'Moeda',
  assigneeHint: 'Pessoa sugerida',
  action: 'Ação',
};

export default function ReviewScreen({ route, navigation }: any) {
  const did: string = route?.params?.did ?? `doc-${Date.now()}`;
  const record: RecordForAnalysis | undefined = route?.params?.record;
  const [extraction, setExtraction] = useState<ExtractionV1 | null>(null);
  const [members, setMembers] = useState<DemoMember[]>([]);
  const [assigneeUid, setAssigneeUid] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [aiNote, setAiNote] = useState<AiUnavailable | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // The person responsible defaults to whoever is signed in; family members from the
      // server are optional, so the record can be saved even when the server is offline.
      const membersPromise = api.listMembers().then(r => r.members).catch(() => [] as DemoMember[]);
      let result: ExtractionV1;
      try {
        const res = await (record ? api.analyzeRecord(record) : api.extractDemo(did));
        result = res.extraction;
      } catch (e: unknown) {
        result = manualExtraction(record);
        if (!cancelled) setAiNote(aiUnavailable(e));
      }
      const user = getFirebaseAuth().currentUser;
      const fromServer = await membersPromise;
      if (cancelled) return;
      const mems = user ? reviewMembers(user, fromServer) : fromServer;
      setExtraction(result);
      setMembers(mems);
      if (mems.length > 0) setAssigneeUid(mems[0].uid);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [did, record]);

  const uncertainFields = useMemo(
    () => (extraction ? highUncertaintyFields(extraction) : []),
    [extraction]
  );

  const confirmable = useMemo(() => {
    if (!extraction || !assigneeUid) return false;
    // Title/date are required by the shared contract; demo extraction marks them
    // missing, so the user must fill them in before confirming.
    const edited: ExtractionV1 = {
      ...extraction,
      title: extraction.title.value
        ? extraction.title
        : { value: null, uncertainty: 'missing' },
    };
    return canConfirm(edited, [...uncertainFields]) && assigneeUid !== null;
  }, [extraction, assigneeUid, uncertainFields]);

  const toggleReviewed = (field: string) => {
    setReviewed((prev) => {
      const next = new Set(prev);
      if (next.has(field)) next.delete(field);
      else next.add(field);
      return next;
    });
    setExtraction((prev) =>
      prev
        ? {
            ...prev,
            [field]: { ...prev[field as keyof Omit<ExtractionV1, 'schemaVersion'>], uncertainty: 'low' },
          }
        : prev
    );
  };

  const setTitle = (value: string) =>
    setExtraction((prev) => (prev ? { ...prev, title: { value: value || null, uncertainty: value ? 'low' : 'missing' } } : prev));
  const setDueDate = (value: string) =>
    setExtraction((prev) => (prev ? { ...prev, dueDate: { value: value || null, uncertainty: value ? 'low' : 'missing' } } : prev));

  const onConfirm = async () => {
    if (!extraction) return;
    if (!extraction.title.value || !extraction.dueDate.value) {
      Alert.alert('Campos obrigatórios', 'Preencha título e data antes de confirmar.');
      return;
    }
    if (!assigneeUid) {
      Alert.alert('Responsável', 'Selecione um membro da família como responsável.');
      return;
    }
    setSaving(true);
    try {
      if (record) {
        // Records analyzed by the server-side AI are stored only on this phone.
        const uid = await ensureSignedIn();
        await saveConfirmedRecord({
          id: did, source: record.kind, extraction, reviewedUncertainFields: uncertainFields,
          assigneeUid, confirmedBy: uid,
        });
        backupIfEnabled();
      } else {
        await api.confirmDemo(did, uncertainFields, assigneeUid);
      }
      Alert.alert('Confirmado', 'O registro foi salvo.', [
        { text: 'OK', onPress: () => navigation.popToTop() },
      ]);
    } catch (e: any) {
      Alert.alert('Falha ao confirmar', e?.message ?? 'Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator style={{ marginTop: 48 }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 96 }}>
        <Text style={styles.h1}>{aiNote ? 'Preencher registro' : 'Revisar extração'}</Text>
        {aiNote ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{aiNote.message}</Text>
            {aiNote.reason === 'subscription' ? (
              <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Subscription')}>
                <Text style={styles.bannerLink}>Ver assinatura</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <Text style={styles.note}>
            Os campos marcados em amarelo têm baixa confiança. Revise cada um antes de confirmar.
          </Text>
        )}

        <Text style={styles.label}>Categoria</Text>
        <View style={styles.chips}>
          {CATEGORIES.map((c) => (
            <Pressable
              key={c.value}
              style={[styles.chip, extraction?.category.value === c.value && styles.chipActive]}
              onPress={() =>
                setExtraction((prev) =>
                  prev ? { ...prev, category: { value: c.value, uncertainty: 'low' } } : prev
                )
              }
            >
              <Text style={styles.chipText}>{c.label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Título *</Text>
        <TextInput
          style={styles.input}
          value={extraction?.title.value ?? ''}
          onChangeText={setTitle}
          placeholder="Ex.: Conta de luz"
          placeholderTextColor="#5b6280"
        />

        <Text style={styles.label}>Data de vencimento * (AAAA-MM-DD)</Text>
        <TextInput
          style={styles.input}
          value={extraction?.dueDate.value ?? ''}
          onChangeText={setDueDate}
          placeholder="2026-01-10"
          placeholderTextColor="#5b6280"
        />

        {uncertainFields.length > 0 && (
          <>
            <Text style={styles.label}>Campos com incerteza alta</Text>
            {uncertainFields.map((f) => (
              <Pressable key={f} style={styles.reviewRow} onPress={() => toggleReviewed(f)}>
                <Text style={styles.reviewCheck}>{reviewed.has(f) ? '☑' : '☐'}</Text>
                <Text style={styles.reviewText}>{FIELD_LABELS[f] ?? f}</Text>
              </Pressable>
            ))}
          </>
        )}

        <Text style={styles.label}>Responsável *</Text>
        {members.length === 0 && (
          <Text style={styles.note}>Nenhum membro ativo encontrado na família.</Text>
        )}
        {members.map((m) => (
          <Pressable
            key={m.uid}
            style={[styles.memberRow, assigneeUid === m.uid && styles.chipActive]}
            onPress={() => setAssigneeUid(m.uid)}
          >
            <Text style={styles.chipText}>
              {m.displayName ?? m.uid} · {m.role}
            </Text>
          </Pressable>
        ))}

        <Pressable
          style={[styles.confirmBtn, (!confirmable || saving) && { opacity: 0.5 }]}
          onPress={onConfirm}
          disabled={!confirmable || saving}
        >
          <Text style={styles.confirmBtnText}>
            {saving ? 'Salvando…' : 'Confirmar evento'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0f1220' },
  h1: { color: '#fff', fontSize: 22, fontWeight: '800', marginBottom: 4 },
  banner: { backgroundColor: '#2a2414', borderColor: '#6b5a1e', borderWidth: 1, borderRadius: 10, padding: 12, marginVertical: 8 },
  bannerText: { color: '#f2e3b3', fontSize: 14, lineHeight: 20 },
  bannerLink: { color: '#ffd166', fontSize: 15, fontWeight: '700', marginTop: 8, textDecorationLine: 'underline' },
  note: { color: '#9aa0b4', fontSize: 13, marginVertical: 8, lineHeight: 18 },
  label: { color: '#cdd3ea', fontWeight: '700', marginTop: 16, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: '#1a1f33',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipActive: { backgroundColor: '#5b6cff' },
  chipText: { color: '#fff', fontWeight: '600' },
  input: {
    backgroundColor: '#1a1f33',
    borderRadius: 10,
    color: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  reviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#332b17',
    borderColor: '#d8b64c',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  reviewCheck: { color: '#d8b64c', fontSize: 18, marginRight: 10 },
  reviewText: { color: '#f2e6c0', fontWeight: '600' },
  memberRow: {
    backgroundColor: '#1a1f33',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  confirmBtn: {
    backgroundColor: '#2ecc71',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 24,
  },
  confirmBtnText: { color: '#04240f', fontSize: 16, fontWeight: '800' },
});
