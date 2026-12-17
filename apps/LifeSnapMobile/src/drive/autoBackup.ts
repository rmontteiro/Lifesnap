import { driveStore } from './driveStore';
import { backupRecords } from './recordBackup';

/**
 * Runs the Drive backup in the background when the person has turned it on.
 * Never throws: a failed backup is retried the next time.
 */
export async function backupIfEnabled(): Promise<void> {
  try {
    if (await driveStore.isConnected()) await backupRecords(driveStore);
  } catch {
    // Offline or token problem: the next backup sends what is missing.
  }
}
