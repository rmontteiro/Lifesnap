import React, { useRef, useState } from 'react';
import { Image, Modal, PanResponder, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import type { RecordForAnalysis } from '../api';
import { colors } from './theme';
import { t } from '../i18n';

const MAX_ZOOM = 5;

const distance = (e: GestureResponderEvent) => {
  const [a, b] = e.nativeEvent.touches;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
};

/** The photo on the whole screen: two fingers zoom, one finger drags. */
function Zoom({ uri, onClose }: { uri: string; onClose: () => void }) {
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const current = useRef(view);
  current.current = view;
  const start = useRef({ fingers: 0, distance: 1, scale: 1, x: 0, y: 0, dx: 0, dy: 0 });
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        start.current.fingers = 0;
      },
      onPanResponderMove: (e, gesture) => {
        const fingers = e.nativeEvent.touches.length;
        const from = start.current;
        if (fingers !== from.fingers) {
          // A finger was added or lifted: measure from here, so the photo does not jump.
          start.current = { fingers, distance: fingers > 1 ? distance(e) || 1 : 1, ...current.current, dx: gesture.dx, dy: gesture.dy };
          return;
        }
        if (fingers > 1) {
          const scale = Math.min(MAX_ZOOM, Math.max(1, (from.scale * distance(e)) / from.distance));
          setView(scale === 1 ? { scale, x: 0, y: 0 } : { scale, x: from.x, y: from.y });
        } else if (current.current.scale > 1) {
          setView({ scale: current.current.scale, x: from.x + gesture.dx - from.dx, y: from.y + gesture.dy - from.dy });
        }
      },
    }),
  ).current;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.full}>
        <View style={styles.fill} {...responder.panHandlers}>
          <Image
            source={{ uri }}
            style={[styles.fill, { transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.scale }] }]}
            resizeMode="contain"
            accessibilityLabel={t('Foto original')}
          />
        </View>
        <Pressable style={styles.close} onPress={onClose} accessibilityRole="button">
          <Text style={styles.closeText}>{t('Fechar')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/** What was sent to the AI, on top of the check screen, so the person compares without leaving. */
export function OriginalRecord({ record }: { record: RecordForAnalysis }) {
  const [zoom, setZoom] = useState(false);
  if (record.kind === 'text') {
    return (
      <View style={styles.box}>
        <Text style={styles.label}>{t('Texto recebido')}</Text>
        <Text style={styles.quote} numberOfLines={8} selectable>{record.text}</Text>
      </View>
    );
  }
  if (record.kind === 'manual') return null;
  if (!record.mimeType.startsWith('image/')) {
    return (
      <View style={styles.box}>
        <Text style={styles.label}>{record.kind === 'audio' ? t('Áudio enviado') : t('PDF enviado')}</Text>
      </View>
    );
  }
  const uri = `data:${record.mimeType};base64,${record.dataBase64}`;
  return (
    <>
      <Pressable style={styles.photo} onPress={() => setZoom(true)} accessibilityRole="button" accessibilityLabel={t('Ampliar a foto original')}>
        <Image source={{ uri }} style={styles.fill} resizeMode="cover" />
      </Pressable>
      <Pressable style={styles.compare} onPress={() => setZoom(true)} accessibilityRole="button">
        <Image source={{ uri: 'ic_ls_search' }} style={styles.compareIcon} />
        <Text style={styles.compareText}>{t('Ampliar a foto para comparar')}</Text>
      </Pressable>
      {zoom ? <Zoom uri={uri} onClose={() => setZoom(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 12 },
  label: { color: colors.textMuted, fontSize: 13 },
  quote: { color: colors.text, marginTop: 4, lineHeight: 20 },
  photo: { height: 220, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface },
  fill: { width: '100%', height: '100%' },
  compare: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 4 },
  compareIcon: { width: 18, height: 18, tintColor: colors.link },
  compareText: { color: colors.link, fontWeight: '700' },
  full: { flex: 1, backgroundColor: '#000000' },
  close: { position: 'absolute', top: 48, right: 16, minHeight: 48, justifyContent: 'center', backgroundColor: '#000000aa', borderRadius: 12, paddingHorizontal: 16 },
  closeText: { color: '#ffffff', fontWeight: '700' },
});
