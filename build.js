// Copies just the site (no local server, notes or editor config) into dist/ for a static host.
// `npm run build`, then drag dist/ onto https://app.netlify.com/drop
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('./', import.meta.url);
const out = new URL('./dist/', import.meta.url);

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const path of ['index.html', 'css', 'js']) {
  cpSync(new URL(path, root), new URL(path, out), { recursive: true });
}
// The call companion is prebuilt (it needs the PDS PDFs and Excel tooling) and committed in
// companion/site/; it's published at /companion/.
cpSync(new URL('companion/site/', root), new URL('companion/', out), { recursive: true });
// The DB debate deck is one self-contained file, built from debate/src.html; it's published at /debate/.
mkdirSync(new URL('debate/', out));
cpSync(new URL('debate/index.html', root), new URL('debate/index.html', out));
console.log('Built dist/ (index.html, css, js, companion/, debate/). Drag the dist folder onto https://app.netlify.com/drop');
