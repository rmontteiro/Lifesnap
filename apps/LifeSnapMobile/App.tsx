import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NavigationContainer, DefaultTheme, StackActions, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import MainScreen from './src/screens/MainScreen';
import DetailScreen from './src/screens/DetailScreen';
import ReviewScreen from './src/screens/ReviewScreen';
import NoteScreen from './src/screens/NoteScreen';
import BackupScreen from './src/screens/BackupScreen';
import SubscriptionScreen from './src/screens/SubscriptionScreen';
import CaptureScreen from './src/screens/CaptureScreen';
import { cleanupAttachments } from './src/attachments/attachments';
import { syncEmailAlerts } from './src/reminders/emailAlerts';
import PrivacyScreen from './src/screens/PrivacyScreen';
import ViewersScreen from './src/screens/ViewersScreen';
import ViewingScreen from './src/screens/ViewingScreen';
import SignInScreen from './src/screens/SignInScreen';
import EntryScreen from './src/screens/EntryScreen';
import ExampleScreen from './src/screens/ExampleScreen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuthUser } from './src/auth/useAuthUser';
import { ActivityIndicator, Alert, AppState, Linking, StatusBar, Text, View } from 'react-native';
import { takeShared } from './src/share/incoming';
import { NAVIGATION_COLORS, colors } from './src/ui/theme';
import { markEntrySeen, openedForSomething, readEntry, type EntryState } from './src/entry/entry';
import { usingEmulators } from './src/firebase';
import { syncFamily } from './src/family/familySync';
import { rescheduleReminders } from './src/reminders/reminders';
import { setRecordOpener } from './src/reminders/openFromReminder';
import { refreshWidget } from './src/widget/widgetTask';
import { markUsage } from './src/usage/usage';
import { t } from './src/i18n';

const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef<any>();

/** lifesnap://new (the widget's "+ Registrar" button) opens the "+" sheet. */
function handleUrl(url?: string | null) {
  if (!url || !url.startsWith('lifesnap://new')) return;
  const go = () => navigationRef.navigate('Main', { openAdd: true }, { pop: true });
  if (navigationRef.isReady()) go();
  else setTimeout(() => navigationRef.isReady() && go(), 500);
}

/** Opens a record from its reminder. A cold start can report the same tap twice: skip it if already open. */
function openRecord(id: string, date?: string) {
  const current = navigationRef.getCurrentRoute();
  const open = current?.params as { id?: string; date?: string } | undefined;
  if (current?.name === 'Detail' && open?.id === id && open?.date === date) return;
  navigationRef.navigate('Detail', date ? { id, date } : { id });
}

/** Opens what another app just shared (a WhatsApp photo, PDF, audio or message) on the check screen. */
async function openShared() {
  try {
    const shared = await takeShared();
    if (!shared) return;
    const params = { did: `rec-${Date.now()}`, record: shared.record };
    // On top of whatever is open, so a form half filled is still there afterwards.
    navigationRef.dispatch(StackActions.push('Review', params));
    if (shared.others > 0) {
      Alert.alert(t('Um de cada vez'), t('O LifeSnap lê um arquivo por vez. Só o primeiro foi aberto; compartilhe os outros em seguida.'));
    }
  } catch (e: any) {
    Alert.alert(t('Não foi possível abrir'), e?.message ?? t('Tente compartilhar de novo.'));
  }
}

export default function App() {
  const { loading, user, error } = useAuthUser();
  const [entry, setEntry] = useState<EntryState | null>(null);
  /** The news after an update were seen, or give way to what the app was opened for. */
  const [passed, setPassed] = useState(false);
  const [navReady, setNavReady] = useState(false);
  const linkRef = useRef<string | null>(null);
  const signedInHere = useRef(false);
  const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, ...NAVIGATION_COLORS } };

  const signedIn = !!user && (!user.isAnonymous || usingEmulators());
  const ready = !loading && entry !== null;
  const atEntry = ready && (!signedIn || (!entry.seen && !passed));

  useEffect(() => {
    // Keep reminders and the widget in step with the records (e.g. after a Drive restore, a reboot or an update).
    cleanupAttachments().catch(() => undefined);
    rescheduleReminders().catch(() => undefined);
    refreshWidget().catch(() => undefined);
    Linking.getInitialURL().then((url) => { linkRef.current = url ?? null; }).catch(() => undefined);
    Promise.all([readEntry(), openedForSomething()]).then(([state, opened]) => {
      setPassed(opened);
      setEntry(state);
    });
  }, []);

  const finishEntry = useCallback(() => {
    markEntrySeen();
    setEntry({ seen: true, usedBefore: true });
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!signedIn) {
      signedInHere.current = true;
      setPassed(true);
    } else if (signedInHere.current) {
      // Signing in was the entry screen of this version.
      signedInHere.current = false;
      finishEntry();
      syncFamily().catch(() => undefined);
    }
  }, [ready, signedIn, finishEntry]);

  // Something to open that arrives while the entry screen is up: it waits for the sign-in, not for the news.
  useEffect(() => {
    if (!atEntry) return undefined;
    setNavReady(false);
    const links = Linking.addEventListener('url', ({ url }) => {
      linkRef.current = url;
      setPassed(true);
    });
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'active') openedForSomething().then((opened) => opened && setPassed(true));
    });
    return () => {
      links.remove();
      state?.remove?.();
    };
  }, [atEntry]);

  useEffect(() => (navReady ? setRecordOpener(openRecord) : undefined), [navReady]);

  useEffect(() => {
    if (!navReady) return undefined;
    syncEmailAlerts();
    handleUrl(linkRef.current);
    linkRef.current = null;
    openShared();
    markUsage('open');
    const links = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    const state = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      openShared();
      markUsage('open');
    });
    return () => {
      links.remove();
      state?.remove?.();
    };
  }, [navReady]);

  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', padding: 28 }}>
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: '700' }}>LifeSnap</Text>
        <Text style={{ color: colors.textSoft, fontSize: 15, lineHeight: 22, marginTop: 16 }}>
          {t('Esta versão de teste ainda não está ligada ao servidor do LifeSnap. Instale a próxima versão de teste.')}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 16 }}>{t('Código: {0}', error)}</Text>
      </View>
    );
  }
  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (atEntry) {
    return (
      <SafeAreaProvider>
        <EntryScreen user={signedIn ? user : null} updated={!entry.seen && (signedIn || entry.usedBefore)} onContinue={finishEntry} />
      </SafeAreaProvider>
    );
  }
  return (
    <NavigationContainer
      theme={theme}
      ref={navigationRef}
      onReady={() => setNavReady(true)}
    >
      <StatusBar barStyle="dark-content" />
      <Stack.Navigator
        initialRouteName="Main"
        screenOptions={{
          headerStyle: { backgroundColor: NAVIGATION_COLORS.background },
          headerTintColor: NAVIGATION_COLORS.text,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="Example" component={ExampleScreen} options={{ title: t('Exemplo') }} />
        <Stack.Screen name="SignIn" component={SignInScreen} options={{ title: '' }} />
        <Stack.Screen name="Main" component={MainScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Capture" component={CaptureScreen} options={{ title: t('Novo registro') }} />
        <Stack.Screen name="Review" component={ReviewScreen} options={{ title: '' }} />
        <Stack.Screen name="Detail" component={DetailScreen} options={{ title: '' }} />
        <Stack.Screen name="Note" component={NoteScreen} options={{ title: t('Observação') }} />
        <Stack.Screen name={t('Backup')} component={BackupScreen} options={{ title: 'Google Drive' }} />
        <Stack.Screen name="Subscription" component={SubscriptionScreen} options={{ title: t('Assinatura') }} />
        <Stack.Screen name="Privacy" component={PrivacyScreen} options={{ title: t('Privacidade') }} />
        <Stack.Screen name="Viewers" component={ViewersScreen} options={{ title: t('Visualizadores externos') }} />
        <Stack.Screen name="Viewing" component={ViewingScreen} options={{ title: t('Agendas que acompanho') }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
