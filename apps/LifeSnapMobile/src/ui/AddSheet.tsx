import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { RecordForAnalysis } from '../api';
import { shortDateLabel } from '../agenda/agendaLogic';
import { CaptureError } from '../capture/recordPayload';
import { chooseFile, choosePhoto, takePhoto } from '../capture/nativeCapture';
import { Sheet } from './Sheet';
import { colors } from './theme';
import { t } from '../i18n';

export type EntryKind = 'photo' | 'gallery' | 'file' | 'audio' | 'text' | 'manual';

export const ENTRY_OPTIONS: Array<{ kind: EntryKind; icon: string; label: string; hint: string }> = [
  { kind: 'photo', icon: 'ic_ls_camera', label: t('Foto'), hint: t('Conta, receita, bilhete') },
  { kind: 'audio', icon: 'ic_ls_mic', label: t('Áudio'), hint: t('Fale o recado, até 5 min') },
  { kind: 'text', icon: 'ic_ls_text', label: t('Texto'), hint: t('Cole ou escreva') },
  { kind: 'gallery', icon: 'ic_ls_gallery', label: t('Galeria'), hint: t('Foto ou print salvo') },
  { kind: 'file', icon: 'ic_ls_file', label: t('Arquivo'), hint: t('PDF até 10 páginas') },
  { kind: 'manual', icon: 'ic_ls_edit', label: t('Manual'), hint: t('Preencher sem IA') },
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
  const option = (kind: EntryKind, shape: 'hero' | 'tile' | 'row') => {
    const o = ENTRY_OPTIONS.find((x) => x.kind === kind)!;
    const hero = shape === 'hero';
    return (
      <Pressable
        style={[styles[shape], busy && styles.disabled]}
        disabled={busy}
        onPress={() => choose(o.kind)}
        accessibilityRole="button"
        accessibilityLabel={`${o.label}: ${o.hint}`}
      >
        <Image source={{ uri: o.icon }} style={[styles.icon, hero && styles.onPrimaryIcon]} />
        <View style={shape === 'tile' ? styles.tileText : styles.rowText}>
          <Text style={[styles.label, hero && styles.onPrimary]}>{o.label}</Text>
          <Text style={[styles.hint, hero && styles.onPrimary]}>{o.hint}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <Sheet visible={props.visible} title={title} onClose={props.onClose}>
      {option('photo', 'hero')}
      <View style={styles.tiles}>
        {option('audio', 'tile')}
        {option('text', 'tile')}
      </View>
      <View style={styles.list}>
        {option('gallery', 'row')}
        {option('file', 'row')}
        {option('manual', 'row')}
      </View>
      {busy ? <ActivityIndicator color={colors.primary} style={{ marginTop: 12 }} /> : null}
      <Text style={styles.note}>{t('A IA lê foto, áudio, texto e arquivo e sugere os campos. Você confere antes de salvar.')}</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.primary, borderRadius: 16, padding: 16, minHeight: 72 },
  tiles: { flexDirection: 'row', gap: 10, marginTop: 10 },
  tile: { flex: 1, backgroundColor: colors.surfaceRaised, borderRadius: 16, padding: 14 },
  list: { marginTop: 10, backgroundColor: colors.surfaceRaised, borderRadius: 16, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingVertical: 8 },
  tileText: { marginTop: 10 },
  rowText: { flex: 1 },
  disabled: { opacity: 0.5 },
  icon: { width: 24, height: 24, tintColor: colors.link },
  onPrimaryIcon: { tintColor: colors.onPrimary },
  onPrimary: { color: colors.onPrimary },
  label: { color: colors.text, fontSize: 16, fontWeight: '700' },
  hint: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  note: { color: colors.textMuted, fontSize: 12, marginTop: 14, lineHeight: 17 },
});
