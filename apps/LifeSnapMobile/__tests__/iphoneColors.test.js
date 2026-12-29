const fs = require('fs');
const path = require('path');
const { LIGHT_COLORS } = require('../src/ui/lightColors');

test('the iPhone has the same light colours as Android', () => {
  const xml = fs.readFileSync(path.join(__dirname, '../android/app/src/main/res/values/colors.xml'), 'utf8');
  const android = Object.fromEntries([...xml.matchAll(/name="ls_(\w+)">(#\w+)</g)].map(m => [m[1], m[2]]));
  expect(LIGHT_COLORS).toEqual(android);
});
