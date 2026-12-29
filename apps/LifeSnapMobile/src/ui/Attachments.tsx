import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { addAttachment, openAttachment, removeAttachment } from '../attachments/attachments';
import type { LocalRecord } from '../records/localRecords';
import { colors } from './theme';
import { t } from '../i18n';

const sizeLabel = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** The photos and files of a record. */
export function Attachments({ record, onChange }: { record: LocalRecord; onChange: (record: LocalRecord) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (e: any) {
      Alert.alert(t('Anexo'), e?.message ?? t('Não foi possível concluir.'));
    }
    setBusy(false);
  };
  const add = (from: 'photo' | 'file') =>
    run(async () => {
      const updated = await addAttachment(record, from);
      if (updated) onChange(updated);
    });
  const remove = (id: string, name: string) =>
    Alert.alert(t('Remover o anexo?'), name, [
      { text: t('Cancelar'), style: 'cancel' },
      {
        text: t('Remover'),
        style: 'destructive',
        onPress: () => run(async () => {
          const updated = await removeAttachment(record.id, id);
          if (updated) onChange(updated);
        }),
      },
    ]);

  return (
    <View>
      <Text style={styles.section}>{t('Anexos')}</Text>
      {(record.attachments ?? []).map((a) => (
        <View key={a.id} style={styles.item}>
          <Pressable style={styles.open} onPress={() => run(() => openAttachment(a))} accessibilityRole="button" accessibilityLabel={t('Abrir {0}', a.name)}>
            <Text style={styles.name} numberOfLines={1}>{`${a.mime.startsWith('image/') ? '🖼' : '📄'}  ${a.name}`}</Text>
            {a.size ? <Text style={styles.size}>{sizeLabel(a.size)}</Text> : null}
          </Pressable>
          <Pressable style={styles.remove} onPress={() => remove(a.id, a.name)} accessibilityRole="button" accessibilityLabel={t('Remover {0}', a.name)}>
            <Text style={styles.size}>✕</Text>
          </Pressable>
        </View>
      ))}
      {busy ? <ActivityIndicator color={colors.primary} /> : null}
      <View style={styles.row}>
        {([['photo', t('+ Foto')], ['file', t('+ Arquivo')]] as const).map(([from, label]) => (
          <Pressable key={from} style={styles.add} onPress={() => add(from)} disabled={busy} accessibilityRole="button">
            <Text style={styles.link}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 24, marginBottom: 8 },
  item: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 12, marginBottom: 8 },
  open: { flex: 1, padding: 12, minHeight: 48, justifyContent: 'center' },
  name: { color: colors.text, fontSize: 15 },
  size: { color: colors.textMuted, fontSize: 12 },
  remove: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 20 },
  add: { minHeight: 48, justifyContent: 'center' },
  link: { color: colors.link, fontWeight: '700' },
});
