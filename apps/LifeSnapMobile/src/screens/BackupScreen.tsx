import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { driveStore, parseRedirectUrl } from '../drive';
import type { DriveIndexEntry } from '../drive';
import { DRIVE_ROOT_FOLDER } from '../drive/pathUtils';

type Status = 'idle' | 'connecting' | 'connected' | 'error';

export default function BackupScreen() {
  const [status, setStatus] = useState<Status>('idle');
  const [email, setEmail] = useState<string | undefined>();
  const [entries, setEntries] = useState<DriveIndexEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const connected = await driveStore.isConnected();
      setStatus(connected ? 'connected' : 'idle');
      if (connected) setEmail(await driveStore.accountEmail());
      setEntries(await driveStore.keys());
    } catch (e: any) {
      setMessage(e?.message ?? String(e));
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    refresh();
    // Resume an in-flight OAuth flow when the app is reopened via deep link.
    const handleUrl = (url: string | null | undefined) => {
      if (mounted && url && parseRedirectUrl(url).code) finishConnect(url);
    };
    Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => {
      mounted = false;
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async () => {
    setStatus('connecting');
    setMessage(null);
    try {
      await driveStore.connectInBrowser();
      setMessage(
        'Autorize no navegador. O app reabrirá automaticamente após a autorização.',
      );
    } catch (e: any) {
      setStatus('error');
      setMessage(e?.message ?? String(e));
    }
  };

  const finishConnect = async (url: string) => {
    if (!parseRedirectUrl(url).code) return;
    setBusy(true);
    try {
      const tokens = await driveStore.finishConnect(url);
      setEmail(tokens.email);
      setStatus('connected');
      await refresh();
      setMessage(`Pasta "${DRIVE_ROOT_FOLDER}" criada e organizada em /ano/mês.`);
    } catch (e: any) {
      setStatus('error');
      setMessage(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      await driveStore.disconnect();
      setStatus('idle');
      setEmail(undefined);
      setMessage('Conta Google desconectada.');
    } finally {
      setBusy(false);
    }
  };

  const reindex = async () => {
    setBusy(true);
    try {
      const n = await driveStore.reindex();
      setMessage(`Índice reconstruído: ${n} documento(s) no Drive.`);
      await refresh();
    } catch (e: any) {
      setMessage(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const totalBytes = entries.reduce((acc, e) => acc + (e.sizeBytes ?? 0), 0);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Backup no Google Drive</Text>
      <Text style={styles.subtitle}>
        Os documentos são gravados como arquivos JSON na pasta{' '}
        {'"'}
        {DRIVE_ROOT_FOLDER}
        {'"'} na raiz do seu Drive, organizados por ano e mês. Um banco SQLite
        local mantém o índice chave → arquivo.
      </Text>

      {status === 'connected' ? (
        <View style={styles.card}>
          <Text style={styles.label}>Conta conectada</Text>
          <Text style={styles.value}>{email ?? 'Google Account'}</Text>
          <Text style={styles.label}>
            {entries.length} documento(s) indexados ·{' '}
            {(totalBytes / 1024).toFixed(1)} KB
          </Text>
        </View>
      ) : (
        <Pressable
          onPress={connect}
          disabled={status === 'connecting' || busy}
          style={[styles.button, status === 'connecting' && styles.buttonDisabled]}
        >
          {status === 'connecting' ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Conectar conta Google</Text>
          )}
        </Pressable>
      )}

      {status === 'connected' && (
        <View style={styles.row}>
          <Pressable onPress={reindex} disabled={busy} style={styles.secondaryButton}>
            <Text style={styles.secondaryText}>Reindexar do Drive</Text>
          </Pressable>
          <Pressable onPress={disconnect} disabled={busy} style={styles.dangerButton}>
            <Text style={styles.dangerText}>Desconectar</Text>
          </Pressable>
        </View>
      )}

      {message && <Text style={styles.message}>{message}</Text>}

      <FlatList
        data={entries}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={
          entries.length > 0 ? React.createElement(Text, { style: styles.section }, 'Documentos') : undefined
        }
        renderItem={({ item }) => (
          <View style={styles.docRow}>
            <Text style={styles.docKey}>{item.key}</Text>
            <Text style={styles.docPath}>{item.drivePath}</Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  title: { color: '#fff', fontSize: 22, fontWeight: '700' },
  subtitle: { color: '#9aa3c7', fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: '#151930', borderRadius: 12, padding: 14, gap: 4 },
  label: { color: '#9aa3c7', fontSize: 12 },
  value: { color: '#fff', fontSize: 15, fontWeight: '600' },
  button: {
    backgroundColor: '#5b6cff',
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  row: { flexDirection: 'row', gap: 10 },
  secondaryButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#2d355c',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
  },
  secondaryText: { color: '#cdd5f5', fontWeight: '600' },
  dangerButton: {
    flex: 1,
    backgroundColor: '#3a1d2a',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
  },
  dangerText: { color: '#ff6b81', fontWeight: '600' },
  message: { color: '#ffd166', fontSize: 13 },
  section: { color: '#fff', fontWeight: '700', marginTop: 8, marginBottom: 4 },
  docRow: {
    backgroundColor: '#151930',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    gap: 2,
  },
  docKey: { color: '#fff', fontWeight: '600' },
  docPath: { color: '#9aa3c7', fontSize: 12 },
});
