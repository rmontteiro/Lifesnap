import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, type RecordForAnalysis } from '../api';
import { cancelRecording, startRecording, stopRecording } from '../capture/nativeCapture';
import { MAX_AUDIO_SECONDS, textRecord } from '../capture/recordPayload';
import { currentUid } from '../auth/session';
import { noteAiProblem, noteDraft } from '../notes/noteAi';
import { AiConsent } from '../privacy/AiConsent';
import { giveAiConsent, hasAiConsent } from '../privacy/consent';
import { deleteRecordNote, getLocalRecord, saveRecordNote, type LocalRecord } from '../records/localRecords';
import { recordsChanged } from '../sync/recordsChanged';
import { DiscardGuard } from '../ui/DiscardGuard';
import { colors } from '../ui/theme';
import { t } from '../i18n';

const MAX_NOTE_CHARS = 2000;
type AiAction = 'organize' | 'dictate';

/**
 * One note about a scheduled item. The person can just type it, or ask the AI to tidy up the draft
 * or write down what they dictate. The AI only suggests: nothing changes until "Usar sugestão".
 *
 * Params: `recordId`, and `noteId` to change an existing note.
 */
export default function NoteScreen({ route, navigation }: any) {
  const recordId: string = route?.params?.recordId;
  const noteId: string | undefined = route?.params?.noteId;
  const [record, setRecord] = useState<LocalRecord | null | undefined>(undefined);
  const [initial, setInitial] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [suggestion, setSuggestion] = useState<{ text: string; from: AiAction } | null>(null);
  const [problem, setProblem] = useState<{ message: string; seePlans?: boolean } | null>(null);
  /** The AI help waiting for the person's consent (LGPD); nothing leaves the phone before it. */
  const [asking, setAsking] = useState<AiAction | null>(null);
  const [finished, setFinished] = useState(false);
  const recordingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getLocalRecord(recordId).catch(() => null).then((r) => {
      if (cancelled) return;
      const saved = r?.notes?.find((n) => n.id === noteId)?.text ?? '';
      setRecord(r);
      setInitial(saved);
      setText(saved);
    });
    return () => {
      cancelled = true;
    };
  }, [recordId, noteId]);

  useEffect(() => () => {
    if (recordingRef.current) cancelRecording();
  }, []);

  // After the render that turned the "discard?" warning off, so leaving is not blocked.
  useEffect(() => {
    if (finished) navigation.goBack();
  }, [finished, navigation]);

  const askAi = useCallback(async (from: AiAction, capture: () => RecordForAnalysis | Promise<RecordForAnalysis>) => {
    if (!record) return;
    setBusy(true);
    setProblem(null);
    setSuggestion(null);
    try {
      const { note } = await api.organizeNote(noteDraft(await capture(), record));
      if (note) setSuggestion({ text: note, from });
      else setProblem({ message: t('A IA não entendeu a observação. Tente de novo ou escreva abaixo.') });
    } catch (e: unknown) {
      setProblem(noteAiProblem(e));
    } finally {
      setBusy(false);
    }
  }, [record]);

  const finishDictation = useCallback(() => {
    recordingRef.current = false;
    setRecording(false);
    return askAi('dictate', stopRecording);
  }, [askAi]);

  useEffect(() => {
    if (!recording) return undefined;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  // Dictation stops by itself at the 5-minute limit.
  useEffect(() => {
    if (recording && seconds >= MAX_AUDIO_SECONDS) finishDictation();
  }, [recording, seconds, finishDictation]);

  const run = async (action: AiAction) => {
    if (action === 'organize') {
      await askAi('organize', () => textRecord(text));
      return;
    }
    try {
      await startRecording();
      recordingRef.current = true;
      setProblem(null);
      setSuggestion(null);
      setSeconds(0);
      setRecording(true);
    } catch (e: any) {
      Alert.alert(t('Não foi possível gravar'), e?.message ?? t('Tente novamente.'));
    }
  };

  const start = async (action: AiAction) => {
    const ok = await hasAiConsent(currentUid()).catch(() => false);
    if (ok) await run(action);
    else setAsking(action);
  };

  const onAgree = async () => {
    const action = asking;
    try {
      await giveAiConsent(currentUid());
    } catch (e: any) {
      Alert.alert(t('Não foi possível continuar'), e?.message ?? t('Tente novamente.'));
      return;
    }
    setAsking(null);
    if (action) await run(action);
  };

  const acceptSuggestion = () => {
    if (!suggestion) return;
    // A tidied draft replaces what was typed; a dictation is added to it.
    const typed = text.trim();
    setText(suggestion.from === 'dictate' && typed ? `${typed}\n${suggestion.text}` : suggestion.text);
    setSuggestion(null);
  };

  const finish = async (change: () => Promise<LocalRecord | null>) => {
    setSaving(true);
    try {
      if (!(await change())) throw new Error(t('Este registro não está mais no celular.'));
      recordsChanged();
      setFinished(true);
    } catch (e: any) {
      setSaving(false);
      Alert.alert(t('Não foi possível salvar'), e?.message ?? t('Tente novamente.'));
    }
  };

  const remove = () => {
    if (!noteId) return;
    Alert.alert(t('Excluir esta observação?'), t('O compromisso continua na agenda.'), [
      { text: t('Cancelar'), style: 'cancel' },
      { text: t('Excluir'), style: 'destructive', onPress: () => finish(() => deleteRecordNote(recordId, noteId)) },
    ]);
  };

  if (record === undefined) return <ActivityIndicator style={{ marginTop: 48 }} color={colors.primary} />;
  if (record === null) {
    return (
      <View style={styles.safe}>
        <Text style={styles.missing}>{t('Este registro não está mais no celular.')}</Text>
      </View>
    );
  }

  const guard = (dirty: boolean) => <DiscardGuard active={dirty && !finished} editing={!!noteId} />;
  const changed = text.trim() !== initial.trim();
  if (asking) {
    return (
      <>
        {guard(changed)}
        <AiConsent onAgree={onAgree} onManual={() => setAsking(null)} />
      </>
    );
  }

  const locked = busy || recording || saving;
  const canSave = !locked && !!text.trim() && changed;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {guard(changed || recording || busy || suggestion !== null)}
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.about}>{record.title}</Text>
        <TextInput
          style={styles.input}
          multiline
          value={text}
          onChangeText={setText}
          maxLength={MAX_NOTE_CHARS}
          editable={!locked}
          autoFocus={!noteId}
          placeholder={t('Ex.: O médico pediu para levar os exames na próxima consulta')}
          placeholderTextColor={colors.placeholder}
          accessibilityLabel={t('Observação')}
        />

        <View style={styles.row}>
          <AiButton
            label={recording ? t('⏹️ Parar ({0} de 5:00)', clock) : t('🎙️ Ditar para a IA')}
            onPress={recording ? finishDictation : () => start('dictate')}
            disabled={busy || saving}
            active={recording}
          />
          <AiButton label={t('✨ Melhorar com a IA')} onPress={() => start('organize')} disabled={locked || !text.trim()} />
        </View>
        <Text style={styles.hint}>{t('A IA sugere o texto e você decide. Cada uso conta como uma análise do seu plano.')}</Text>

        {busy ? <ActivityIndicator color={colors.primary} style={{ marginTop: 16 }} /> : null}
        {problem ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{problem.message}</Text>
            {problem.seePlans ? (
              <Pressable style={styles.link} onPress={() => navigation.navigate('Subscription')} accessibilityRole="button">
                <Text style={styles.linkText}>{t('Ver planos ou usar código')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {suggestion ? (
          <View style={styles.suggestion}>
            <Text style={styles.suggestionTitle}>{t('Sugestão da IA')}</Text>
            <Text style={styles.suggestionText}>{suggestion.text}</Text>
            <View style={styles.row}>
              <AiButton label={t('Usar sugestão')} onPress={acceptSuggestion} active />
              <AiButton label={t('Descartar')} onPress={() => setSuggestion(null)} />
            </View>
          </View>
        ) : null}
        {noteId ? (
          <Pressable style={styles.link} onPress={remove} disabled={locked} accessibilityRole="button">
            <Text style={styles.removeText}>{t('Excluir observação')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        <Pressable
          style={[styles.save, !canSave && { opacity: 0.5 }]}
          onPress={() => finish(() => saveRecordNote(recordId, text, noteId))}
          disabled={!canSave}
          accessibilityRole="button"
          testID="save-note"
        >
          <Text style={styles.saveText}>{saving ? t('Salvando…') : t('Salvar observação')}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function AiButton({ label, onPress, disabled, active }: { label: string; onPress: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <Pressable
      style={[styles.aiButton, active && styles.aiButtonActive, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
    >
      <Text style={styles.aiButtonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  missing: { color: colors.textMuted, margin: 24 },
  about: { color: colors.textSoft, fontSize: 16, fontWeight: '700', marginBottom: 10 },
  input: {
    minHeight: 120, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12,
    color: colors.text, fontSize: 16, lineHeight: 22, padding: 12, textAlignVertical: 'top',
  },
  row: { flexDirection: 'row', gap: 8, marginTop: 12 },
  aiButton: { flex: 1, minHeight: 48, backgroundColor: colors.surfaceRaised, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  aiButtonActive: { backgroundColor: colors.primarySoft },
  aiButtonText: { color: colors.text, fontWeight: '700', textAlign: 'center' },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 18, marginTop: 8 },
  banner: { backgroundColor: colors.doubtBackground, borderRadius: 10, padding: 12, marginTop: 16 },
  bannerText: { color: colors.doubtText, fontSize: 14, lineHeight: 20 },
  link: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { color: colors.link, fontWeight: '700' },
  removeText: { color: colors.dangerText, fontWeight: '700' },
  suggestion: { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 16 },
  suggestionTitle: { color: colors.link, fontWeight: '700', marginBottom: 6 },
  suggestionText: { color: colors.text, fontSize: 15, lineHeight: 22 },
  // In the normal flow, not position absolute: see ReviewScreen.
  footer: { padding: 16, backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.border },
  save: { backgroundColor: colors.success, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  saveText: { color: colors.onSuccess, fontSize: 16, fontWeight: '800' },
});
