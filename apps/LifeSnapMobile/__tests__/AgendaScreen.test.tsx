jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { toDateIso, addDays, locationLabel } from '../src/agenda/agendaLogic';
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
  expect(t).toContain('Pagar · Conta');
  expect(t).toContain('R$ 120,50');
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

test('tapping a day starts a record on that date and tapping an item opens it', async () => {
  const today = new Date();
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([
    { id: 'r1', title: 'Consulta', dueDate: toDateIso(addDays(today, 2)), dueTime: '15:00' },
  ]));
  const onAdd = jest.fn();
  const navigation = { navigate: jest.fn() };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<AgendaScreen navigation={navigation} onAdd={onAdd} />); });
  expect(texts(r)).toContain('Nada para hoje. Toque para adicionar.');
  expect(texts(r)).toContain('15:00');
  const addToday = r.root.findAll(n => n.props.accessibilityLabel === 'Adicionar em Hoje' && typeof n.props.onPress === 'function')[0];
  await act(async () => { addToday.props.onPress(); });
  expect(onAdd).toHaveBeenCalledWith(toDateIso(today));
  const item = r.root.findAll(n => typeof n.props.onPress === 'function' && texts({ root: n } as any).includes('Consulta'))[0];
  await act(async () => { item.props.onPress(); });
  expect(navigation.navigate).toHaveBeenCalledWith('Detail', { id: 'r1' });
});

test('month view shows a grid and the selected day; a sentence goes to the AI', async () => {
  await AsyncStorage.clear();
  const navigation = { navigate: jest.fn() };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<AgendaScreen navigation={navigation} onAdd={jest.fn()} />); });
  const month = r.root.findAll(n => typeof n.props.onPress === 'function' && texts({ root: n } as any).split(' | ').filter(Boolean).every(t => t === 'Mês'))[0];
  await act(async () => { month.props.onPress(); });
  expect(r.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Dia ')).length).toBeGreaterThan(27);
  expect(texts(r)).toContain('Livre · toque para adicionar');

  const input = r.root.findAll(n => n.props.accessibilityLabel === 'Registrar escrevendo uma frase' && typeof n.props.onChangeText === 'function')[0];
  await act(async () => { input.props.onChangeText('Dentista sexta às 15h'); });
  await act(async () => { r.root.findAll(n => n.props.accessibilityLabel === 'Registrar escrevendo uma frase')[0].props.onSubmitEditing(); });
  expect(navigation.navigate).toHaveBeenCalledWith('Review', expect.objectContaining({ record: { kind: 'text', text: 'Dentista sexta às 15h' } }));
});

test('the item shows its place; records saved before the field existed show none', async () => {
  const today = toDateIso(new Date());
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([
    { id: 'r1', title: 'Luau', dueDate: today, location: { address: 'Praia de Taparica', city: 'Vila Velha' } },
    { id: 'r2', title: 'Conta antiga', dueDate: today },
  ]));
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<AgendaScreen navigation={{}} />); });
  expect(texts(r)).toContain('📍 Praia de Taparica, Vila Velha');
  expect(texts(r)).toContain('Conta antiga');
  expect(texts(r).split('📍').length - 1).toBe(texts(r).split('📍 Praia de Taparica, Vila Velha').length - 1);
});

test('the place label joins any combination of parts without repeating them', () => {
  expect(locationLabel(undefined)).toBeNull();
  expect(locationLabel({})).toBeNull();
  expect(locationLabel({ country: 'Portugal' })).toBe('Portugal');
  expect(locationLabel({ city: 'São Paulo', state: 'São Paulo', country: 'Brasil' })).toBe('São Paulo, Brasil');
  expect(locationLabel({ address: 'Rua das Flores, 10, Centro, Vila Velha - ES', neighborhood: 'Centro', city: 'Vila Velha', state: 'ES', country: 'Brasil' }))
    .toBe('Rua das Flores, 10, Centro, Vila Velha - ES, Brasil');
});
