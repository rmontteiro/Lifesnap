import { backupIfEnabled } from '../drive/autoBackup';
import { syncFamilyIfMember } from '../family/familySync';
import { rescheduleReminders } from '../reminders/reminders';
import { refreshWidget } from '../widget/widgetTask';

/** Everything that depends on the saved records: reminders, the home-screen widget, the Drive backup and the family. */
export function recordsChanged(): void {
  rescheduleReminders().catch(() => undefined);
  refreshWidget().catch(() => undefined);
  backupIfEnabled();
  syncFamilyIfMember();
}
