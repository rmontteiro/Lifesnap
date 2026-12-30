import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

/** Android drawables, one per category. */
const ICONS: Record<string, string> = { bill: 'ic_ls_bill', prescription: 'ic_ls_health', school: 'ic_ls_school' };

/** One record in a list: category icon, title and details, amount on the right. `children` holds its actions. */
export function RecordCard(props: {
  category?: string | null;
  /** Hex colour of the icon and its tile. */
  tint: string;
  title: string;
  sub?: string;
  place?: string | null;
  amount?: string | null;
  done?: boolean;
  late?: boolean;
  /** A row with a divider, without a card around it. */
  flat?: boolean;
  memberColor?: string | null;
  onPress: () => void;
  children?: React.ReactNode;
}) {
  return (
    <View style={[styles.card, props.flat && styles.flat, props.late && styles.late, props.done && styles.done]}>
      <Pressable style={styles.main} onPress={props.onPress} accessibilityRole="button">
        <View style={[styles.tile, { backgroundColor: `${props.tint}26` }]}>
          <Image source={{ uri: ICONS[props.category ?? ''] ?? 'ic_ls_tag' }} style={[styles.icon, { tintColor: props.tint }]} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, props.done && styles.doneText]}>{props.title}</Text>
          {props.sub ? <Text style={styles.sub}>{props.sub}</Text> : null}
          {props.place ? <Text style={styles.sub} numberOfLines={1}>{`📍 ${props.place}`}</Text> : null}
        </View>
        {props.amount ? <Text style={styles.amount}>{props.amount}</Text> : null}
        {props.done ? <Text style={styles.check}>✓</Text> : null}
        {props.memberColor ? <View style={[styles.dot, { backgroundColor: props.memberColor }]} /> : null}
      </Pressable>
      {props.children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: 12, marginTop: 8 },
  flat: { backgroundColor: 'transparent', borderRadius: 0, paddingHorizontal: 0, marginTop: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  late: { backgroundColor: colors.warnSoft },
  done: { opacity: 0.55 },
  main: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  tile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 22, height: 22 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  doneText: { textDecorationLine: 'line-through' },
  sub: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  amount: { color: colors.text, fontSize: 16, fontWeight: '700' },
  check: { color: colors.success, fontSize: 16, fontWeight: '700' },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
