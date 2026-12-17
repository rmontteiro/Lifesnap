const { chromium } = require('playwright');
const fs = require('fs');
const BG = `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5B5BF7"/>
      <stop offset="0.45" stop-color="#B44CF5"/>
      <stop offset="0.75" stop-color="#FF5C93"/>
      <stop offset="1" stop-color="#FFB443"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.25" cy="0.2" r="0.6">
      <stop offset="0" stop-color="#fff" stop-opacity="0.35"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>
  <filter id="bl" filterUnits="userSpaceOnUse" x="-500" y="-500" width="2500" height="2500"><feGaussianBlur stdDeviation="90"/></filter><circle cx="980" cy="1020" r="360" fill="#FFD166" opacity="0.45" filter="url(#bl)"/>
  <rect width="1024" height="1024" fill="url(#glow)"/>`;
// content designed around (512,512), fits in r~300
function content(mono){
  const w = mono ? '#fff' : '#fff';
  return `
  <defs>
    <linearGradient id="hd" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#FF5C93"/><stop offset="1" stop-color="#FF9F45"/>
    </linearGradient>
    <linearGradient id="ck" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5B5BF7"/><stop offset="1" stop-color="#B44CF5"/>
    </linearGradient>
    <filter id="sh" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#2a0a5e" flood-opacity="${mono?0:0.35}"/>
    </filter>
    <mask id="cut"><rect width="1024" height="1024" fill="#fff"/>
      <path d="M440 548 l48 48 l96 -100" fill="none" stroke="#000" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>
    </mask>
  </defs>
  <g fill="none" stroke="${w}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round" opacity="${mono?1:0.95}">
    <path d="M312 382 v-70 h70"/>
    <path d="M712 642 v70 h-70"/><path d="M382 712 h-70 v-70"/>
  </g>
  <g filter="url(#sh)" ${mono?'mask="url(#cut)"':''}>
    <rect x="382" y="392" width="260" height="270" rx="44" fill="${w}"/>
    ${mono?'':`<path d="M426 392 h172 a44 44 0 0 1 44 44 v26 h-260 v-26 a44 44 0 0 1 44 -44z" fill="url(#hd)"/>
    <path d="M440 548 l48 48 l96 -100" fill="none" stroke="url(#ck)" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>`}
  </g>
  <g fill="${mono?'#fff':'#FFE066'}" filter="url(#sh)">
    <path d="M680 270 C688 322 704 338 756 346 C704 354 688 370 680 422 C672 370 656 354 604 346 C656 338 672 322 680 270Z"/>
  </g>`;
}
const svg = (inner, extra='') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${extra}${inner}</svg>`;
const scaled = (s, mono) => `<g transform="translate(512 512) scale(${s}) translate(-512 -512)">${content(mono)}</g>`;
const files = {
  full: svg(BG + scaled(1.3)),                        // legacy / play store, full square
  fg: svg(scaled(1.0)),                               // adaptive foreground (108dp canvas)
  bg: svg(BG),
  mono: svg(scaled(1.0, true)),
};
for (const [k,v] of Object.entries(files)) fs.writeFileSync(__dirname + '/' + k + '.svg', v);
(async()=>{
  const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1024,height:1024}});
  for (const k of Object.keys(files)) {
    await p.goto('file://' + __dirname + '/' + k + '.svg');
    await p.screenshot({path: __dirname + '/' + k + '.png', omitBackground:true});
  }
  await b.close();
})();
