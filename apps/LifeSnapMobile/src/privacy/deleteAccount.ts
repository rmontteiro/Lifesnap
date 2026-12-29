import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../api';
import { eraseAttachments } from '../attachments/attachments';
import { EMAIL_SENT_KEY } from '../reminders/emailAlerts';
import { getFirebaseAuth } from '../firebase';
import { leaveDeletedAccount } from '../auth/googleAccount';
import { clearBackupState } from '../drive/recordBackup';
import { forgetFamily } from '../family/familySync';
import { clearLocalRecords } from '../records/localRecords';
import { withdrawAiConsent } from './consent';
import { forgetUsage } from '../usage/usage';

/**
 * Deletes the account on the server, then cleans the phone and signs out. If the server fails,
 * nothing on the phone changes. The copies in the person's Drive are never touched.
 */
export async function deleteAccount(uid: string, options: { eraseRecords: boolean }): Promise<void> {
  await api.deleteMyAccount();
  await withdrawAiConsent(uid);
  await forgetUsage();
  await AsyncStorage.removeItem(EMAIL_SENT_KEY);
  // Forgets what was uploaded, so a later backup never mistakes missing records for deleted ones.
  await clearBackupState();
  if (options.eraseRecords) {
    await clearLocalRecords();
    await eraseAttachments().catch(() => undefined);
  }
  // Also rebuilds the reminders and the widget.
  await forgetFamily();
  await leaveDeletedAccount(getFirebaseAuth());
}
