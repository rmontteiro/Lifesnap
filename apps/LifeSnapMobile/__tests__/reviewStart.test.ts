import { aiUnavailable, manualExtraction, reviewMembers } from '../src/review/reviewStart';

test('without the AI, a typed text becomes the title and the rest is filled by hand', () => {
  const x = manualExtraction({ kind: 'text', text: '  Reunião de pais na escola\nlevar documento' });
  expect(x.title).toEqual({ value: 'Reunião de pais na escola', uncertainty: 'low' });
  expect(x.dueDate).toEqual({ value: null, uncertainty: 'missing' });
  expect(manualExtraction({ kind: 'audio', mimeType: 'audio/mp4', dataBase64: 'AAAA' }).title.value).toBeNull();
});

test('explains why the AI did not answer', () => {
  expect(aiUnavailable({ code: 'functions/permission-denied', details: { reason: 'subscription-required' } }).reason).toBe('subscription');
  expect(aiUnavailable({ code: 'functions/internal', message: 'internal' }).reason).toBe('offline');
});

test('the signed-in person is always offered as responsible, first', () => {
  const list = reviewMembers({ uid: 'me', displayName: 'Robson' }, [
    { uid: 'me', role: 'owner', displayName: 'Robson' },
    { uid: 'ana', role: 'member', displayName: 'Ana' },
  ]);
  expect(list.map(m => m.uid)).toEqual(['me', 'ana']);
  expect(reviewMembers({ uid: 'x' }, [])[0].displayName).toBe('Eu');
});
