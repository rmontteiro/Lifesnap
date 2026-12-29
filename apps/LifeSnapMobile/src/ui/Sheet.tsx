import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from './theme';
import { t } from '../i18n';

/** Bottom sheet: slides up over the screen; tapping outside closes it. */
export function Sheet(props: { visible: boolean; title?: string; onClose: () => void; children: React.ReactNode }) {
  // The app draws edge to edge, so the sheet must leave room for the system navigation bar.
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      <View style={styles.wrap}>
        <Pressable style={styles.backdrop} onPress={props.onClose} accessibilityLabel={t('Fechar')} />
        <View style={[styles.sheet, { paddingBottom: Math.max(32, insets.bottom + 20) }]}>
          <View style={styles.handle} />
          {props.title ? <Text style={styles.title}>{props.title}</Text> : null}
          {props.children}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 12 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: 12 },
});
