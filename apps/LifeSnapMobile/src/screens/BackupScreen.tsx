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
import { t, dayMonthYear } from '../i18n';

type Status = 'loading' | 'off' | 'on';

function formatWhen(d: Date | null): string {
  if (!d) return 'nunca';
  const p = (n: number) => String(n).padStart(2, '0');
  return t('{0} às {1}:{2}', dayMonthYear(d), p(d.getHours()), p(d.getMinutes()));
}

function failureMessage(r: BackupResult): string {
  return t('{0} registro(s) não foram enviados. {1}', r.failed, r.error ?? t('Tente de novo.'));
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
      setMessage(e?.message ?? t('Não foi possível falar com o Google Drive. Tente novamente.'));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const backup = () =>
    run(async () => {
      const r = await backupRecords(driveStore);
      if (r.failed > 0) return failureMessage(r);
      if (r.uploaded === 0 && r.removed === 0) return t('Tudo já estava no Drive.');
      return t('Backup feito: {0} enviado(s){1}.', r.uploaded, r.removed ? t(', {0} removido(s)', r.removed) : '');
    });

  const enable = () =>
    run(async () => {
      if (!(await driveStore.connect())) return t('Sem a permissão do Drive o backup fica desligado.');
      const r = await backupRecords(driveStore);
      if (r.failed > 0) return failureMessage(r);
      return t('Backup ligado. {0} registro(s) enviado(s) para "{1}".', r.uploaded, DRIVE_ROOT_FOLDER);
    });

  const restore = () =>
    run(async () => {
      const added = await restoreRecords(driveStore);
      if (added > 0) {
        rescheduleReminders().catch(() => undefined);
        refreshWidget().catch(() => undefined);
      }
      return added === 0 ? t('Nenhum registro novo no Drive.') : t('{0} registro(s) trazido(s) do Drive para este celular.', added);
    });

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ gap: 12, paddingBottom: 40 + insets.bottom }}>
      <Text style={styles.title}>{t('Backup no Google Drive')}</Text>
      <Text style={styles.subtitle}>
        {t('Seus registros ficam neste celular. O backup guarda uma cópia na pasta "{0}" do seu próprio Google Drive, organizada por ano e mês. O LifeSnap só enxerga os arquivos que ele mesmo criou; o resto do seu Drive continua privado.', DRIVE_ROOT_FOLDER)}
      </Text>

      {status === 'loading' ? <ActivityIndicator color={colors.primary} /> : null}

      {status === 'off' ? (
        <Pressable onPress={enable} disabled={busy} style={[styles.button, busy && styles.disabled]} accessibilityRole="button">
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonText}>{t('Ligar backup no Drive')}</Text>}
        </Pressable>
      ) : null}

      {status === 'on' ? (
        <>
          <View style={styles.card}>
            <Text style={styles.label}>{t('Conta')}</Text>
            <Text style={styles.value}>{email ?? t('Conta Google')}</Text>
            <Text style={styles.label}>
              {t('{0} registro(s) no celular · último backup: {1}', count, formatWhen(last))}
            </Text>
          </View>
          <Pressable onPress={backup} disabled={busy} style={[styles.button, busy && styles.disabled]} accessibilityRole="button">
            {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonText}>{t('Fazer backup agora')}</Text>}
          </Pressable>
          <Pressable onPress={restore} disabled={busy} style={styles.secondaryButton} accessibilityRole="button">
            <Text style={styles.secondaryText}>{t('Restaurar do Drive')}</Text>
          </Pressable>
          <Text style={styles.hint}>
            {t('O backup também roda sozinho depois de cada registro confirmado. Restaurar só adiciona o que falta neste celular; nada é apagado.')}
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
    return <AccountGate title={t('Cópia no Google Drive')} text={t('Entre com a sua conta Google para guardar uma cópia dos registros no seu Drive.')} navigation={props.navigation} />;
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
