import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { RecordCard } from './RecordCard';
import { categoryColor, colors } from './theme';
import { dateLocale } from '../i18n';

/** "Qua., 27 de janeiro, 19:00". */
export function whenLabel(date: string, time?: string | null): string {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'long' });
  return [day.charAt(0).toUpperCase() + day.slice(1), time].filter(Boolean).join(', ');
}

/** One of the dates read from a paper, with a pencil to change it. */
export function DateRow(props: { category?: string | null; title: string; sub: string; off?: boolean; editLabel: string; onEdit: () => void }) {
  return (
    <View style={styles.row}>
      <View style={[{ flex: 1 }, props.off && styles.off]}>
        <RecordCard flat category={props.category} tint={categoryColor(props.category)} title={props.title} sub={props.sub} onPress={props.onEdit} />
      </View>
      <Pressable style={styles.edit} onPress={props.onEdit} accessibilityRole="button" accessibilityLabel={props.editLabel}>
        <Image source={{ uri: 'ic_ls_pencil' }} style={styles.icon} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  off: { opacity: 0.45 },
  edit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 20, height: 20, tintColor: colors.textMuted },
});
