import { boldSelection, listLine } from '../src/ui/formatting';
import { formattedPieces, linkPieces } from '../src/ui/LinkedText';

const urls = (text: string) => linkPieces(text).filter(p => p.url).map(p => p.url);

test('meeting links are found, and the text around them is kept', () => {
  const text = 'Link da reunião: https://us02web.zoom.us/j/123?pwd=aB.c-1.\nSenha: 1234';
  expect(urls(text)).toEqual(['https://us02web.zoom.us/j/123?pwd=aB.c-1']);
  expect(linkPieces(text).map(p => p.text).join('')).toBe(text);
});

test('a meeting address without https still opens; ordinary text has no link', () => {
  expect(urls('Entrar em meet.google.com/abc-defg-hij (Google)')).toEqual(['https://meet.google.com/abc-defg-hij']);
  expect(urls('us02web.zoom.us/j/1 e teams.live.com/meet/9')).toEqual(['https://us02web.zoom.us/j/1', 'https://teams.live.com/meet/9']);
  expect(linkPieces('Portão azul, sala 3')).toEqual([{ text: 'Portão azul, sala 3' }]);
});

test('bold and list marks are shown formatted, links included', () => {
  const pieces = formattedPieces('Levar:\n- **exames** antigos\n- https://exemplo.com/a');
  expect(pieces.map(p => p.text).join('')).toBe('Levar:\n•  exames antigos\n•  https://exemplo.com/a');
  expect(pieces.filter(p => p.bold).map(p => p.text)).toEqual(['exames']);
  expect(pieces.filter(p => p.url)).toHaveLength(1);
  expect(boldSelection('levar exames', { start: 6, end: 12 })).toBe('levar **exames**');
  expect(listLine('a\nb', { start: 3, end: 3 })).toBe('a\n- b');
});
