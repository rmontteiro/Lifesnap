import { api } from '../api';
import { getFirebaseAuth } from '../firebase';
import { leaveDeletedAccount } from '../auth/googleAccount';
import { clearBackupState } from '../drive/recordBackup';
import { clearLocalRecords } from '../records/localRecords';
import { rescheduleReminders } from '../reminders/reminders';
import { refreshWidget } from '../widget/widgetTask';
import { withdrawAiConsent } from './consent';

/**
 * Deletes the account on the server, then cleans the phone and signs out. If the server fails,
 * nothing on the phone changes. The copies in the person's Drive are never touched.
 */
export async function deleteAccount(uid: string, options: { eraseRecords: boolean }): Promise<void> {
  await api.deleteMyAccount();
  await withdrawAiConsent(uid);
  // Forgets what was uploaded, so a later backup never mistakes missing records for deleted ones.
  await clearBackupState();
  if (options.eraseRecords) {
    await clearLocalRecords();
    await rescheduleReminders().catch(() => undefined);
    await refreshWidget().catch(() => undefined);
  }
  await leaveDeletedAccount(getFirebaseAuth());
}
