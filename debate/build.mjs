// Builds debate/index.html from debate/src.html with the companion's fonts embedded, so the page
// works as a single file on any machine (double-click it, no server, no internet).
// Fonts: SIL Open Font Licence, see companion/src/fonts/OFL-*.txt.
import { readFileSync, writeFileSync } from 'node:fs';

const here = new URL('./', import.meta.url);
const fonts = new URL('../companion/src/fonts/', import.meta.url);
const font = (file, family, weights) => `@font-face{font-family:"${family}";font-style:normal;font-weight:${weights};font-display:swap;` +
  `src:url(data:font/woff2;base64,${readFileSync(new URL(file, fonts)).toString('base64')}) format("woff2")}`;
const css = font('schibsted-grotesk-latin.woff2', 'Schibsted Grotesk', '400 700') + font('azeret-mono-latin.woff2', 'Azeret Mono', '400 500');

const html = readFileSync(new URL('src.html', here), 'utf8').replace('/*FONTS*/', () => css);
writeFileSync(new URL('index.html', here), html);
console.log(`debate/index.html written (${Math.round(html.length / 1024)} KB)`);
