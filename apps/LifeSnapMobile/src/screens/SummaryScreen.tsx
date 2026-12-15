import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, type DemoDocument } from '../api';

const CATEGORY_LABELS: Record<string, string> = {
  bill: 'Contas',
  prescription: 'Saúde',
  school: 'Escola',
  other: 'Outros',
};

interface SummaryItem {
  id: string;
  title: string;
  dueDate: string | null;
  categoryLabel: string;
}

export default function SummaryScreen() {
  const [documents, setDocuments] = useState<DemoDocument[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listDocuments()
      .then((r) => !cancelled && setDocuments(r.documents))
      .catch(() => !cancelled && setDocuments([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const items: SummaryItem[] = useMemo(() => {
    if (!documents) return [];
    // Demo scaffold: confirmed documents become synthetic summary entries.
    return documents
      .filter((d) => d.status === 'confirmed')
      .map((d) => ({
        id: d.id,
        title: `Evento confirmado (${d.id})`,
        dueDate: null,
        categoryLabel: 'A confirmar na tela de revisão',
      }));
  }, [documents]);

  const today = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={styles.h1}>Resumo da manhã</Text>
        <Text style={styles.date}>{today}</Text>

        {documents === null ? (
          <ActivityIndicator style={{ marginTop: 32 }} />
        ) : items.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Tudo em dia ✨</Text>
            <Text style={styles.emptyText}>
              Nenhum item pendente hoje. Novos documentos capturados aparecerão aqui depois
              de confirmados.
            </Text>
          </View>
        ) : (
          items.map((item) => (
            <View key={item.id} style={styles.card}>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardMeta}>
                {item.categoryLabel}
                {item.dueDate ? ` · vence ${item.dueDate}` : ''}
              </Text>
            </View>
          ))
        )}

        <Text style={styles.disclaimer}>
          Protótipo com dados sintéticos conectado apenas aos emuladores do Firebase.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

void CATEGORY_LABELS;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0f1220' },
  h1: { color: '#fff', fontSize: 24, fontWeight: '800' },
  date: { color: '#9aa0b4', marginTop: 2, marginBottom: 16, textTransform: 'capitalize' },
  card: {
    backgroundColor: '#1a1f33',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  cardTitle: { color: '#fff', fontWeight: '700' },
  cardMeta: { color: '#9aa0b4', marginTop: 2, fontSize: 12 },
  emptyCard: {
    backgroundColor: '#16351f',
    borderColor: '#2ecc71',
    borderWidth: 1,
    borderRadius: 14,
    padding: 18,
  },
  emptyTitle: { color: '#7ef0a8', fontWeight: '800', fontSize: 16 },
  emptyText: { color: '#c6e9cf', marginTop: 6, lineHeight: 18 },
  disclaimer: { color: '#5b6280', fontSize: 12, marginTop: 24 },
});
