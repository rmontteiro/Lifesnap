jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ dispatch: jest.fn() }), usePreventRemove: jest.fn() }));
jest.mock('../src/firebase', () => ({ ensureSignedIn: jest.fn().mockResolvedValue('me'), getFirebaseAuth: () => ({ currentUser: { uid: 'me', displayName: 'Robson' } }) }));
jest.mock('../src/reminders/reminders', () => ({ rescheduleReminders: jest.fn().mockResolvedValue(0) }));
jest.mock('../src/widget/widgetTask', () => ({ refreshWidget: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/sync/recordsChanged', () => ({ recordsChanged: jest.fn() }));
jest.mock('../src/api', () => ({
  api: {
    getMyFamily: jest.fn(), createFamilyInvite: jest.fn(), acceptFamilyInvite: jest.fn(), revokeFamilyInvite: jest.fn(),
    removeFamilyMember: jest.fn(), setFamilyMemberRole: jest.fn(), addFamilyComment: jest.fn(), deleteFamilyComment: jest.fn(), leaveFamily: jest.fn(), saveFamilyEvent: jest.fn(), updateFamilyEvent: jest.fn(), deleteFamilyEvent: jest.fn(),
  },
}));
import React from 'react';
import { Alert, Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { api } from '../src/api';
import { getLocalRecord } from '../src/records/localRecords';
import DetailScreen from '../src/screens/DetailScreen';
import FamilyScreen from '../src/screens/FamilyScreen';
import ReviewScreen from '../src/screens/ReviewScreen';

const mocked = api as unknown as Record<string, jest.Mock>;
type R = ReactTestRenderer.ReactTestRenderer;
const texts = (r: { root: any }): string =>
  r.root.findAll((n: any) => ['string', 'object'].includes(typeof n.props.children)).map((n: any) => [].concat(n.props.children).filter(c => typeof c === 'string').join('')).filter(Boolean).join(' | ');
const button = (r: R, label: string) =>
  r.root.findAll(n => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || texts({ root: n }).split(' | ').every(t => t === label)))[0];
const press = (r: R, label: string) => act(async () => { await button(r, label).props.onPress(); });
const render = async (el: React.ReactElement) => {
  let r!: R;
  await act(async () => { r = ReactTestRenderer.create(el); });
  return r;
};
const members = [{ uid: 'me', role: 'owner', displayName: 'Robson' }, { uid: 'ana', role: 'editor', displayName: 'Ana' }];
const answer = (family: any, extra = {}) => mocked.getMyFamily.mockResolvedValue({ family, canCreate: false, events: [], eventsSince: '2026-10-01', ...extra });
const family = (values = {}) => ({ fid: 'fam', role: 'owner', maxMembers: 4, sharedAi: true, members, invites: [], ...values });
const event = { id: 'ana-1', recordId: '1', sharedBy: 'ana', title: 'Reunião da escola', dueDate: '2099-01-10', dueTime: null, category: 'school', assigneeUid: 'ana', done: false, rev: 1, updatedAt: 1 };

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

test('without a family: join with a code; inviting explains the plan', async () => {
  answer(null);
  const r = await render(<FamilyScreen />);
  expect(texts(r)).toContain('ainda não está à venda');
  expect(button(r, 'Criar convite')).toBeUndefined();
  expect(button(r, 'Entrar na família').props.disabled).toBe(true);
  await act(async () => { r.root.findAll(n => n.props.accessibilityLabel === 'Código do convite' && n.props.onChangeText)[0].props.onChangeText(' abcd-efgh-jkmn '); });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mocked.acceptFamilyInvite.mockRejectedValueOnce(Object.assign(new Error('x'), { details: { reason: 'invite-expired' } }));
  await press(r, 'Entrar na família');
  expect(alert).toHaveBeenCalledWith('Não foi possível entrar', expect.stringContaining('venceu'));
  mocked.acceptFamilyInvite.mockResolvedValueOnce({ fid: 'fam' });
  answer(family({ role: 'editor' }));
  await press(r, 'Entrar na família');
  expect(mocked.acceptFamilyInvite).toHaveBeenLastCalledWith('abcd-efgh-jkmn');
  expect(texts(r)).toContain('Ana');
  expect(button(r, 'Convidar outra pessoa')).toBeUndefined();
  expect(button(r, 'Ana, Editor. Mudar papel ou remover')).toBeUndefined();
  expect(button(r, 'Sair da família')).toBeDefined();
  await act(async () => { r.unmount(); });
});

test('the owner creates an invite, sends it and removes a person after confirming', async () => {
  answer(null, { canCreate: true });
  const r = await render(<FamilyScreen />);
  const expiresAt = Date.now() + 48 * 36e5;
  mocked.createFamilyInvite.mockResolvedValue({ inviteId: 'i1', code: 'ABCD-EFGH-JKMN', expiresAt, role: 'viewer' });
  answer(family({ invites: [{ id: 'i1', role: 'viewer', expiresAt }] }));
  await press(r, 'Escolher o que a pessoa poderá fazer');
  expect(mocked.createFamilyInvite).not.toHaveBeenCalled();
  await press(r, 'Visualizador. Só vê os compromissos.');
  expect(mocked.createFamilyInvite).toHaveBeenCalledWith('viewer');
  expect(texts(r)).toContain('Membros · 3 de 4 vagas usadas');
  expect(texts(r)).toContain('ABCD-EFGH-JKMN');
  expect(texts(r)).toContain('Convite em aberto');
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as any);
  await press(r, 'Enviar convite');
  expect(share.mock.calls[0][0]).toEqual({ message: expect.stringContaining('ABCD-EFGH-JKMN') });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await press(r, 'Ana, Editor. Mudar papel ou remover');
  await press(r, 'Remover da família');
  expect(mocked.removeFamilyMember).not.toHaveBeenCalled();
  await act(async () => { await alert.mock.calls[0][2]![1].onPress!(); });
  expect(mocked.removeFamilyMember).toHaveBeenCalledWith('ana');
  await press(r, 'Cancelar este convite');
  expect(texts(r)).not.toContain('ABCD-EFGH-JKMN');
  await act(async () => { r.unmount(); });
});

test('one tap creates an Editor invite and opens the share menu', async () => {
  answer(null, { canCreate: true });
  const r = await render(<FamilyScreen />);
  const expiresAt = Date.now() + 48 * 36e5;
  mocked.createFamilyInvite.mockResolvedValue({ inviteId: 'i1', code: 'ABCD-EFGH-JKMN', expiresAt, role: 'editor' });
  answer(family({ invites: [{ id: 'i1', role: 'editor', expiresAt }] }));
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as any);
  await press(r, 'Convidar pelo WhatsApp');
  expect(mocked.createFamilyInvite).toHaveBeenCalledWith('editor');
  expect(share).toHaveBeenCalledWith({ message: expect.stringContaining('ABCD-EFGH-JKMN') });
  await act(async () => { r.unmount(); });
});

test("an editor changes someone else's item, but does not delete it nor see private notes", async () => {
  answer(family({ role: 'editor' }), { events: [event] });
  await act(async () => { await require('../src/family/familySync').syncFamily(); });
  const r = await render(<DetailScreen route={{ params: { id: 'ana-1' } }} navigation={{ navigate: jest.fn() }} />);
  expect(texts(r)).toContain('Compartilhado por Ana');
  for (const hidden of ['Excluir', '+ Adicionar observação', 'Tirar da família']) expect(button(r, hidden)).toBeUndefined();
  mocked.updateFamilyEvent.mockResolvedValue({ rev: 2 });
  answer(family({ role: 'editor' }), { events: [{ ...event, done: true, rev: 2 }] });
  await press(r, 'Marcar como feito');
  expect(mocked.updateFamilyEvent).toHaveBeenCalledWith('ana-1', { done: true });
  expect(texts(r)).toContain('✓ Feito');
  await act(async () => { r.unmount(); });
});

test('sharing is off by default and is the choice of who saves', async () => {
  answer(family());
  await act(async () => { await require('../src/family/familySync').syncFamily(); });
  const save = async (id: string, share: boolean) => {
    const r = await render(<ReviewScreen route={{ params: { did: id, manual: true, presetDate: '2099-01-10' } }} navigation={{ navigate: jest.fn() }} />);
    await act(async () => { r.root.findAll(n => n.props.accessibilityLabel === 'Título' && n.props.onChangeText)[0].props.onChangeText('Vacina'); });
    const toggle = r.root.findAll(n => n.props.accessibilityLabel === 'Compartilhar com a família' && n.props.onValueChange)[0];
    expect(toggle.props.value).toBe(false);
    if (share) await act(async () => { toggle.props.onValueChange(true); });
    await act(async () => { await r.root.findAll(n => n.props.testID === 'save' && n.props.onPress)[0].props.onPress(); });
    await act(async () => { r.unmount(); });
    return getLocalRecord(id);
  };
  expect((await save('a', false))?.family).toBeUndefined();
  expect((await save('b', true))?.family).toEqual({ fid: 'fam', uid: 'me' });
});

test('roles: the owner changes anyone; an administrator does not touch administrators\' roles nor the owner', async () => {
  const people = [{ uid: 'boss', role: 'owner', displayName: 'Bia' }, { uid: 'me', role: 'admin', displayName: 'Robson' }, { uid: 'leo', role: 'admin', displayName: 'Leo' }, { uid: 'ana', role: 'editor', displayName: 'Ana' }];
  answer(family({ role: 'admin', members: people }));
  const r = await render(<FamilyScreen />);
  expect(button(r, 'Bia, Responsável. Mudar papel ou remover')).toBeUndefined();
  await press(r, 'Leo, Administrador. Mudar papel ou remover');
  expect(button(r, 'Remover da família')).toBeDefined();
  expect(texts(r)).not.toContain('Só vê os compromissos.');
  await press(r, 'Ana, Editor. Mudar papel ou remover');
  expect(texts(r)).not.toContain('também convida e remove');
  await press(r, 'Comentador. Vê os compromissos e escreve comentários.');
  expect(mocked.setFamilyMemberRole).toHaveBeenCalledWith('ana', 'commenter');
  expect(button(r, 'Sair da família')).toBeDefined();
  await act(async () => { r.unmount(); });
});

const openShared = async (role: string) => {
  answer(family({ role, members: [{ uid: 'me', role, displayName: 'Robson' }, { uid: 'ana', role: 'owner', displayName: 'Ana' }] }), {
    events: [{ ...event, comments: [{ id: 'c1', uid: 'ana', text: 'Levar o boletim', at: 1 }], history: [{ uid: 'ana', action: 'shared', at: 1 }] }],
  });
  await act(async () => { await require('../src/family/familySync').syncFamily(); });
  return render(<DetailScreen route={{ params: { id: 'ana-1' } }} navigation={{ navigate: jest.fn() }} />);
};

test('a viewer sees comments and history and changes nothing; a commenter writes', async () => {
  const viewer = await openShared('viewer');
  expect(texts(viewer)).toContain('Levar o boletim');
  expect(texts(viewer)).toContain('Ana compartilhou');
  for (const hidden of ['Marcar como feito', 'Reagendar', 'Editar', 'Enviar comentário', 'Apagar comentário de Ana']) expect(button(viewer, hidden)).toBeUndefined();
  await act(async () => { viewer.unmount(); });
  const r = await openShared('commenter');
  expect(button(r, 'Editar')).toBeUndefined();
  await act(async () => { r.root.findAll(n => n.props.accessibilityLabel === 'Comentário para a família' && n.props.onChangeText)[0].props.onChangeText(' Eu levo '); });
  await press(r, 'Enviar comentário');
  expect(mocked.addFamilyComment).toHaveBeenCalledWith('ana-1', 'Eu levo');
  await act(async () => { r.unmount(); });
});

test("editing someone else's item sends only what changed, and nothing is saved on this phone", async () => {
  await act(async () => { (await openShared('editor')).unmount(); });
  const navigate = jest.fn();
  const r = await render(<ReviewScreen route={{ params: { editId: 'ana-1' } }} navigation={{ navigate }} />);
  expect(texts(r)).toContain('As mudanças valem para toda a família.');
  expect(texts(r)).not.toContain('Lembrete');
  await act(async () => { r.root.findAll(n => n.props.accessibilityLabel === 'Título' && n.props.onChangeText)[0].props.onChangeText('Reunião de pais'); });
  await act(async () => { await r.root.findAll(n => n.props.testID === 'save' && n.props.onPress)[0].props.onPress(); });
  expect(mocked.updateFamilyEvent).toHaveBeenCalledWith('ana-1', { title: 'Reunião de pais' });
  expect(await getLocalRecord('ana-1')).toBeNull();
  expect(navigate).toHaveBeenCalled();
  await act(async () => { r.unmount(); });
});
