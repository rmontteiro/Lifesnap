/** Texts built when a module loads: load the modules with the phone in English. */
import { I18nManager } from 'react-native';

test('a phone in another language gets the labels in it', () => {
  jest.resetModules();
  for (const [locale, category, repeat] of [
    ['en_US', 'Bill', 'Monthly on the second Thursday'],
    ['es_ES', 'Factura', 'Mensual el segundo jueves'],
    ['pt_BR', 'Conta', 'Mensal na segunda quinta-feira'],
  ]) {
    jest.isolateModules(() => {
      const manager: typeof I18nManager = require('react-native').I18nManager;
      jest.spyOn(manager, 'getConstants').mockReturnValue({ localeIdentifier: locale } as any);
      const { categoryLabel } = require('../src/agenda/agendaLogic');
      const { describeRule } = require('../src/agenda/repeatLabels');
      expect(categoryLabel('bill')).toBe(category);
      expect(describeRule('FREQ=MONTHLY;BYDAY=2TH', '2027-04-08')).toBe(repeat);
    });
  }
});
