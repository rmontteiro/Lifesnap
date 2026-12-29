import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Image, Pressable, StyleSheet, Text, View } from 'react-native';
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
import { t } from '../i18n';

export type Tab = 'today' | 'agenda' | 'family' | 'more';

/** Icons are Android vector drawables (res/drawable). The camera button sits between the two halves. */
export const TABS: Array<{ value: Tab; icon: string; label: string }> = [
  { value: 'today', icon: 'ic_ls_today', label: t('Hoje') },
  { value: 'agenda', icon: 'ic_ls_agenda', label: t('Agenda') },
  { value: 'family', icon: 'ic_ls_family', label: t('Família') },
  { value: 'more', icon: 'ic_ls_more', label: t('Mais') },
];

/**
 * Main screen: "Hoje" first, fixed tabs at the bottom and one camera button in the middle for every
 * way of adding a record. Messages after saving or deleting (with "Desfazer") appear at the bottom.
 */
export default function MainScreen({ navigation, route }: any) {
  const [tab, setTab] = useState<Tab>('today');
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
      setMessage(t('“{0}” excluído', deleted.title));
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

  const renderTab = (t: (typeof TABS)[number]) => (
    <Pressable
      key={t.value}
      style={styles.tab}
      onPress={() => setTab(t.value)}
      accessibilityRole="tab"
      accessibilityState={{ selected: tab === t.value }}
      accessibilityLabel={t.label}
    >
      <View style={[styles.tabIconWrap, tab === t.value && styles.tabIconActive]}>
        <Image source={{ uri: t.icon }} style={[styles.tabIcon, tab === t.value && styles.tabIconOn]} />
      </View>
      <Text style={[styles.tabLabel, tab === t.value && styles.tabLabelActive]}>{t.label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={{ flex: 1 }}>
        {tab === 'agenda' ? (
          <AgendaScreen navigation={navigation} reloadKey={reloadKey} onAdd={(presetDate) => setAdding({ presetDate })} />
        ) : tab === 'today' ? (
          <SummaryScreen navigation={navigation} reloadKey={reloadKey} />
        ) : tab === 'family' ? (
          <FamilyScreen navigation={navigation} />
        ) : (
          <MoreScreen navigation={navigation} />
        )}
      </View>

      <Snackbar message={message} actionLabel={undo ? t('Desfazer') : undefined} onAction={undo ? onUndo : undefined} onHide={hide} />

      <View style={styles.tabBar} accessibilityRole="tablist">
        {TABS.slice(0, 2).map(renderTab)}
        <View style={styles.tab}>
          <Pressable
            style={styles.camera}
            onPress={() => setAdding({})}
            accessibilityRole="button"
            accessibilityLabel={t('Novo registro')}
          >
            <Image source={{ uri: 'ic_ls_camera' }} style={styles.cameraIcon} />
          </Pressable>
        </View>
        {TABS.slice(2).map(renderTab)}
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
  tabBar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 6 },
  tab: { flex: 1, alignItems: 'center', minHeight: 56, justifyContent: 'center' },
  tabIconWrap: { paddingHorizontal: 16, paddingVertical: 4, borderRadius: 16 },
  tabIconActive: { backgroundColor: colors.primarySoft },
  tabIcon: { width: 24, height: 24, tintColor: colors.textMuted },
  tabIconOn: { tintColor: colors.text },
  tabLabel: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  tabLabelActive: { color: colors.text, fontWeight: '700' },
  camera: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', elevation: 4 },
  cameraIcon: { width: 28, height: 28, tintColor: colors.onPrimary },
});
