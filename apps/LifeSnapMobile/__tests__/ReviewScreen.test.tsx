jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Alert, StyleSheet, Switch } from 'react-native';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 48, left: 0 }) }));
jest.mock('../src/firebase', () => ({
  ensureSignedIn: jest.fn().mockResolvedValue('me'),
  getFirebaseAuth: () => ({ currentUser: { uid: 'me', displayName: 'Robson' } }),
}));
jest.mock('../src/records/localRecords', () => ({
  saveConfirmedRecord: jest.fn().mockResolvedValue(undefined),
  listLocalRecords: jest.fn().mockResolvedValue([]),
  getLocalRecord: jest.fn().mockResolvedValue({
    id: 'rec-9', source: 'photo', title: 'Conta de luz', dueDate: '2027-02-10', dueTime: null, category: 'bill',
    amountMinor: 12050, currency: 'BRL', assigneeUid: 'me', assigneeHint: null, action: 'Pagar', reminder: 'dayBefore', done: false,
  }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ dispatch: jest.fn() }),
  usePreventRemove: jest.fn(),
}));
// Consent to the AI is covered in privacy.test.tsx.
jest.mock('../src/privacy/consent', () => ({ hasAiConsent: jest.fn().mockResolvedValue(true), giveAiConsent: jest.fn() }));
jest.mock('../src/sync/recordsChanged', () => ({ recordsChanged: jest.fn() }));
jest.mock('../src/api', () => {
  return {
    api: {
      analyzeRecord: jest.fn().mockRejectedValue(Object.assign(new Error('internal'), { code: 'functions/internal' })),
    },
  };
});
import { usePreventRemove } from '@react-navigation/native';
import { api } from '../src/api';
import { getLocalRecord, listLocalRecords, saveConfirmedRecord } from '../src/records/localRecords';
import { recordsChanged } from '../src/sync/recordsChanged';
import ReviewScreen from '../src/screens/ReviewScreen';
import { DateField, TimeField } from '../src/ui/DateTimeFields';

const texts = (r: ReactTestRenderer.ReactTestRenderer) =>
  r.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
    .map(n => [].concat(n.props.children).filter(c => typeof c === 'string').join('')).join(' | ');

const startDate = (r: ReactTestRenderer.ReactTestRenderer) => r.root.findAllByType(DateField)[0];
const startTime = (r: ReactTestRenderer.ReactTestRenderer) => r.root.findAllByType(TimeField)[0];
const toggle = (r: ReactTestRenderer.ReactTestRenderer, label: string) => r.root.findAllByType(Switch).find(n => n.props.accessibilityLabel === label)!;

const saveButton = (r: ReactTestRenderer.ReactTestRenderer) =>
  r.root.findAll(n => n.props.testID === 'save' && typeof n.props.onPress === 'function')[0];

beforeEach(() => jest.clearAllMocks());

test('when the server is offline the record can still be filled by hand and saved on the phone', async () => {
  const route = { params: { did: 'rec-1', record: { kind: 'text', text: 'Consulta do Pedro' } } };
  const navigation = { navigate: jest.fn() };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={route} navigation={navigation} />); });
  expect(texts(r)).toContain('A IA não está disponível agora');
  expect(texts(r)).toContain('Preencha título e data para salvar.');
  expect(saveButton(r).props.disabled).toBe(true);

  await act(async () => { startDate(r).props.onChange('2027-01-20'); });
  await act(async () => { toggle(r, 'Dia inteiro').props.onValueChange(false); });
  await act(async () => { startTime(r).props.onChange('15:30'); });
  expect(saveButton(r).props.disabled).toBe(false);
  await act(async () => { await saveButton(r).props.onPress(); });
  const saved = (saveConfirmedRecord as jest.Mock).mock.calls[0][0];
  expect(saved).toEqual(expect.objectContaining({ id: 'rec-1', source: 'text', assigneeUid: 'me', dueTime: '15:30', reminder: 'default' }));
  expect(saved.extraction.title.value).toBe('Consulta do Pedro');
  expect(saved.extraction.dueDate.value).toBe('2027-01-20');
  expect(recordsChanged).toHaveBeenCalled();
  expect(navigation.navigate).toHaveBeenCalledWith('Main', { flash: expect.stringContaining('às 15:30') }, { pop: true });
  await act(async () => { r.unmount(); });
});

test('a day tapped in the agenda fills the date of a manual record, with no call to the AI', async () => {
  const route = { params: { did: 'rec-2', manual: true, presetDate: '2027-03-05' } };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={route} navigation={{ navigate: jest.fn() }} />); });
  expect(api.analyzeRecord).not.toHaveBeenCalled();
  expect(startDate(r).props.value).toBe('2027-03-05');
  expect(texts(r)).toContain('Novo registro');
  await act(async () => { r.unmount(); });
});

test('fields the AI doubts must be checked before saving', async () => {
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({
    extraction: {
      schemaVersion: 1,
      category: { value: 'bill', uncertainty: 'low' },
      title: { value: 'Conta de água', uncertainty: 'low' },
      dueDate: { value: '2027-01-15', uncertainty: 'high' },
      amountMinor: { value: 8900, uncertainty: 'low' },
      currency: { value: 'BRL', uncertainty: 'low' },
      assigneeHint: { value: null, uncertainty: 'missing' },
      action: { value: 'Pagar', uncertainty: 'low' },
    },
  });
  const route = { params: { did: 'rec-3', record: { kind: 'photo', mimeType: 'image/jpeg', dataBase64: 'AA==' } } };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={route} navigation={{ navigate: jest.fn() }} />); });
  expect(texts(r)).toContain('Confira os campos em amarelo: Data.');
  expect(saveButton(r).props.disabled).toBe(true);
  const check = r.root.findAll(n => n.props.accessibilityLabel === 'Está certo' && typeof n.props.onPress === 'function')[0];
  await act(async () => { check.props.onPress(); });
  expect(saveButton(r).props.disabled).toBe(false);
  await act(async () => { r.unmount(); });
});

test('editing keeps the record id, its source and its reminder choice', async () => {
  const route = { params: { editId: 'rec-9' } };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={route} navigation={{ navigate: jest.fn() }} />); });
  expect(texts(r)).toContain('Editar registro');
  await act(async () => { startDate(r).props.onChange('2027-02-12'); });
  await act(async () => { await saveButton(r).props.onPress(); });
  expect(saveConfirmedRecord).toHaveBeenCalledWith(expect.objectContaining({ id: 'rec-9', source: 'photo', reminder: 'dayBefore' }));
  const saved = (saveConfirmedRecord as jest.Mock).mock.calls[0][0];
  expect(saved.extraction.amountMinor.value).toBe(12050);
  expect(saved.extraction.dueDate.value).toBe('2027-02-12');
  await act(async () => { r.unmount(); });
});

test('the save footer stays inside the safe area, above the phone navigation buttons', async () => {
  const route = { params: { did: 'rec-4', manual: true } };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={route} navigation={{ navigate: jest.fn() }} />); });
  // An absolute footer ignores the SafeAreaView padding and is drawn behind the navigation bar.
  const footer = r.root.findAll(n => n.props.testID === 'footer')[0];
  expect(StyleSheet.flatten(footer.props.style).position).not.toBe('absolute');
  await act(async () => { r.unmount(); });
});

test('a time read with no end lasts half an hour, and the instant switch removes the end', async () => {
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ extraction: { ...dentist, dueTime: low('15:00') } });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-20')} navigation={{ navigate: jest.fn() }} />); });
  expect(r.root.findAllByType(TimeField).map(t => t.props.value)).toEqual(['15:00', '15:30']);
  // Moving the start keeps the duration.
  await act(async () => { startTime(r).props.onChange('23:45'); });
  expect(r.root.findAllByType(TimeField).map(t => t.props.value)).toEqual(['23:45', '00:15']);
  expect(r.root.findAllByType(DateField)[1].props.value).toBe('2027-01-16');
  await act(async () => { toggle(r, 'Evento instantâneo').props.onValueChange(true); });
  expect(r.root.findAllByType(TimeField)).toHaveLength(1);
  expect(texts(r)).toContain('Termina no mesmo minuto: 23:45');
  await act(async () => { await saveButton(r).props.onPress(); });
  expect(saveConfirmedRecord).toHaveBeenCalledWith(expect.objectContaining({ dueTime: '23:45', endDate: null, endTime: null }));
  await act(async () => { r.unmount(); });
});

test('the end the AI read is saved, and an end before the start cannot be', async () => {
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({
    extraction: { ...dentist, dueTime: low('15:00'), end: { date: missing, time: { value: '17:00', uncertainty: 'high' } } },
  });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-21')} navigation={{ navigate: jest.fn() }} />); });
  expect(texts(r)).toContain('Confira os campos em amarelo: Hora do fim.');
  await act(async () => { r.root.findAllByType(DateField)[1].props.onChange('2027-01-14'); });
  expect(texts(r)).toContain('O fim não pode ser antes do início.');
  expect(saveButton(r).props.disabled).toBe(true);
  await act(async () => { r.root.findAllByType(DateField)[1].props.onChange('2027-01-16'); });
  await act(async () => { r.root.findAllByType(TimeField)[1].props.onChange('10:00'); });
  await act(async () => { await saveButton(r).props.onPress(); });
  expect(saveConfirmedRecord).toHaveBeenCalledWith(expect.objectContaining({ dueTime: '15:00', endDate: '2027-01-16', endTime: '10:00' }));
  await act(async () => { r.unmount(); });
});

test('saving over another busy item asks first', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  (listLocalRecords as jest.Mock).mockResolvedValue([
    { id: 'other', title: 'Reunião', dueDate: '2027-01-15', dueTime: '15:10', endTime: '16:00', category: 'other' },
  ]);
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ extraction: { ...dentist, dueTime: low('15:00') } });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-22')} navigation={{ navigate: jest.fn() }} />); });
  await act(async () => { saveButton(r).props.onPress(); });
  expect(alert).toHaveBeenCalledWith('Conflito de horário', expect.stringContaining('Reunião'), expect.any(Array), expect.any(Object));
  await act(async () => { alert.mock.calls[0][2]![0].onPress!(); });
  expect(saveConfirmedRecord).not.toHaveBeenCalled();
  await act(async () => { saveButton(r).props.onPress(); });
  await act(async () => { alert.mock.calls[1][2]![1].onPress!(); });
  expect(saveConfirmedRecord).toHaveBeenCalledTimes(1);
  await act(async () => { r.unmount(); });
  (listLocalRecords as jest.Mock).mockResolvedValue([]);
  alert.mockRestore();
});

const low = (value: unknown) => ({ value, uncertainty: 'low' });
const missing = { value: null, uncertainty: 'missing' };
const dentist = {
  schemaVersion: 1, category: low('prescription'), title: low('Dentista'), dueDate: low('2027-01-15'),
  amountMinor: missing, currency: missing, assigneeHint: missing, action: missing,
};
const textRoute = (did: string) => ({ params: { did, record: { kind: 'text', text: 'Dentista sexta às 15h' } } });
const leavingIsBlocked = () => (usePreventRemove as jest.Mock).mock.calls.at(-1)[0];

test('the time the AI read is filled in and saved', async () => {
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ extraction: { ...dentist, dueTime: low('15:00') } });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-5')} navigation={{ navigate: jest.fn() }} />); });
  expect(startTime(r).props.value).toBe('15:00');
  await act(async () => { await saveButton(r).props.onPress(); });
  expect(saveConfirmedRecord).toHaveBeenCalledWith(expect.objectContaining({ dueTime: '15:00' }));
  await act(async () => { r.unmount(); });
});

test('a doubtful time must be checked, and an answer without the time field still works', async () => {
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ extraction: { ...dentist, dueTime: { value: '15:00', uncertainty: 'high' } } });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-6')} navigation={{ navigate: jest.fn() }} />); });
  expect(texts(r)).toContain('Confira os campos em amarelo: Hora.');
  expect(saveButton(r).props.disabled).toBe(true);
  const check = r.root.findAll(n => n.props.accessibilityLabel === 'Está certo' && typeof n.props.onPress === 'function')[0];
  await act(async () => { check.props.onPress(); });
  expect(saveButton(r).props.disabled).toBe(false);
  await act(async () => { r.unmount(); });

  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ extraction: dentist });
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-7')} navigation={{ navigate: jest.fn() }} />); });
  expect(r.root.findAllByType(TimeField)).toHaveLength(0);
  expect(toggle(r, 'Dia inteiro').props.value).toBe(true);
  expect(saveButton(r).props.disabled).toBe(false);
  await act(async () => { r.unmount(); });
});

const field = (r: ReactTestRenderer.ReactTestRenderer, label: string) =>
  r.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0];

test('the place the AI read is shown, checked when doubtful, and saved', async () => {
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({
    extraction: { ...dentist, location: { address: low('Praia de Taparica'), city: { value: 'Vila Velha', uncertainty: 'high' } } },
  });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-11')} navigation={{ navigate: jest.fn() }} />); });
  expect(field(r, 'Endereço ou nome do lugar').props.value).toBe('Praia de Taparica');
  expect(field(r, 'Cidade').props.value).toBe('Vila Velha');
  expect(texts(r)).toContain('Confira os campos em amarelo: Cidade.');
  expect(saveButton(r).props.disabled).toBe(true);
  const check = r.root.findAll(n => n.props.accessibilityLabel === 'Está certo' && typeof n.props.onPress === 'function')[0];
  await act(async () => { check.props.onPress(); });
  await act(async () => { await saveButton(r).props.onPress(); });
  const { location } = (saveConfirmedRecord as jest.Mock).mock.calls[0][0].extraction;
  expect(location).toEqual({ address: low('Praia de Taparica'), city: low('Vila Velha') });
  await act(async () => { r.unmount(); });
});

test('one part of the place can be typed alone, and none is required', async () => {
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ extraction: dentist });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-12')} navigation={{ navigate: jest.fn() }} />); });
  expect(saveButton(r).props.disabled).toBe(false);
  expect(field(r, 'País')).toBeUndefined();
  const more = r.root.findAll(n => typeof n.props.onPress === 'function' && n.findAll(c => c.props.children === '+ Bairro, cidade, estado e país').length > 0).pop()!;
  await act(async () => { more.props.onPress(); });
  await act(async () => { field(r, 'País').props.onChangeText('Portugal'); });
  expect(saveButton(r).props.disabled).toBe(false);
  await act(async () => { await saveButton(r).props.onPress(); });
  expect((saveConfirmedRecord as jest.Mock).mock.calls[0][0].extraction.location).toEqual({ country: low('Portugal') });
  await act(async () => { r.unmount(); });
});

test('editing a record keeps its place', async () => {
  const old = await getLocalRecord('rec-9');
  (getLocalRecord as jest.Mock).mockResolvedValueOnce({ ...old, location: { state: 'ES' } });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={{ params: { editId: 'rec-9' } }} navigation={{ navigate: jest.fn() }} />); });
  expect(field(r, 'Estado ou província').props.value).toBe('ES');
  await act(async () => { await saveButton(r).props.onPress(); });
  expect((saveConfirmedRecord as jest.Mock).mock.calls[0][0].extraction.location.state).toEqual(low('ES'));
  await act(async () => { r.unmount(); });
});

test('additional information starts empty after the AI reading, is optional, and is saved when typed', async () => {
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ extraction: dentist });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-13')} navigation={{ navigate: jest.fn() }} />); });
  expect(field(r, 'Informações complementares').props.value).toBe('');
  expect(saveButton(r).props.disabled).toBe(false);
  await act(async () => { field(r, 'Informações complementares').props.onChangeText('Portão azul'); });
  await act(async () => { await saveButton(r).props.onPress(); });
  expect(saveConfirmedRecord).toHaveBeenCalledWith(expect.objectContaining({ additionalInfo: 'Portão azul' }));
  await act(async () => { r.unmount(); });
});

test('the meeting link the AI read is suggested, checked when doubtful, and saved', async () => {
  const info = 'Link da reunião: https://meet.google.com/abc-defg-hij\nSenha: 1234';
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ extraction: { ...dentist, additionalInfo: { text: { value: info, uncertainty: 'high' } } } });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={textRoute('rec-14')} navigation={{ navigate: jest.fn() }} />); });
  expect(field(r, 'Informações complementares').props.value).toBe(info);
  expect(texts(r)).toContain('Confira os campos em amarelo: Informações complementares.');
  expect(saveButton(r).props.disabled).toBe(true);
  const check = r.root.findAll(n => n.props.accessibilityLabel === 'Está certo' && typeof n.props.onPress === 'function')[0];
  await act(async () => { check.props.onPress(); });
  expect(saveButton(r).props.disabled).toBe(false);
  await act(async () => { await saveButton(r).props.onPress(); });
  expect(saveConfirmedRecord).toHaveBeenCalledWith(expect.objectContaining({ additionalInfo: info }));
  await act(async () => { r.unmount(); });
});

test('editing a record shows and keeps its additional information', async () => {
  const old = await getLocalRecord('rec-9');
  (getLocalRecord as jest.Mock).mockResolvedValueOnce({ ...old, additionalInfo: 'Portão azul' });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={{ params: { editId: 'rec-9' } }} navigation={{ navigate: jest.fn() }} />); });
  expect(field(r, 'Informações complementares').props.value).toBe('Portão azul');
  await act(async () => { await saveButton(r).props.onPress(); });
  expect(saveConfirmedRecord).toHaveBeenCalledWith(expect.objectContaining({ additionalInfo: 'Portão azul' }));
  await act(async () => { r.unmount(); });
});

test('leaving asks first once something was typed, and never after saving', async () => {
  const navigation = { navigate: jest.fn(() => expect(leavingIsBlocked()).toBe(false)) };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={{ params: { did: 'rec-8', manual: true, presetDate: '2027-03-05' } }} navigation={navigation} />); });
  expect(leavingIsBlocked()).toBe(false);
  const title = r.root.findAll(n => n.props.accessibilityLabel === 'Título' && typeof n.props.onChangeText === 'function')[0];
  await act(async () => { title.props.onChangeText('Pagar escola'); });
  expect(leavingIsBlocked()).toBe(true);
  await act(async () => { await saveButton(r).props.onPress(); });
  expect(navigation.navigate).toHaveBeenCalledTimes(1);
  await act(async () => { r.unmount(); });
});

describe('account without a plan', () => {
  const refusal = Object.assign(new Error('plan'), { code: 'functions/permission-denied', details: { reason: 'subscription-required' } });
  const answer = {
    kind: 'audio',
    extraction: {
      schemaVersion: 1, category: { value: 'other', uncertainty: 'low' }, title: { value: 'Dentista', uncertainty: 'low' },
      dueDate: { value: '2027-01-20', uncertainty: 'low' }, amountMinor: { value: null, uncertainty: 'missing' },
      currency: { value: null, uncertainty: 'missing' }, assigneeHint: { value: null, uncertainty: 'missing' }, action: { value: null, uncertainty: 'missing' },
    },
  };
  const record = { kind: 'audio', mimeType: 'audio/mp4', dataBase64: 'AAAA' };
  const press = (r: ReactTestRenderer.ReactTestRenderer, label: string) =>
    r.root.findAll(n => typeof n.props.onPress === 'function' && n.findAll(c => c.props.children === label).length > 0).pop()!.props.onPress();
  const open = async () => {
    const focus: { current: () => void } = { current: () => undefined };
    const navigation = { navigate: jest.fn(), addListener: jest.fn((_: string, cb: () => void) => { focus.current = cb; return () => undefined; }) };
    (api.analyzeRecord as jest.Mock).mockRejectedValueOnce(refusal);
    const route = { params: { did: 'rec-10', record } };
    let r!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={route} navigation={navigation} />); });
    expect(texts(r)).toContain('sua conta está sem plano ativo');
    return { r, navigation, focus };
  };

  test('coming back from the subscription screen reads the same audio again', async () => {
    const { r, navigation, focus } = await open();
    await act(async () => { focus.current(); });
    expect(api.analyzeRecord).toHaveBeenCalledTimes(1);
    await act(async () => { press(r, 'Ver planos ou usar código'); });
    expect(navigation.navigate).toHaveBeenCalledWith('Subscription');
    (api.analyzeRecord as jest.Mock).mockResolvedValueOnce(answer);
    await act(async () => { focus.current(); });
    expect(api.analyzeRecord).toHaveBeenCalledTimes(2);
    expect(api.analyzeRecord).toHaveBeenLastCalledWith(record);
    expect(texts(r)).toContain('Confira o que a IA leu');
    expect(saveButton(r).props.disabled).toBe(false);
    await act(async () => { r.unmount(); });
  });

  test('what was typed is never replaced without asking', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const { r, focus } = await open();
    const title = r.root.findAll(n => n.props.accessibilityLabel === 'Título' && typeof n.props.onChangeText === 'function')[0];
    await act(async () => { title.props.onChangeText('Meu título'); });
    await act(async () => { field(r, 'Informações complementares').props.onChangeText('Portão azul'); });
    await act(async () => { press(r, 'Ver planos ou usar código'); });
    await act(async () => { focus.current(); });
    await act(async () => { press(r, 'Tentar de novo com a IA'); });
    expect(api.analyzeRecord).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('Ler com a IA de novo?', expect.any(String), expect.any(Array));
    (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({ ...answer, extraction: { ...answer.extraction, additionalInfo: { text: low('Sala 3') } } });
    await act(async () => { alert.mock.calls[0][2]![1].onPress!(); });
    expect(api.analyzeRecord).toHaveBeenCalledTimes(2);
    // The suggestion goes below what was typed.
    expect(field(r, 'Informações complementares').props.value).toBe('Portão azul\nSala 3');
    await act(async () => { r.unmount(); });
    alert.mockRestore();
  });
});

test('a paper with several dates saves the kept ones together', async () => {
  const field = (value: any) => (value === null ? { value: null, uncertainty: 'missing' } : { value, uncertainty: 'low' });
  const extra = (title: string, dueDate: string) => ({ title, dueDate, dueTime: null, amountMinor: null, category: 'school', uncertainty: 'low' });
  (api.analyzeRecord as jest.Mock).mockResolvedValueOnce({
    extraction: {
      schemaVersion: 1, category: field('school'), title: field('Reunião de pais'), dueDate: field('2027-01-27'),
      amountMinor: field(null), currency: field(null), assigneeHint: field(null), action: field(null),
      moreDates: [extra('Entregar o material', '2027-02-01'), extra('Passeio', '2027-03-01')],
    },
  });
  const route = { params: { did: 'rec-7', record: { kind: 'text', text: 'Bilhete' } } };
  const navigation = { navigate: jest.fn() };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={route} navigation={navigation} />); });
  expect(texts(r)).toContain('Salvar as 3 datas');
  // Each date is a line; the pencil opens it.
  await act(async () => { r.root.findAll(n => n.props.accessibilityLabel === 'Alterar Passeio' && typeof n.props.onPress === 'function')[0].props.onPress(); });
  await act(async () => { toggle(r, 'Salvar Passeio').props.onValueChange(false); });
  expect(texts(r)).toContain('Salvar as 2 datas');
  await act(async () => { await saveButton(r).props.onPress(); });
  const saved = (saveConfirmedRecord as jest.Mock).mock.calls.map(c => [c[0].id, c[0].extraction.title.value, c[0].extraction.dueDate.value]);
  expect(saved).toEqual([['rec-7', 'Reunião de pais', '2027-01-27'], ['rec-7-d1', 'Entregar o material', '2027-02-01']]);
  expect(navigation.navigate).toHaveBeenCalledWith('Main', { flash: '2 datas salvas' }, { pop: true });
  await act(async () => { r.unmount(); });
});
