jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { toDateIso, addDays } from '../src/agenda/agendaLogic';
import AgendaScreen from '../src/screens/AgendaScreen';

const texts = (r: ReactTestRenderer.ReactTestRenderer) =>
  r.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
    .map(n => [].concat(n.props.children).filter(c => typeof c === 'string' || typeof c === 'number').join('')).join(' | ');

test('shows today, overdue and undated records saved on the phone', async () => {
  const today = new Date();
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([
    { id: 'r1', title: 'Conta de luz', dueDate: toDateIso(today), category: 'bill', amountMinor: 12050, currency: 'BRL', action: 'Pagar' },
    { id: 'r2', title: 'Vacina', dueDate: toDateIso(addDays(today, -40)) },
    { id: 'r3', title: 'Bilhete da escola', dueDate: '' },
  ]));
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<AgendaScreen navigation={{}} />); });
  const t = texts(r);
  expect(t).toContain('Hoje');
  expect(t).toContain('Conta de luz');
  expect(t).toContain('Pagar · Conta · R$ 120,50');
  expect(t).toContain('Atrasados (1)');
  expect(t).toContain('Vacina');
  expect(t).toContain('Sem data');
  expect(t).toContain('Bilhete da escola');
});

test('shows a friendly empty state', async () => {
  await AsyncStorage.clear();
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<AgendaScreen navigation={{}} />); });
  expect(texts(r)).toContain('Nada marcado neste período');
});
