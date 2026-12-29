import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { backupRecords, driveStore, lastBackupAt, restoreRecords, type BackupResult } from '../drive';
import { DRIVE_ROOT_FOLDER } from '../drive/pathUtils';
import { listLocalRecords } from '../records/localRecords';
import { rescheduleReminders } from '../reminders/reminders';
import { refreshWidget } from '../widget/widgetTask';
import { useGoogleAccount } from '../auth/session';
import { AccountGate } from '../ui/AccountGate';
import { colors } from '../ui/theme';

type Status = 'loading' | 'off' | 'on';

function formatWhen(d: Date | null): string {
  if (!d) return 'nunca';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function failureMessage(r: BackupResult): string {
  return `${r.failed} registro(s) não foram enviados. ${r.error ?? 'Tente de novo.'}`;
}

function BackupScreenContent() {
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<Status>('loading');
  const [email, setEmail] = useState<string | undefined>();
  const [count, setCount] = useState(0);
  const [last, setLast] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const on = await driveStore.isConnected();
      setStatus(on ? 'on' : 'off');
      setEmail(await driveStore.accountEmail());
    } catch {
      setStatus('off');
    }
    setCount((await listLocalRecords()).length);
    setLast(await lastBackupAt());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const run = async (task: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await task());
    } catch (e: any) {
      setMessage(e?.message ?? 'Não foi possível falar com o Google Drive. Tente novamente.');
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const backup = () =>
    run(async () => {
      const r = await backupRecords(driveStore);
      if (r.failed > 0) return failureMessage(r);
      if (r.uploaded === 0 && r.removed === 0) return 'Tudo já estava no Drive.';
      return `Backup feito: ${r.uploaded} enviado(s)${r.removed ? `, ${r.removed} removido(s)` : ''}.`;
    });

  const enable = () =>
    run(async () => {
      if (!(await driveStore.connect())) return 'Sem a permissão do Drive o backup fica desligado.';
      const r = await backupRecords(driveStore);
      if (r.failed > 0) return failureMessage(r);
      return `Backup ligado. ${r.uploaded} registro(s) enviado(s) para "${DRIVE_ROOT_FOLDER}".`;
    });

  const restore = () =>
    run(async () => {
      const added = await restoreRecords(driveStore);
      if (added > 0) {
        rescheduleReminders().catch(() => undefined);
        refreshWidget().catch(() => undefined);
      }
      return added === 0 ? 'Nenhum registro novo no Drive.' : `${added} registro(s) trazido(s) do Drive para este celular.`;
    });

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ gap: 12, paddingBottom: 40 + insets.bottom }}>
      <Text style={styles.title}>Backup no Google Drive</Text>
      <Text style={styles.subtitle}>
        Seus registros ficam neste celular. O backup guarda uma cópia na pasta "{DRIVE_ROOT_FOLDER}" do seu
        próprio Google Drive, organizada por ano e mês. O LifeSnap só enxerga os arquivos que ele mesmo criou;
        o resto do seu Drive continua privado.
      </Text>

      {status === 'loading' ? <ActivityIndicator color={colors.primary} /> : null}

      {status === 'off' ? (
        <Pressable onPress={enable} disabled={busy} style={[styles.button, busy && styles.disabled]} accessibilityRole="button">
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonText}>Ligar backup no Drive</Text>}
        </Pressable>
      ) : null}

      {status === 'on' ? (
        <>
          <View style={styles.card}>
            <Text style={styles.label}>Conta</Text>
            <Text style={styles.value}>{email ?? 'Conta Google'}</Text>
            <Text style={styles.label}>
              {count} registro(s) no celular · último backup: {formatWhen(last)}
            </Text>
          </View>
          <Pressable onPress={backup} disabled={busy} style={[styles.button, busy && styles.disabled]} accessibilityRole="button">
            {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonText}>Fazer backup agora</Text>}
          </Pressable>
          <Pressable onPress={restore} disabled={busy} style={styles.secondaryButton} accessibilityRole="button">
            <Text style={styles.secondaryText}>Restaurar do Drive</Text>
          </Pressable>
          <Text style={styles.hint}>
            O backup também roda sozinho depois de cada registro confirmado. Restaurar só adiciona o que falta
            neste celular; nada é apagado.
          </Text>
        </>
      ) : null}

      {message ? <Text style={styles.message}>{message}</Text> : null}
    </ScrollView>
  );
}

export default function BackupScreen(props: any) {
  const signedIn = useGoogleAccount();
  if (!signedIn) {
    return <AccountGate title="Cópia no Google Drive" text="Entre com a sua conta Google para guardar uma cópia dos registros no seu Drive." navigation={props.navigation} />;
  }
  return <BackupScreenContent {...props} />;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: 14, gap: 4 },
  label: { color: colors.textMuted, fontSize: 12 },
  value: { color: colors.text, fontSize: 15, fontWeight: '600' },
  button: { backgroundColor: colors.primary, borderRadius: 12, padding: 14, alignItems: 'center' },
  disabled: { opacity: 0.6 },
  buttonText: { color: colors.onPrimary, fontWeight: '700', fontSize: 15 },
  secondaryButton: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, alignItems: 'center' },
  secondaryText: { color: colors.textSoft, fontWeight: '600' },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  message: { color: colors.warn, fontSize: 13 },
});
