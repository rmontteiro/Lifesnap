const { readFileSync } = require('fs');
const { join } = require('path');

test('the manifest does not request CAMERA, which would make the photo capture fail until granted', () => {
  const manifest = readFileSync(join(__dirname, '../android/app/src/main/AndroidManifest.xml'), 'utf8');
  const declarations = manifest.match(/<uses-permission[^>]*"android\.permission\.CAMERA"[^>]*>/g) ?? [];
  expect(declarations.filter((tag) => !tag.includes('tools:node="remove"'))).toEqual([]);
});

test('LifeSnap appears in the "Compartilhar" menu for photo, PDF, audio and text', () => {
  const manifest = readFileSync(join(__dirname, '../android/app/src/main/AndroidManifest.xml'), 'utf8');
  const filter = manifest.match(/<intent-filter>(?:(?!<\/intent-filter>)[\s\S])*action\.SEND"[\s\S]*?<\/intent-filter>/)[0];
  for (const type of ['image/*', 'audio/*', 'application/pdf', 'text/plain']) expect(filter).toContain(`"${type}"`);
});
