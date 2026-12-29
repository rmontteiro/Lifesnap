import React, { useEffect, useState } from 'react';
import { NavigationContainer, DarkTheme, createNavigationContainerRef } from '@react-navigation/native';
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
import { useAuthUser } from './src/auth/useAuthUser';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import { rescheduleReminders } from './src/reminders/reminders';
import { setRecordOpener } from './src/reminders/openFromReminder';
import { refreshWidget } from './src/widget/widgetTask';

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

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: '#0f1220',
    card: '#151930',
    primary: '#5261f5',
    border: '#2d355c',
  },
};

export default function App() {
  const { loading, user, error } = useAuthUser();
  const [navReady, setNavReady] = useState(false);

  useEffect(() => (navReady && user ? setRecordOpener(openRecord) : undefined), [navReady, user]);

  useEffect(() => {
    if (!user) return;
    // Keep reminders and the widget in step with the records (e.g. after a Drive restore or a reboot).
    cleanupAttachments().catch(() => undefined);
    syncEmailAlerts();
    rescheduleReminders().catch(() => undefined);
    refreshWidget().catch(() => undefined);
    Linking.getInitialURL().then(handleUrl).catch(() => undefined);
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, [user]);
  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0f1220', justifyContent: 'center', padding: 28 }}>
        <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700' }}>LifeSnap</Text>
        <Text style={{ color: '#d6d9e6', fontSize: 15, lineHeight: 22, marginTop: 16 }}>
          Esta versão de teste ainda não está ligada ao servidor do LifeSnap. Instale a próxima versão de teste.
        </Text>
        <Text style={{ color: '#9aa0b4', fontSize: 12, marginTop: 16 }}>Código: {error}</Text>
      </View>
    );
  }
  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0f1220', justifyContent: 'center' }}>
        <ActivityIndicator color="#5261f5" />
      </View>
    );
  }
  if (!user) return <SignInScreen />;
  return (
    <NavigationContainer theme={theme} ref={navigationRef} onReady={() => setNavReady(true)}>
      <Stack.Navigator
        initialRouteName="Main"
        screenOptions={{
          headerStyle: { backgroundColor: '#0f1220' },
          headerTintColor: '#fff',
          contentStyle: { backgroundColor: '#0f1220' },
        }}
      >
        <Stack.Screen name="Main" component={MainScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Capture" component={CaptureScreen} options={{ title: 'Novo registro' }} />
        <Stack.Screen name="Review" component={ReviewScreen} options={{ title: '' }} />
        <Stack.Screen name="Detail" component={DetailScreen} options={{ title: '' }} />
        <Stack.Screen name="Note" component={NoteScreen} options={{ title: 'Observação' }} />
        <Stack.Screen name="Backup" component={BackupScreen} options={{ title: 'Google Drive' }} />
        <Stack.Screen name="Subscription" component={SubscriptionScreen} options={{ title: 'Assinatura' }} />
        <Stack.Screen name="Privacy" component={PrivacyScreen} options={{ title: 'Privacidade' }} />
        <Stack.Screen name="Viewers" component={ViewersScreen} options={{ title: 'Visualizadores externos' }} />
        <Stack.Screen name="Viewing" component={ViewingScreen} options={{ title: 'Agendas que acompanho' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
