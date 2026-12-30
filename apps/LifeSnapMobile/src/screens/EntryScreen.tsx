import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { signInAnonymously, type User } from 'firebase/auth';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GoogleSignInError, signInWithGoogle } from '../auth/googleAccount';
import { confirmSignOut } from '../auth/confirmSignOut';
import { NEWS } from '../entry/news';
import { getFirebaseAuth, usingEmulators } from '../firebase';
import { openPrivacyPolicy } from '../privacy/links';
import { whenLabel } from '../ui/DateRow';
import { categoryColor, colors } from '../ui/theme';
import { t } from '../i18n';

const BACKGROUND = require('../../assets/entry/background.jpg');
const GOOGLE = require('../../assets/entry/google.png');
const LOGO = require('../../assets/icon/play-store-512.png');

/**
 * Before the app: signing in with Google, which is required, and what changed after an update. Who
 * is already signed in when the app is updated only taps "Continuar". App.tsx decides when it shows,
 * and leaves it by itself as soon as the person is signed in.
 */
export default function EntryScreen(props: { user: User | null; updated: boolean; onContinue: () => void }) {
  const { user, updated } = props;
  const insets = useSafeAreaInsets();
  // On a short phone the paper gives way, so the button is seen without scrolling.
  const short = useWindowDimensions().height < 700;
  const name = user?.displayName?.trim().split(/\s+/)[0];

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={styles.scroll} bounces={false}>
        <View style={[styles.hero, { paddingTop: insets.top + 24 }]}>
          <Image source={BACKGROUND} resizeMode="cover" style={styles.background} />
          <View style={styles.brandRow}>
            <Image source={LOGO} style={styles.logo} accessibilityIgnoresInvertColors />
            <Text style={styles.brand}>LifeSnap</Text>
          </View>
          {updated ? (
            <Text style={[styles.hello, short && styles.helloShort]} accessibilityRole="header">{name ? t('Olá de novo, {0}', name) : t('Olá de novo')}</Text>
          ) : (
            <Sample short={short} />
          )}
        </View>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          {updated ? <Updated /> : <Text style={styles.title} accessibilityRole="header">{t('Seus papéis viram agenda')}</Text>}
          {user ? <Account user={user} name={name} onContinue={props.onContinue} /> : <SignIn updated={updated} />}
        </View>
      </ScrollView>
    </View>
  );
}

/** A school note in the viewfinder and the date read from it. */
function Sample({ short }: { short: boolean }) {
  return (
    <View accessible accessibilityLabel={t('Exemplo de papel lido')}>
      <View style={styles.finder}>
        <View style={[styles.table, short && styles.tableShort]}>
          <View style={styles.paper}>
            <Text style={styles.paperTitle}>{t('Colégio Aurora')}</Text>
            <View style={styles.paperLine} />
            <Text style={styles.paperText}>{t('Reunião de pais: 27/01, às 19h')}</Text>
            <Text style={styles.paperText}>{t('Taxa de material: R$ 180,00, vence em 05/02')}</Text>
          </View>
        </View>
        <View style={[styles.corner, styles.topLeft]} />
        <View style={[styles.corner, styles.topRight]} />
        <View style={[styles.corner, styles.bottomLeft]} />
        <View style={[styles.corner, styles.bottomRight]} />
      </View>
      <View style={styles.found}>
        <Tile icon="ic_ls_school" category="school" />
        <View style={styles.grow}>
          <Text style={styles.rowTitle}>{t('Reunião de pais')}</Text>
          <Text style={styles.rowText}>{whenLabel('2027-01-27', '19:00')}</Text>
        </View>
        <Image source={{ uri: 'ic_ls_check' }} style={styles.check} />
      </View>
    </View>
  );
}

function Updated() {
  return (
    <>
      <Text style={styles.heading}>{t('O LifeSnap foi atualizado')}</Text>
      <Text style={styles.text}>{t('Tudo o que você salvou continua aqui.')}</Text>
      {NEWS.map((n) => (
        <View key={n.title} style={styles.news}>
          <Tile icon={n.icon} category={n.category} />
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{n.title}</Text>
            <Text style={styles.rowText}>{n.text}</Text>
          </View>
        </View>
      ))}
    </>
  );
}

function Tile({ icon, category }: { icon: string; category: string }) {
  const tint = categoryColor(category);
  return (
    <View style={[styles.tile, { backgroundColor: `${tint}26` }]}>
      <Image source={{ uri: icon }} style={[styles.tileIcon, { tintColor: tint }]} />
    </View>
  );
}

function Account({ user, name, onContinue }: { user: User; name?: string; onContinue: () => void }) {
  return (
    <View style={styles.actions}>
      <View style={styles.account} accessible>
        <View style={styles.avatar}>
          <Text style={styles.initial}>{(name ?? user.email ?? '?').charAt(0).toUpperCase()}</Text>
        </View>
        <View style={styles.grow}>
          {user.displayName ? <Text style={styles.rowTitle} numberOfLines={1}>{user.displayName}</Text> : null}
          <Text style={styles.rowText} numberOfLines={1}>{user.email ?? t('Conta Google')}</Text>
        </View>
        <Image source={{ uri: 'ic_ls_check' }} style={styles.check} />
      </View>
      <Pressable style={styles.primary} onPress={onContinue} accessibilityRole="button">
        <Text style={styles.primaryText}>{name ? t('Continuar como {0}', name) : t('Continuar')}</Text>
      </Pressable>
      <Pressable style={styles.link} onPress={confirmSignOut} accessibilityRole="button">
        <Text style={styles.linkText}>{t('Usar outra conta')}</Text>
      </Pressable>
    </View>
  );
}

function SignIn({ updated }: { updated: boolean }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const signIn = async (how: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await how();
    } catch (e: any) {
      if (!(e instanceof GoogleSignInError && e.reason === 'cancelled')) {
        setProblem(e instanceof GoogleSignInError ? e.message : t('Não foi possível entrar com o Google. Tente novamente.'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={updated ? styles.actions : undefined}>
      {problem ? (
        <View style={styles.problem} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Text style={styles.problemText}>{problem}</Text>
        </View>
      ) : (
        <Text style={styles.text}>
          {updated
            ? t('Para continuar, entre com sua conta Google. Seus registros não mudam de lugar.')
            : t('Entre para dividir com a família e guardar uma cópia no seu Google Drive.')}
        </Text>
      )}
      <Pressable
        style={styles.google}
        onPress={() => signIn(() => signInWithGoogle(getFirebaseAuth()))}
        disabled={busy}
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: busy }}
      >
        {busy ? <ActivityIndicator color="#FFFFFF" /> : <Image source={GOOGLE} style={styles.googleIcon} />}
        <Text style={styles.googleText}>
          {busy ? t('Entrando na sua conta') : problem ? t('Tentar de novo com o Google') : t('Continuar com o Google')}
        </Text>
      </Pressable>
      {usingEmulators() ? (
        <Pressable style={styles.link} onPress={() => signIn(() => signInAnonymously(getFirebaseAuth()))} disabled={busy} accessibilityRole="button">
          <Text style={styles.linkText}>{t('Entrar sem conta (só no emulador)')}</Text>
        </Pressable>
      ) : null}
      <Text style={styles.small}>{t('Seus registros ficam neste celular.')}</Text>
      <Pressable style={styles.link} onPress={openPrivacyPolicy} accessibilityRole="link">
        <Text style={styles.linkText}>{t('Política de privacidade')}</Text>
      </Pressable>
    </View>
  );
}

const CORNER = 5;
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  scroll: { flexGrow: 1 },
  grow: { flex: 1 },
  hero: { paddingHorizontal: 24, paddingBottom: 60, backgroundColor: '#5A55EE' },
  background: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 40, height: 40, borderRadius: 12, borderWidth: 2, borderColor: '#FFFFFF' },
  brand: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  hello: { color: '#FFFFFF', fontSize: 28, lineHeight: 34, fontWeight: '700', marginTop: 64 },
  helloShort: { marginTop: 24 },
  finder: { padding: 16, marginTop: 24, marginHorizontal: 16 },
  table: { height: 190, borderRadius: 18, overflow: 'hidden', backgroundColor: '#8B6F52', paddingHorizontal: 20, paddingTop: 12 },
  tableShort: { height: 120 },
  paper: { flex: 1, backgroundColor: '#FDFCF7', padding: 14, gap: 8, transform: [{ rotate: '-1.5deg' }] },
  paperTitle: { color: '#1C6DB0', fontWeight: '700', fontSize: 16 },
  paperLine: { height: 1, backgroundColor: '#1C6DB0' },
  paperText: { color: '#14172B', fontSize: 13, lineHeight: 18 },
  corner: { position: 'absolute', width: 36, height: 36, borderColor: '#FFFFFF' },
  topLeft: { top: 0, left: 0, borderTopWidth: CORNER, borderLeftWidth: CORNER, borderTopLeftRadius: 14 },
  topRight: { top: 0, right: 0, borderTopWidth: CORNER, borderRightWidth: CORNER, borderTopRightRadius: 14 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: CORNER, borderLeftWidth: CORNER, borderBottomLeftRadius: 14 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: CORNER, borderRightWidth: CORNER, borderBottomRightRadius: 14 },
  found: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12, marginTop: 18, elevation: 8, shadowColor: '#14172B', shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 8 } },
  tile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tileIcon: { width: 22, height: 22 },
  check: { width: 24, height: 24, tintColor: colors.success },
  sheet: { flexGrow: 1, backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, marginTop: -28, paddingHorizontal: 24, paddingTop: 28 },
  title: { color: colors.text, fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4 },
  heading: { color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  text: { color: colors.textMuted, fontSize: 16, lineHeight: 22, marginTop: 6 },
  news: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  rowTitle: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  rowText: { color: colors.textMuted, fontSize: 14, lineHeight: 19 },
  actions: { flexGrow: 1, justifyContent: 'flex-end', paddingTop: 24 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  initial: { color: colors.onPrimary, fontSize: 18, fontWeight: '700' },
  primary: { minHeight: 52, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 12, paddingHorizontal: 16 },
  primaryText: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
  // Google's dark button: its colours are fixed by Google.
  google: { flexDirection: 'row', gap: 12, minHeight: 52, borderRadius: 12, backgroundColor: '#131314', alignItems: 'center', justifyContent: 'center', marginTop: 20, paddingHorizontal: 16 },
  googleIcon: { width: 20, height: 20 },
  googleText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  problem: { backgroundColor: colors.warnSoft, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, marginTop: 14 },
  problemText: { color: colors.text, fontSize: 14, lineHeight: 20 },
  small: { color: colors.textMuted, fontSize: 14, textAlign: 'center', marginTop: 16 },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: colors.link, fontSize: 14, fontWeight: '700' },
});
