import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import type { RecordForAnalysis } from '../api';
import { shortDateLabel } from '../agenda/agendaLogic';
import { CaptureError } from '../capture/recordPayload';
import { chooseFile, choosePhoto, takePhoto } from '../capture/nativeCapture';
import { Sheet } from './Sheet';
import { colors } from './theme';
import { t } from '../i18n';

export type EntryKind = 'photo' | 'gallery' | 'file' | 'audio' | 'text' | 'manual';

export const ENTRY_OPTIONS: Array<{ kind: EntryKind; icon: string; label: string; hint: string }> = [
  { kind: 'photo', icon: '📷', label: t('Foto'), hint: t('Conta, receita, bilhete') },
  { kind: 'audio', icon: '🎙️', label: t('Áudio'), hint: t('Fale o recado, até 5 min') },
  { kind: 'text', icon: '⌨️', label: t('Texto'), hint: t('Cole ou escreva') },
  { kind: 'gallery', icon: '🖼️', label: t('Galeria'), hint: t('Foto ou print salvo') },
  { kind: 'file', icon: '📄', label: t('Arquivo'), hint: t('PDF até 10 páginas') },
  { kind: 'manual', icon: '✏️', label: t('Manual'), hint: t('Preencher sem IA') },
];

/**
 * The single "+" entry point, like Google Calendar's create button: every way of adding a record
 * in one sheet. `presetDate` comes from tapping a day in the agenda.
 */
export function AddSheet(props: { visible: boolean; presetDate?: string | null; onClose: () => void; navigation: any }) {
  const [busy, setBusy] = useState(false);
  const { navigation, presetDate } = props;

  const review = (record: RecordForAnalysis | null) => {
    if (record) navigation.navigate('Review', { did: `rec-${Date.now()}`, record, presetDate });
  };

  const capture = async (fn: () => Promise<RecordForAnalysis | null>) => {
    setBusy(true);
    try {
      const record = await fn();
      props.onClose();
      review(record);
    } catch (e: any) {
      Alert.alert(t('Não foi possível registrar'), e instanceof CaptureError ? e.message : e?.message ?? t('Tente novamente.'));
    } finally {
      setBusy(false);
    }
  };

  const choose = (kind: EntryKind) => {
    switch (kind) {
      case 'photo':
        return capture(takePhoto);
      case 'gallery':
        return capture(choosePhoto);
      case 'file':
        return capture(chooseFile);
      case 'audio':
      case 'text':
        props.onClose();
        return navigation.navigate('Capture', { mode: kind, presetDate });
      case 'manual':
        props.onClose();
        return navigation.navigate('Review', { did: `rec-${Date.now()}`, manual: true, presetDate });
    }
  };

  const title = presetDate ? t('Novo registro · {0}', shortDateLabel(presetDate, new Date())) : t('Novo registro');
  return (
    <Sheet visible={props.visible} title={title} onClose={props.onClose}>
      <View style={styles.grid}>
        {ENTRY_OPTIONS.map(o => (
          <Pressable
            key={o.kind}
            style={[styles.option, busy && styles.disabled]}
            disabled={busy}
            onPress={() => choose(o.kind)}
            accessibilityRole="button"
            accessibilityLabel={`${o.label}: ${o.hint}`}
          >
            <Text style={styles.icon}>{o.icon}</Text>
            <Text style={styles.label}>{o.label}</Text>
            <Text style={styles.hint}>{o.hint}</Text>
          </Pressable>
        ))}
      </View>
      {busy ? <ActivityIndicator color={colors.primary} style={{ marginTop: 12 }} /> : null}
      <Text style={styles.note}>{t('A IA lê foto, áudio, texto e arquivo e sugere os campos. Você confere antes de salvar.')}</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  option: { width: '31%', backgroundColor: colors.surfaceRaised, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 6, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  icon: { fontSize: 28 },
  label: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 6 },
  hint: { color: colors.textMuted, fontSize: 11, textAlign: 'center', marginTop: 2 },
  note: { color: colors.textMuted, fontSize: 12, marginTop: 14, lineHeight: 17 },
});
