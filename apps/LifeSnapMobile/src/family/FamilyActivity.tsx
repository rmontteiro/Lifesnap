import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { api, type FamilyChange } from '../api';
import { colors, memberColor } from '../ui/theme';
import { expiryLabel } from './familyMessages';
import type { FamilyState } from './familyStore';
import { can } from './roles';

export const MAX_COMMENT_CHARS = 500;

const ACTIONS: Record<FamilyChange['action'], string> = {
  shared: 'compartilhou',
  edited: 'editou',
  rescheduled: 'reagendou',
  done: 'marcou como feito',
  undone: 'desmarcou como feito',
};

/** Comments and history of a shared item. Everybody in the family sees both. */
export function FamilyActivity({ eventId, family, busy, run }: {
  eventId: string;
  family: FamilyState;
  busy: boolean;
  /** Runs an action on the server and refreshes; false when it failed. */
  run: (action: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [text, setText] = useState('');
  const { comments = [], history = [] } = family.activity?.[eventId] ?? {};
  const role = family.info?.role;
  const nameOf = (uid: string) =>
    uid === family.uid ? 'Você' : family.info?.members.find((m) => m.uid === uid)?.displayName ?? 'Alguém que saiu da família';

  const send = async () => {
    if (await run(() => api.addFamilyComment(eventId, text.trim()))) setText('');
  };

  return (
    <View>
      <Text style={styles.section}>Comentários da família</Text>
      {comments.length === 0 ? <Text style={styles.hint}>Nenhum comentário ainda.</Text> : null}
      {comments.map((c) => (
        <View key={c.id} style={[styles.comment, { borderLeftColor: memberColor(c.uid) }]}>
          <Text style={styles.meta}>{`${nameOf(c.uid)} · ${expiryLabel(c.at)}`}</Text>
          <Text style={styles.text}>{c.text}</Text>
          {c.uid === family.uid || can(role, 'manage') ? (
            <Pressable
              style={styles.link}
              onPress={() => run(() => api.deleteFamilyComment(eventId, c.id))}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={`Apagar comentário de ${nameOf(c.uid)}`}
            >
              <Text style={styles.linkText}>Apagar</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
      {can(role, 'comment') ? (
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="Escreva para a família"
            placeholderTextColor={colors.placeholder}
            accessibilityLabel="Comentário para a família"
            maxLength={MAX_COMMENT_CHARS}
            multiline
          />
          <Pressable
            style={[styles.send, (busy || !text.trim()) && { opacity: 0.5 }]}
            onPress={send}
            disabled={busy || !text.trim()}
            accessibilityRole="button"
            accessibilityLabel="Enviar comentário"
          >
            <Text style={styles.sendText}>Enviar</Text>
          </Pressable>
        </View>
      ) : null}

      {history.length > 0 ? <Text style={styles.section}>Histórico</Text> : null}
      {[...history].reverse().map((h, i) => (
        <Text key={`${h.at}-${i}`} style={styles.history}>{`${expiryLabel(h.at)} · ${nameOf(h.uid)} ${ACTIONS[h.action] ?? 'alterou'}`}</Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 24, marginBottom: 8 },
  hint: { color: colors.textMuted, lineHeight: 20 },
  comment: { backgroundColor: colors.surface, borderRadius: 12, borderLeftWidth: 4, padding: 12, marginBottom: 8 },
  meta: { color: colors.textMuted, fontSize: 12, marginBottom: 4 },
  text: { color: colors.text, fontSize: 15, lineHeight: 21 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { color: colors.link, fontWeight: '700' },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 8 },
  input: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, color: colors.text, paddingHorizontal: 12, paddingVertical: 12, fontSize: 15, minHeight: 48, textAlignVertical: 'top' },
  send: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  sendText: { color: colors.text, fontWeight: '700' },
  history: { color: colors.textMuted, fontSize: 13, lineHeight: 22 },
});
