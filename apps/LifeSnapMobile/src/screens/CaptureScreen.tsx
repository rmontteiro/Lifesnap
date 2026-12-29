import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RecordForAnalysis } from '../api';
import { CaptureError, MAX_AUDIO_SECONDS, MAX_TEXT_CHARS, textRecord } from '../capture/recordPayload';
import { cancelRecording, chooseFile, choosePhoto, startRecording, stopRecording, takePhoto } from '../capture/nativeCapture';
import { colors } from '../ui/theme';
import { t } from '../i18n';

/**
 * "Como você quer registrar?" — photo, gallery, audio, file (PDF/image/audio) or typed text.
 * Each choice produces one record that the Review screen sends to the server-side AI.
 */
export default function CaptureScreen({ navigation, route }: any) {
  const mode: 'audio' | 'text' | undefined = route?.params?.mode;
  const presetDate: string | undefined = route?.params?.presetDate;
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [text, setText] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    cancelRecording();
  }, []);

  const review = useCallback((record: RecordForAnalysis | null) => {
    if (record) navigation.navigate('Review', { did: `rec-${Date.now()}`, record, presetDate });
  }, [navigation, presetDate]);

  const run = useCallback(async (capture: () => Promise<RecordForAnalysis | null>) => {
    setBusy(true);
    try {
      review(await capture());
    } catch (e: any) {
      Alert.alert(t('Não foi possível registrar'), e instanceof CaptureError ? e.message : e?.message ?? t('Tente novamente.'));
    } finally {
      setBusy(false);
    }
  }, [review]);

  // Recordings stop by themselves at the 5-minute limit.
  const toggleRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (recording && seconds >= MAX_AUDIO_SECONDS) toggleRef.current?.();
  }, [recording, seconds]);

  const toggleRecording = useCallback(async () => {
    if (!recording) {
      try {
        await startRecording();
        setSeconds(0);
        setRecording(true);
        timer.current = setInterval(() => setSeconds(s => s + 1), 1000);
      } catch (e: any) {
        Alert.alert(t('Não foi possível gravar'), e?.message ?? t('Tente novamente.'));
      }
      return;
    }
    if (timer.current) clearInterval(timer.current);
    setRecording(false);
    await run(stopRecording);
  }, [recording, run]);

  toggleRef.current = toggleRecording;

  const sendText = useCallback(() => {
    try {
      review(textRecord(text));
      setText('');
    } catch (e: any) {
      Alert.alert(t('Texto inválido'), e?.message ?? t('Tente novamente.'));
    }
  }, [review, text]);

  const disabled = busy || recording;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.h1}>{mode === 'audio' ? t('Grave o recado') : mode === 'text' ? t('Escreva ou cole o texto') : t('Como você quer registrar?')}</Text>
        <Text style={styles.note}>{t('A IA lê o registro e sugere os campos. Você confere antes de salvar.')}</Text>

        {mode === 'audio' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={recording ? t('Parar gravação') : t('Começar a gravar')}
            onPress={toggleRecording}
            disabled={busy}
            style={[styles.bigRecord, recording && styles.optionActive]}
          >
            <Text style={styles.bigRecordIcon}>{recording ? '⏹️' : '🎙️'}</Text>
            <Text style={styles.optionLabel}>{recording ? t('Parar e enviar ({0} de 5:00)', clock) : t('Toque para gravar')}</Text>
          </Pressable>
        ) : null}

        {mode ? null : (
        <View style={styles.grid}>
          <Option icon="📷" label={t('Tirar foto')} onPress={() => run(takePhoto)} disabled={disabled} />
          <Option icon="🖼️" label={t('Galeria')} onPress={() => run(choosePhoto)} disabled={disabled} />
          <Option icon="📄" label={t('Arquivo ou PDF (até 10 páginas)')} onPress={() => run(chooseFile)} disabled={disabled} />
          <Option
            icon={recording ? '⏹️' : '🎙️'}
            label={recording ? t('Parar ({0} de 5:00)', clock) : t('Gravar áudio (até 5 min)')}
            onPress={toggleRecording}
            disabled={busy}
            active={recording}
          />
        </View>
        )}

        {mode === 'audio' ? null : (
        <>
        <Text style={styles.section}>{mode === 'text' ? t('Texto') : t('⌨️ Ou digite')}</Text>
        <TextInput
          style={styles.input}
          multiline
          value={text}
          onChangeText={setText}
          maxLength={MAX_TEXT_CHARS}
          placeholder={t('Ex.: Reunião de pais na escola da Ana, dia 20/01 às 19h')}
          placeholderTextColor={colors.placeholder}
          accessibilityLabel={t('Texto do registro')}
          editable={!disabled}
          autoFocus={mode === 'text'}
        />
        <Pressable
          accessibilityRole="button"
          style={[styles.button, (disabled || !text.trim()) && styles.disabled]}
          disabled={disabled || !text.trim()}
          onPress={sendText}
        >
          <Text style={styles.buttonText}>{t('Enviar texto')}</Text>
        </Pressable>
        </>
        )}

        {busy ? <ActivityIndicator color={colors.primary} style={{ marginTop: 16 }} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Option(props: { icon: string; label: string; onPress: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={[styles.option, props.active && styles.optionActive, props.disabled && styles.disabled]}
    >
      <Text style={styles.optionIcon}>{props.icon}</Text>
      <Text style={styles.optionLabel}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  h1: { color: colors.text, fontSize: 24, fontWeight: '700', marginBottom: 6 },
  note: { color: colors.textMuted, fontSize: 15, lineHeight: 22, marginBottom: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  option: {
    flexBasis: '47%', flexGrow: 1, minHeight: 104, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1,
    borderRadius: 14, alignItems: 'center', justifyContent: 'center', padding: 12,
  },
  optionActive: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  optionIcon: { fontSize: 32 },
  optionLabel: { color: colors.text, fontSize: 16, fontWeight: '600', marginTop: 8, textAlign: 'center' },
  section: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 24, marginBottom: 8 },
  input: {
    minHeight: 110, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12,
    color: colors.text, fontSize: 16, padding: 12, textAlignVertical: 'top',
  },
  button: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  buttonText: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  bigRecord: { backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, alignItems: 'center', paddingVertical: 40, marginTop: 8 },
  bigRecordIcon: { fontSize: 56 },
});
