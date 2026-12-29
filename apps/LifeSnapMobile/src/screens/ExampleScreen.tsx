import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../ui/theme';

const FIELDS: Array<[string, string]> = [
  ['Título', 'Reunião de pais'],
  ['Data', 'Quinta-feira, 15 de abril'],
  ['Hora', '19:00'],
  ['Local', 'Escola, sala 3'],
];

/** A made-up school note and what the AI reads from it. Nothing is sent or saved. */
export default function ExampleScreen({ navigation }: any) {
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={styles.label}>O bilhete</Text>
        <View style={styles.paper}>
          <Text style={styles.paperText}>
            Senhores pais, a reunião do 3º ano será na quinta-feira, 15 de abril, às 19h, na sala 3. Contamos com a sua presença.
          </Text>
        </View>
        <Text style={styles.label}>O que a IA lê</Text>
        {FIELDS.map(([name, value]) => (
          <View key={name} style={styles.field}>
            <Text style={styles.fieldName}>{name}</Text>
            <Text style={styles.fieldValue}>{value}</Text>
          </View>
        ))}
        <Text style={styles.note}>Você confere, corrige o que quiser e só então salva. Este é um exemplo, nada foi salvo.</Text>
        <Pressable style={styles.button} onPress={() => navigation.goBack()} accessibilityRole="button">
          <Text style={styles.buttonText}>Voltar e fotografar o meu</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  label: { color: colors.textMuted, fontWeight: '700', marginBottom: 8, marginTop: 8 },
  paper: { backgroundColor: '#FDF8EC', borderRadius: 12, padding: 18, marginBottom: 12 },
  paperText: { color: '#2B2A26', fontSize: 16, lineHeight: 25 },
  field: { backgroundColor: colors.surface, borderRadius: 12, padding: 12, marginBottom: 8 },
  fieldName: { color: colors.textMuted, fontSize: 12 },
  fieldValue: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 2 },
  note: { color: colors.textSoft, lineHeight: 21, marginTop: 8 },
  button: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  buttonText: { color: colors.onPrimary, fontWeight: '700', fontSize: 16 },
});
