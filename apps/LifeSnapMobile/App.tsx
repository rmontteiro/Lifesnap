import React from 'react';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import HomeScreen from './src/screens/HomeScreen';
import AgendaScreen from './src/screens/AgendaScreen';
import ReviewScreen from './src/screens/ReviewScreen';
import SummaryScreen from './src/screens/SummaryScreen';
import FamilyScreen from './src/screens/FamilyScreen';
import BackupScreen from './src/screens/BackupScreen';
import SubscriptionScreen from './src/screens/SubscriptionScreen';
import CaptureScreen from './src/screens/CaptureScreen';
import SignInScreen from './src/screens/SignInScreen';
import { useAuthUser } from './src/auth/useAuthUser';
import { ActivityIndicator, Text, View } from 'react-native';

const Stack = createNativeStackNavigator();

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: '#0f1220',
    card: '#151930',
    primary: '#5b6cff',
    border: '#2d355c',
  },
};

export default function App() {
  const { loading, user, error } = useAuthUser();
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
        <ActivityIndicator color="#5b6cff" />
      </View>
    );
  }
  if (!user) return <SignInScreen />;
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator
        initialRouteName="Home"
        screenOptions={{
          headerStyle: { backgroundColor: '#0f1220' },
          headerTintColor: '#fff',
          contentStyle: { backgroundColor: '#0f1220' },
        }}
      >
        <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Capture" component={CaptureScreen} options={{ title: 'Registrar' }} />
        <Stack.Screen name="Review" component={ReviewScreen} options={{ title: 'Revisão' }} />
        <Stack.Screen name="Agenda" component={AgendaScreen} options={{ title: 'Agenda' }} />
        <Stack.Screen name="Summary" component={SummaryScreen} options={{ title: 'Resumo' }} />
        <Stack.Screen name="Family" component={FamilyScreen} options={{ title: 'Família' }} />
        <Stack.Screen name="Backup" component={BackupScreen} options={{ title: 'Google Drive' }} />
        <Stack.Screen name="Subscription" component={SubscriptionScreen} options={{ title: 'Assinatura' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
