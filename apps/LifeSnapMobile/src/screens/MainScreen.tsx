import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { restoreLocalRecord, type LocalRecord } from '../records/localRecords';
import { syncFamily, syncFamilyIfMember } from '../family/familySync';
import { recordsChanged } from '../sync/recordsChanged';
import { AddSheet } from '../ui/AddSheet';
import { Snackbar } from '../ui/Snackbar';
import { colors } from '../ui/theme';
import AgendaScreen from './AgendaScreen';
import FamilyScreen from './FamilyScreen';
import MoreScreen from './MoreScreen';
import SummaryScreen from './SummaryScreen';

export type Tab = 'agenda' | 'summary' | 'family' | 'more';

export const TABS: Array<{ value: Tab; icon: string; label: string }> = [
  { value: 'agenda', icon: '📅', label: 'Agenda' },
  { value: 'summary', icon: '☀️', label: 'Resumo' },
  { value: 'family', icon: '👪', label: 'Família' },
  { value: 'more', icon: '☰', label: 'Mais' },
];

/**
 * Main screen: the agenda first, fixed tabs at the bottom and one "+" button for every way of
 * adding a record. Messages after saving or deleting (with "Desfazer") appear at the bottom.
 */
export default function MainScreen({ navigation, route }: any) {
  const [tab, setTab] = useState<Tab>('agenda');
  const [adding, setAdding] = useState<{ presetDate?: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [undo, setUndo] = useState<LocalRecord | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // What the family changed: when the app opens and when it comes back to the screen.
    syncFamily().catch(() => undefined);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') syncFamilyIfMember({ minAgeMs: 30000 });
    });
    return () => sub?.remove?.();
  }, []);

  // Messages handed over by the screen that saved or deleted something.
  const flash: string | undefined = route?.params?.flash;
  const deleted: LocalRecord | undefined = route?.params?.undo;
  const openAdd: boolean = !!route?.params?.openAdd;
  useEffect(() => {
    if (!flash && !deleted && !openAdd) return;
    if (flash) {
      setMessage(flash);
      setUndo(null);
      setTab('agenda');
    }
    if (deleted) {
      setMessage(`“${deleted.title}” excluído`);
      setUndo(deleted);
    }
    if (openAdd) setAdding({});
    setReloadKey((k) => k + 1);
    navigation?.setParams?.({ flash: undefined, undo: undefined, openAdd: undefined });
  }, [flash, deleted, openAdd, navigation]);

  const hide = useCallback(() => {
    setMessage(null);
    setUndo(null);
  }, []);

  const onUndo = async () => {
    if (!undo) return;
    await restoreLocalRecord(undo);
    recordsChanged();
    hide();
    setReloadKey((k) => k + 1);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={{ flex: 1 }}>
        {tab === 'agenda' ? (
          <AgendaScreen navigation={navigation} reloadKey={reloadKey} onAdd={(presetDate) => setAdding({ presetDate })} />
        ) : tab === 'summary' ? (
          <SummaryScreen navigation={navigation} reloadKey={reloadKey} />
        ) : tab === 'family' ? (
          <FamilyScreen navigation={navigation} />
        ) : (
          <MoreScreen navigation={navigation} />
        )}
      </View>

      {tab === 'agenda' || tab === 'summary' ? (
        <Pressable
          style={[styles.fab, message ? styles.fabRaised : null]}
          onPress={() => setAdding({})}
          accessibilityRole="button"
          accessibilityLabel="Novo registro"
        >
          <Text style={styles.fabText}>+</Text>
        </Pressable>
      ) : null}

      <Snackbar message={message} actionLabel={undo ? 'Desfazer' : undefined} onAction={undo ? onUndo : undefined} onHide={hide} />

      <View style={styles.tabBar} accessibilityRole="tablist">
        {TABS.map((t) => (
          <Pressable
            key={t.value}
            style={styles.tab}
            onPress={() => setTab(t.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.value }}
            accessibilityLabel={t.label}
          >
            <View style={[styles.tabIconWrap, tab === t.value && styles.tabIconActive]}>
              <Text style={styles.tabIcon}>{t.icon}</Text>
            </View>
            <Text style={[styles.tabLabel, tab === t.value && styles.tabLabelActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      <AddSheet
        visible={adding !== null}
        presetDate={adding?.presetDate}
        onClose={() => setAdding(null)}
        navigation={navigation}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  fab: { position: 'absolute', right: 20, bottom: 96, width: 60, height: 60, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', elevation: 6 },
  fabRaised: { bottom: 150 },
  fabText: { color: '#fff', fontSize: 32, lineHeight: 36, fontWeight: '400' },
  tabBar: { flexDirection: 'row', backgroundColor: '#151930', borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 6 },
  tab: { flex: 1, alignItems: 'center', minHeight: 56, justifyContent: 'center' },
  tabIconWrap: { paddingHorizontal: 18, paddingVertical: 4, borderRadius: 16 },
  tabIconActive: { backgroundColor: '#2d355c' },
  // Without a colour, the "☰" sign takes the system text colour and vanishes on the dark bar.
  tabIcon: { color: colors.text, fontSize: 18 },
  tabLabel: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  tabLabelActive: { color: colors.text, fontWeight: '700' },
});
