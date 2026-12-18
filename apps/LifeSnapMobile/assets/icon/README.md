# Ícone do LifeSnap

- `full.svg`: ícone completo (fundo em degradê + visor + agenda com check + brilho da IA).
- `fg.svg`, `bg.svg`, `mono.svg`: camadas do ícone adaptativo do Android (frente, fundo, monocromático para ícones temáticos do Android 13+).
- `play-store-512.png`: ícone para a ficha da Google Play (512×512, sem transparência).
- `icon-1024.png`: versão grande para site/marketing.

Para regerar os PNGs a partir dos SVGs: `node render-icon.js` (usa Playwright/Chromium), depois redimensione para os `mipmap-*`.
- `play-feature-graphic-1024x500.png`: recurso gráfico da ficha da Play Store, gerado a partir de `feature-graphic.html` (abra no Chromium em 1024×500 e tire um print).
