import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { DemoMember } from '../api';

export default function FamilyScreen({ route }: any) {
  const members: DemoMember[] = route?.params?.members ?? [];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={styles.h1}>Família</Text>
        <Text style={styles.note}>
          Convites e gestão de membros chegam nas próximas versões. Por enquanto, veja quem
          pode receber eventos atribuídos.
        </Text>

        {members.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Nenhum membro carregado</Text>
            <Text style={styles.cardMeta}>
              Rode os emuladores e capture um documento para popular a família demo.
            </Text>
          </View>
        ) : (
          members.map((m) => (
            <View key={m.uid} style={styles.card}>
              <Text style={styles.cardTitle}>{m.displayName ?? 'Sem nome'}</Text>
              <Text style={styles.cardMeta}>
                {m.role === 'owner' ? 'Proprietário' : 'Membro'} · uid {m.uid.slice(0, 8)}…
              </Text>
            </View>
          ))
        )}

        <View style={styles.privacyCard}>
          <Text style={styles.privacyTitle}>Privacidade</Text>
          <Text style={styles.cardMeta}>
            Este protótipo usa apenas dados sintéticos e emuladores locais. Nenhuma promessa
            de privacidade é feita até a revisão legal do produto.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0f1220' },
  h1: { color: '#fff', fontSize: 24, fontWeight: '800' },
  note: { color: '#9aa0b4', marginTop: 4, marginBottom: 16, lineHeight: 18 },
  card: {
    backgroundColor: '#1a1f33',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  cardTitle: { color: '#fff', fontWeight: '700' },
  cardMeta: { color: '#9aa0b4', marginTop: 2, fontSize: 12 },
  privacyCard: {
    backgroundColor: '#151930',
    borderColor: '#2d355c',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginTop: 16,
  },
  privacyTitle: { color: '#cdd3ea', fontWeight: '800', marginBottom: 4 },
});
