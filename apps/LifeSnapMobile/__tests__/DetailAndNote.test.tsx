jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 48, left: 0 }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ dispatch: jest.fn() }), usePreventRemove: jest.fn() }));
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => ({ currentUser: { uid: 'me' } }) }));
jest.mock('../src/sync/recordsChanged', () => ({ recordsChanged: jest.fn() }));
jest.mock('../src/capture/nativeCapture', () => ({
  startRecording: jest.fn().mockResolvedValue(undefined),
  stopRecording: jest.fn().mockResolvedValue({ kind: 'audio', mimeType: 'audio/mp4', dataBase64: 'AAAA' }),
  cancelRecording: jest.fn(),
}));
jest.mock('../src/api', () => ({ api: { organizeNote: jest.fn() } }));
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { addDays, toDateIso } from '../src/agenda/agendaLogic';
import { api } from '../src/api';
import { giveAiConsent } from '../src/privacy/consent';
import { getLocalRecord } from '../src/records/localRecords';
import DetailScreen from '../src/screens/DetailScreen';
import NoteScreen from '../src/screens/NoteScreen';
import { recordsChanged } from '../src/sync/recordsChanged';
import { DateField } from '../src/ui/DateTimeFields';

type R = ReactTestRenderer.ReactTestRenderer;
const texts = (r: { root: any }): string =>
  r.root.findAll((n: any) => typeof n.props.children === 'string').map((n: any) => n.props.children).join(' | ');
const button = (r: R, label: string) =>
  r.root.findAll(n => typeof n.props.onPress === 'function' && texts({ root: n }).split(' | ').every(t => t === label))[0];
const press = (r: R, label: string) => act(async () => { await button(r, label).props.onPress(); });
const input = (r: R) => r.root.findAll(n => n.props.accessibilityLabel === 'Observação' && typeof n.props.onChangeText === 'function')[0];
const type = (r: R, value: string) => act(async () => { input(r).props.onChangeText(value); });
const render = async (element: React.ReactElement) => {
  let r!: R;
  await act(async () => { r = ReactTestRenderer.create(element); });
  return r;
};
const organize = api.organizeNote as jest.Mock;
const yesterday = toDateIso(addDays(new Date(), -1));
const nextWeek = toDateIso(addDays(new Date(), 7));

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([
    { id: 'r1', title: 'Dentista', dueDate: yesterday, dueTime: '15:00', source: 'text' },
    { id: 'r2', title: 'Paga', dueDate: yesterday, source: 'text', done: true },
  ]));
});

test('a late record is moved to another day and shows its original date', async () => {
  const r = await render(<DetailScreen route={{ params: { id: 'r1' } }} navigation={{ navigate: jest.fn() }} />);
  expect(texts(r)).not.toContain('Data original');
  await press(r, 'Reagendar');
  expect(r.root.findByType(DateField).props.value).toBe(toDateIso(new Date()));
  await act(async () => { r.root.findByType(DateField).props.onChange(yesterday); });
  expect(button(r, 'Confirmar').props.disabled).toBe(true);
  await act(async () => { r.root.findByType(DateField).props.onChange(nextWeek); });
  await press(r, 'Confirmar');
  expect(await getLocalRecord('r1')).toMatchObject({ dueDate: nextWeek, dueTime: '15:00', reschedules: [{ fromDate: yesterday, fromTime: '15:00' }] });
  expect(recordsChanged).toHaveBeenCalledTimes(1);
  expect(texts(r)).toContain('Data original');
  expect(texts(r)).toContain('reagendado 1 vez');
  expect(button(r, 'Excluir')).toBeDefined();
  await act(async () => { r.unmount(); });
});

test('additional information is shown only in the records that have it', async () => {
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([
    { id: 'r1', title: 'Dentista', dueDate: nextWeek, source: 'text', additionalInfo: 'Portão azul' },
    { id: 'r2', title: 'Antigo', dueDate: nextWeek, source: 'text' },
  ]));
  const withInfo = await render(<DetailScreen route={{ params: { id: 'r1' } }} navigation={{ navigate: jest.fn() }} />);
  expect(JSON.stringify(withInfo.toJSON())).toContain('Portão azul');
  const old = await render(<DetailScreen route={{ params: { id: 'r2' } }} navigation={{ navigate: jest.fn() }} />);
  expect(texts(old)).not.toContain('Informações complementares');
  await act(async () => { withInfo.unmount(); old.unmount(); });
});

test('the meeting link opens from the record', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([
    { id: 'r1', title: 'Reunião', dueDate: nextWeek, source: 'photo', additionalInfo: 'Link da reunião: https://meet.google.com/abc-defg-hij\nSenha: 1234' },
  ]));
  const r = await render(<DetailScreen route={{ params: { id: 'r1' } }} navigation={{ navigate: jest.fn() }} />);
  const link = r.root.findAll(n => n.props.accessibilityRole === 'link' && typeof n.props.onPress === 'function')[0];
  await act(async () => { link.props.onPress(); });
  expect(openURL).toHaveBeenCalledWith('https://meet.google.com/abc-defg-hij');
  await act(async () => { r.unmount(); });
  openURL.mockRestore();
});

test('a record already done has nothing to reschedule', async () => {
  const r = await render(<DetailScreen route={{ params: { id: 'r2' } }} navigation={{ navigate: jest.fn() }} />);
  expect(button(r, 'Desfazer feito')).toBeDefined();
  expect(button(r, 'Reagendar')).toBeUndefined();
  await act(async () => { r.unmount(); });
});

test('a note is typed and saved without the AI', async () => {
  const navigation = { goBack: jest.fn(), navigate: jest.fn() };
  const r = await render(<NoteScreen route={{ params: { recordId: 'r1' } }} navigation={navigation} />);
  await type(r, 'Levar os exames');
  await press(r, 'Salvar observação');
  expect((await getLocalRecord('r1'))?.notes?.map(n => n.text)).toEqual(['Levar os exames']);
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  expect(organize).not.toHaveBeenCalled();
  await act(async () => { r.unmount(); });
});

test('nothing goes to the AI before consent, and its text is only used when accepted', async () => {
  organize.mockResolvedValue({ note: 'A clínica ligou e pediu os exames.' });
  const r = await render(<NoteScreen route={{ params: { recordId: 'r1' } }} navigation={{ goBack: jest.fn(), navigate: jest.fn() }} />);
  await type(r, 'clinica ligo pediu exame');
  await press(r, '✨ Melhorar com a IA');
  expect(organize).not.toHaveBeenCalled();
  await act(async () => { await r.root.findAll(n => n.props.testID === 'consent-agree' && n.props.onPress)[0].props.onPress(); });
  expect(organize).toHaveBeenCalledWith({
    kind: 'text', text: 'clinica ligo pediu exame', event: { title: 'Dentista', dueDate: yesterday, dueTime: '15:00' },
  });
  expect(input(r).props.value).toBe('clinica ligo pediu exame');
  await press(r, 'Usar sugestão');
  expect(input(r).props.value).toBe('A clínica ligou e pediu os exames.');
  await act(async () => { r.unmount(); });
});

test('a dictation is added to what was already typed', async () => {
  await giveAiConsent('me');
  organize.mockResolvedValue({ note: 'Remarcaram para sexta.' });
  const r = await render(<NoteScreen route={{ params: { recordId: 'r1' } }} navigation={{ goBack: jest.fn(), navigate: jest.fn() }} />);
  await type(r, 'Clínica fechada.');
  await press(r, '🎙️ Ditar para a IA');
  await press(r, '⏹️ Parar (0:00 de 5:00)');
  expect(organize).toHaveBeenCalledWith(expect.objectContaining({ kind: 'audio', dataBase64: 'AAAA' }));
  await press(r, 'Usar sugestão');
  expect(input(r).props.value).toBe('Clínica fechada.\nRemarcaram para sexta.');
  await act(async () => { r.unmount(); });
});

test('without the AI (server not updated, no plan) the draft stays and can be saved', async () => {
  await giveAiConsent('me');
  organize.mockRejectedValueOnce(Object.assign(new Error('not found'), { code: 'functions/not-found' }));
  const r = await render(<NoteScreen route={{ params: { recordId: 'r1' } }} navigation={{ goBack: jest.fn(), navigate: jest.fn() }} />);
  await type(r, 'Levar os exames');
  await press(r, '✨ Melhorar com a IA');
  expect(texts(r)).toContain('A IA não está disponível agora');
  organize.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'functions/permission-denied', details: { reason: 'subscription-required' } }));
  await press(r, '✨ Melhorar com a IA');
  expect(texts(r)).toContain('Ver planos ou usar código');
  expect(input(r).props.value).toBe('Levar os exames');
  expect(r.root.findAll(n => n.props.testID === 'save-note' && n.props.onPress)[0].props.disabled).toBe(false);
  await act(async () => { r.unmount(); });
});
