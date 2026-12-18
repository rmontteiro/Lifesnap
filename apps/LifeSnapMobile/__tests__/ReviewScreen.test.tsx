import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children }));
jest.mock('../src/firebase', () => ({
  ensureSignedIn: jest.fn().mockResolvedValue('me'),
  getFirebaseAuth: () => ({ currentUser: { uid: 'me', displayName: 'Robson' } }),
}));
jest.mock('../src/records/localRecords', () => ({ saveConfirmedRecord: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/drive/autoBackup', () => ({ backupIfEnabled: jest.fn() }));
jest.mock('../src/api', () => {
  return {
    api: {
      analyzeRecord: jest.fn().mockRejectedValue(Object.assign(new Error('internal'), { code: 'functions/internal' })),
      listMembers: jest.fn().mockRejectedValue(Object.assign(new Error('internal'), { code: 'functions/internal' })),
    },
  };
});
import { saveConfirmedRecord } from '../src/records/localRecords';
import ReviewScreen from '../src/screens/ReviewScreen';

const texts = (r: ReactTestRenderer.ReactTestRenderer) =>
  r.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
    .map(n => [].concat(n.props.children).filter(c => typeof c === 'string').join('')).join(' | ');

test('when the server is offline the record can still be filled by hand and saved on the phone', async () => {
  const route = { params: { did: 'rec-1', record: { kind: 'text', text: 'Consulta do Pedro' } } };
  const navigation = { navigate: jest.fn(), popToTop: jest.fn(), replace: jest.fn() };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<ReviewScreen route={route} navigation={navigation} />); });
  expect(texts(r)).toContain('A IA não está disponível agora');
  expect(texts(r)).toContain('Robson');

  const date = r.root.find(n => n.props.placeholder === '2026-01-10' && typeof n.props.onChangeText === 'function');
  await act(async () => { date.props.onChangeText('2027-01-20'); });
  const confirm = r.root.find(n => typeof n.props.onPress === 'function' && n.props.disabled === false &&
    texts({ root: n } as any).includes('Confirmar evento'));
  await act(async () => { await confirm.props.onPress(); });
  expect(saveConfirmedRecord).toHaveBeenCalledWith(expect.objectContaining({ id: 'rec-1', source: 'text', assigneeUid: 'me' }));
  expect((saveConfirmedRecord as jest.Mock).mock.calls[0][0].extraction.title.value).toBe('Consulta do Pedro');
  await act(async () => { r.unmount(); });
});
