/**
 * @format
 */

import { AppRegistry } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';
import App from './App';
import { name as appName } from './app.json';
import { registerReminderEvents } from './src/reminders/openFromReminder';
import { widgetTaskHandler } from './src/widget/widgetTask';

// Tapping a reminder opens its record.
registerReminderEvents();
AppRegistry.registerComponent(appName, () => App);
// Home-screen widget "Hoje no LifeSnap" (Android).
registerWidgetTaskHandler(widgetTaskHandler);
