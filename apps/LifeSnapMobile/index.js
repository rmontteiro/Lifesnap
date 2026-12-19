/**
 * @format
 */

import { AppRegistry } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';
import App from './App';
import { name as appName } from './app.json';
import { widgetTaskHandler } from './src/widget/widgetTask';

AppRegistry.registerComponent(appName, () => App);
// Home-screen widget "Hoje no LifeSnap" (Android).
registerWidgetTaskHandler(widgetTaskHandler);
