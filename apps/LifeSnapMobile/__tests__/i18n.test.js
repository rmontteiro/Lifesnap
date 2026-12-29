import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { STRINGS } from '../src/i18n/strings';
import { dayMonth, langFor, setLanguage, t } from '../src/i18n';
import { formatAmount, parseAmount, amountInput } from '../src/agenda/agendaLogic';

const root = path.resolve(__dirname, '..');
const walk = dir =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/** The first argument of every t() call in the app. */
function keys() {
  const files = [...walk(path.join(root, 'src')), path.join(root, 'App.tsx')].filter(f => /\.tsx?$/.test(f) && !f.includes(`${path.sep}i18n${path.sep}`));
  return files.flatMap(file => {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found = [];
    const visit = node => {
      if (ts.isCallExpression(node) && node.expression.getText(source) === 't') {
        const [first] = node.arguments;
        found.push({ file: path.relative(root, file), key: first && ts.isStringLiteralLike(first) ? first.text : null });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  });
}

const holes = text => (text.match(/\{\d\}/g) ?? []).sort().join();

afterEach(() => setLanguage('pt'));

test('every text the app shows has English and Spanish, with the same blanks', () => {
  const used = keys();
  expect(used.filter(u => u.key === null)).toEqual([]);
  expect(used.filter(u => !STRINGS[u.key])).toEqual([]);
  const broken = Object.entries(STRINGS).filter(([pt, [en, es]]) => !en || !es || holes(en) !== holes(pt) || holes(es) !== holes(pt));
  expect(broken.map(([pt]) => pt)).toEqual([]);
  const unused = new Set(Object.keys(STRINGS));
  used.forEach(u => unused.delete(u.key));
  expect([...unused]).toEqual([]);
});

test('the phone decides the language, English for any other', () => {
  expect(langFor('pt_BR')).toBe('pt');
  expect(langFor('es-AR')).toBe('es');
  expect(langFor('en_US')).toBe('en');
  expect(langFor('fr-FR')).toBe('en');
});

test('text, dates and amounts follow the language', () => {
  const day = new Date(2027, 3, 15);
  expect(t('Vence em {0}', 'x')).toBe('Vence em x');
  expect(dayMonth(day)).toBe('15/04');
  expect(formatAmount(123456)).toBe('R$ 1.234,56');
  setLanguage('en');
  expect(t('Vence em {0}', 'x')).toBe('Due on x');
  expect(dayMonth(day)).toBe('04/15');
  expect(formatAmount(123456)).toBe('R$ 1,234.56');
  expect(parseAmount('1,234.56')).toBe(123456);
  expect(amountInput(12050)).toBe('120.50');
  expect(parseAmount('1,200')).toBe(120000);
  setLanguage('es');
  expect(t('Salvar')).toBe('Guardar');
  expect(parseAmount('1.234,56')).toBe(123456);
  expect(parseAmount('1.200')).toBe(120000);
  expect(parseAmount('120.50')).toBe(12050);
});
