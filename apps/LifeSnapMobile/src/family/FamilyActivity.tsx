import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { api, type FamilyChange, type ParticipantResponse } from '../api';
import { colors, memberColor } from '../ui/theme';
import { expiryLabel } from './familyMessages';
import type { FamilyState } from './familyStore';
import { can } from './roles';
import { t } from '../i18n';

export const MAX_COMMENT_CHARS = 500;

const ACTIONS: Record<FamilyChange['action'], string> = {
  shared: t('compartilhou'),
  edited: t('editou'),
  rescheduled: t('reagendou'),
  done: t('marcou como feito'),
  undone: t('desmarcou como feito'),
};

const ANSWERS: Array<{ value: ParticipantResponse; label: string; said: string }> = [
  { value: 'yes', label: t('Sim'), said: t('vai') },
  { value: 'no', label: t('Não'), said: t('não vai') },
  { value: 'maybe', label: t('Talvez'), said: t('talvez') },
];

/** Who was invited and what each one answered; the person invited answers here. */
export function Invitees({ eventId, participants, family, busy, run }: {
  /** null while the item has not reached the family yet. */
  eventId: string | null;
  participants: string[];
  family: FamilyState;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
}) {
  const responses = (eventId && family.activity?.[eventId]?.responses) || {};
  const nameOf = (uid: string) =>
    uid === family.uid ? t('Você') : family.info?.members.find((m) => m.uid === uid)?.displayName ?? t('Alguém que saiu da família');
  const mine = responses[family.uid];

  return (
    <View>
      <Text style={styles.section}>{t('Convidados')}</Text>
      {participants.map((uid) => (
        <Text key={uid} style={styles.history}>{`${nameOf(uid)}: ${ANSWERS.find((a) => a.value === responses[uid])?.said ?? t('sem resposta')}`}</Text>
      ))}
      {eventId && participants.includes(family.uid) ? (
        <>
          <Text style={styles.hint}>{t('Você vai?')}</Text>
          <View style={styles.answers}>
            {ANSWERS.map((a) => (
              <Pressable
                key={a.value}
                style={[styles.answer, mine === a.value && styles.answerChosen, busy && { opacity: 0.5 }]}
                onPress={() => run(() => api.respondFamilyEvent(eventId, a.value))}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ selected: mine === a.value }}
              >
                <Text style={styles.answerText}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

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
    uid === family.uid ? t('Você') : family.info?.members.find((m) => m.uid === uid)?.displayName ?? t('Alguém que saiu da família');

  const send = async () => {
    if (await run(() => api.addFamilyComment(eventId, text.trim()))) setText('');
  };

  return (
    <View>
      <Text style={styles.section}>{t('Comentários da família')}</Text>
      {comments.length === 0 ? <Text style={styles.hint}>{t('Nenhum comentário ainda.')}</Text> : null}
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
              accessibilityLabel={t('Apagar comentário de {0}', nameOf(c.uid))}
            >
              <Text style={styles.linkText}>{t('Apagar')}</Text>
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
            placeholder={t('Escreva para a família')}
            placeholderTextColor={colors.placeholder}
            accessibilityLabel={t('Comentário para a família')}
            maxLength={MAX_COMMENT_CHARS}
            multiline
          />
          <Pressable
            style={[styles.send, (busy || !text.trim()) && { opacity: 0.5 }]}
            onPress={send}
            disabled={busy || !text.trim()}
            accessibilityRole="button"
            accessibilityLabel={t('Enviar comentário')}
          >
            <Text style={styles.sendText}>{t('Enviar')}</Text>
          </Pressable>
        </View>
      ) : null}

      {history.length > 0 ? <Text style={styles.section}>{t('Histórico')}</Text> : null}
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
  answerText: { color: colors.text, fontWeight: '700' },
  sendText: { color: colors.onPrimary, fontWeight: '700' },
  history: { color: colors.textMuted, fontSize: 13, lineHeight: 22 },
  answers: { flexDirection: 'row', gap: 8, marginTop: 6 },
  answer: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  answerChosen: { backgroundColor: colors.primarySoft },
});
