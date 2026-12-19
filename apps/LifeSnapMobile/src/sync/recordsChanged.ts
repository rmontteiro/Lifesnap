import { backupIfEnabled } from '../drive/autoBackup';
import { rescheduleReminders } from '../reminders/reminders';
import { refreshWidget } from '../widget/widgetTask';

/** Everything that depends on the saved records: reminders, the home-screen widget and the Drive backup. */
export function recordsChanged(): void {
  rescheduleReminders().catch(() => undefined);
  refreshWidget().catch(() => undefined);
  backupIfEnabled();
}
