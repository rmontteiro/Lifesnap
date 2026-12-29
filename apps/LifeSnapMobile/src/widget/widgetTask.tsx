import React from 'react';
import { requestWidgetUpdate, type WidgetTaskHandlerProps } from 'react-native-android-widget';
import { listAllRecords } from '../family/familyStore';
import { rescheduleReminders } from '../reminders/reminders';
import { TodayWidget, WIDGET_NAME } from './TodayWidget';
import { widgetLines } from './widgetLogic';

async function renderToday() {
  const records = await listAllRecords().catch(() => []);
  const { lines, more } = widgetLines(records, new Date());
  return <TodayWidget lines={lines} more={more} />;
}

/** Called by Android when the widget is added, resized or its periodic update runs. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  if (props.widgetInfo.widgetName !== WIDGET_NAME) return;
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED':
      props.renderWidget(await renderToday());
      // The periodic update also keeps the reminders of repeating events coming.
      if (props.widgetAction === 'WIDGET_UPDATE') await rescheduleReminders();
      break;
    default:
      break;
  }
}

/** Redraws the widget after a record changes. Never throws (no widget on the home screen is fine). */
export async function refreshWidget(): Promise<void> {
  try {
    await requestWidgetUpdate({ widgetName: WIDGET_NAME, renderWidget: renderToday });
  } catch {
    // Widget not supported or not added.
  }
}
