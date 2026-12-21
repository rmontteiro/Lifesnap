import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

/** Short message at the bottom with an optional action ("Desfazer"), gone after a few seconds. */
export function Snackbar(props: { message: string | null; actionLabel?: string; onAction?: () => void; onHide: () => void; ms?: number }) {
  const { message, onHide, ms = 5000 } = props;
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onHide, ms);
    return () => clearTimeout(t);
  }, [message, onHide, ms]);
  if (!message) return null;
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <Text style={styles.text}>{message}</Text>
      {props.actionLabel && props.onAction ? (
        <Pressable onPress={props.onAction} accessibilityRole="button" style={styles.action}>
          <Text style={styles.actionText}>{props.actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 12, right: 12, bottom: 84, backgroundColor: '#e8eaf6', borderRadius: 12, paddingHorizontal: 16, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', elevation: 6 },
  text: { color: '#151930', fontSize: 14, flex: 1 },
  action: { paddingHorizontal: 8, paddingVertical: 10 },
  actionText: { color: colors.primary, fontWeight: '800', fontSize: 14 },
});
