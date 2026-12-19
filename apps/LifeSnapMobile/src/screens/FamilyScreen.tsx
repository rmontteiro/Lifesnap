import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { DemoMember } from '../api';
import { getFirebaseAuth } from '../firebase';
import { reviewMembers } from '../review/reviewStart';
import { colors, memberColor } from '../ui/theme';

/** Who can be responsible for a record. Each person has a colour, shown on their items in the agenda. */
export default function FamilyScreen({ route }: any) {
  const fromServer: DemoMember[] = route?.params?.members ?? [];
  const user = getFirebaseAuth().currentUser;
  const members = user ? reviewMembers(user, fromServer) : fromServer;

  return (
    <ScrollView style={styles.safe} contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
      <Text style={styles.h1}>Família</Text>
      <Text style={styles.note}>
        Cada pessoa tem uma cor. Ao salvar um registro, escolha o responsável em “Mais detalhes”. Convites para a
        família chegam nas próximas versões.
      </Text>

      {members.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Só você por enquanto</Text>
          <Text style={styles.cardMeta}>Seus registros ficam com você como responsável.</Text>
        </View>
      ) : (
        members.map((m) => (
          <View key={m.uid} style={[styles.card, styles.row]}>
            <View style={[styles.avatar, { backgroundColor: memberColor(m.uid) }]}>
              <Text style={styles.avatarText}>{(m.displayName ?? '?').slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{m.displayName ?? 'Sem nome'}</Text>
              <Text style={styles.cardMeta}>{m.role === 'owner' ? 'Responsável pela conta' : 'Membro'}</Text>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  h1: { color: colors.text, fontSize: 24, fontWeight: '800' },
  note: { color: colors.textMuted, marginTop: 4, marginBottom: 16, lineHeight: 18 },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#151930', fontWeight: '800', fontSize: 16 },
  cardTitle: { color: colors.text, fontWeight: '700' },
  cardMeta: { color: colors.textMuted, marginTop: 2, fontSize: 12 },
});
