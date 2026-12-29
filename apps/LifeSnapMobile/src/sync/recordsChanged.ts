import { backupIfEnabled } from '../drive/autoBackup';
import { syncFamilyIfMember } from '../family/familySync';
import { syncEmailAlerts } from '../reminders/emailAlerts';
import { rescheduleReminders } from '../reminders/reminders';
import { refreshWidget } from '../widget/widgetTask';

/** Everything that depends on the saved records: reminders, the home-screen widget, the e-mail reminders, the Drive backup and the family. */
export function recordsChanged(): void {
  rescheduleReminders().catch(() => undefined);
  syncEmailAlerts();
  refreshWidget().catch(() => undefined);
  backupIfEnabled();
  syncFamilyIfMember();
}
