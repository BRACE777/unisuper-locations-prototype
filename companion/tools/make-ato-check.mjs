// Writes dist/ato-check.js: a check of every ATO page the companion quotes, run in an ordinary browser.
// ato.gov.au refuses automated downloads, so this runs in your own browser instead of from Node:
//   1. node companion/tools/make-ato-check.mjs   (add page ids, e.g. ato-ntc, to check only those)
//   2. open any page on www.ato.gov.au, open the developer console (F12), paste the contents of
//      dist/ato-check.js and press Enter. It reads each quoted page (as the browser normally would).
//   3. it prints problems, and the result as JSON (also copied to the clipboard where the console allows).
//      Save that as a .json file and run: node companion/tools/apply-ato-check.mjs <that file>
// For each page it records the QC number and "Last updated" date; for each excerpt, the heading (h2) it sits
// under (and the h3 within it, if any); and for each quote a card cites, whether the link's text fragment lands on it (the words must be on the
// page exactly as written, and the first match on the page must be this quote).
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { loadSupplementary } from './lib/quotes.mjs';
import { fragmentParts } from './lib/fragment.mjs';

const root = new URL('../', import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(`data/${f}`, root), 'utf8'));
const supp = loadSupplementary(root);

// Every ATO quote anywhere in the data (cards, explainers, checklists, timeframes, rates).
const quotes = new Map();
function walk(node) {
  if (Array.isArray(node)) return node.forEach(walk);
  if (!node || typeof node !== 'object') return;
  if (typeof node.doc === 'string' && typeof node.quote === 'string' && supp[node.doc]?.kind === 'ato') {
    quotes.set(node.doc + '\n' + node.quote, { doc: node.doc, quote: node.quote, ...fragmentParts(node.quote) });
  }
  Object.values(node).forEach(walk);
}
for (const f of readdirSync(new URL('data/rules/', root))) walk(read(`rules/${f}`));
['explainers.json', 'procedures.json', 'timeframes.json', 'rates.json'].forEach((f) => walk(read(f)));

// Optional page ids on the command line check only those pages (e.g. newly added ones); the rest keep their headings.
const only = process.argv.slice(2);
const pick = (id) => !only.length || only.includes(id);
const DATA = {
  pages: Object.values(supp).filter((p) => p.kind === 'ato' && pick(p.id)).map(({ id, url, excerpts }) => ({ id, url, excerpts })),
  quotes: [...quotes.values()].filter((q) => pick(q.doc))
};

const snippet = `// Companion: check the ATO pages it quotes. Paste into the console on any www.ato.gov.au page.
(async () => {
  const DATA = ${JSON.stringify(DATA)};
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const low = (s) => norm(s).toLowerCase();
  const out = { checked: new Date().toLocaleDateString('en-CA'), pages: {}, problems: [] };
  for (const p of DATA.pages) {
    let html;
    try {
      const r = await fetch(p.url);
      if (!r.ok) { out.problems.push(p.id + ': the page returned HTTP ' + r.status + ' (moved or removed?) ' + p.url); continue; }
      html = await r.text();
    } catch (e) { out.problems.push(p.id + ': could not load ' + p.url); continue; }
    const d = new DOMParser().parseFromString(html, 'text/html');
    d.querySelectorAll('script, style, noscript, template').forEach((e) => e.remove());
    const body = d.querySelector('[id^=content-body]') || d.querySelector('main') || d.body;
    const updated = (norm(d.body.textContent).match(/Last updated (\\d{1,2} [A-Z][a-z]+ \\d{4})/) || [])[1] || null;
    const info = { qc: norm((d.querySelector('#quickCode') || {}).textContent) || null, updated, anchors: {}, sections: {}, subsections: {} };
    const all = [...body.querySelectorAll('*')];
    const heads = [...body.querySelectorAll('h2, h3')];
    for (const ex of p.excerpts) {
      const nx = low(ex);
      // The innermost element holding the excerpt's first appearance on the page.
      const hit = all.find((e) => low(e.textContent).includes(nx) && ![...e.children].some((c) => low(c.textContent).includes(nx)));
      if (!hit) { out.problems.push(p.id + ': excerpt no longer on the page: "' + ex.slice(0, 80) + '"'); continue; }
      // The h2 above it (ATO h2s have ids to link to) and any h3 between them (they don't).
      let h = null, sub = null;
      for (const x of heads) {
        if (x === hit || x.contains(hit) || (hit.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
        if (x.tagName === 'H2') { h = x; sub = null; } else sub = x;
      }
      if (h && h.id) { info.anchors[ex] = h.id; info.sections[h.id] = norm(h.textContent); if (sub) info.subsections[ex] = norm(sub.textContent); }
    }
    // The browser highlights the first match on the whole page, matching the words exactly (any case).
    const text = low(d.body.textContent);
    for (const q of DATA.quotes.filter((x) => x.doc === p.id)) {
      const whole = low(q.quote), at = text.indexOf(whole);
      if (at < 0) { out.problems.push(p.id + ': link text not on the page as written (check apostrophes and dashes): "' + q.quote.slice(0, 80) + '"'); continue; }
      if (text.indexOf(low(q.start)) !== at) out.problems.push(p.id + ': the link would stop at an earlier match of "' + q.start + '"');
      else if (q.end && text.indexOf(low(q.end), at + low(q.start).length) !== at + whole.length - low(q.end).length) out.problems.push(p.id + ': the highlight would end early, at an earlier "' + q.end + '"');
    }
    out.pages[p.id] = info;
  }
  console.log(out.problems.length ? out.problems.length + ' problem(s):\\n' + out.problems.join('\\n') : 'All ' + DATA.pages.length + ' pages and ' + DATA.quotes.length + ' quoted links check out.');
  const json = JSON.stringify(out, null, 2);
  try { if (typeof copy === 'function') { copy(json); console.log('Result copied to the clipboard: save it as a .json file for apply-ato-check.mjs.'); } } catch (e) {}
  return out;
})();
`;

mkdirSync(new URL('dist/', root), { recursive: true });
writeFileSync(new URL('dist/ato-check.js', root), snippet);
console.log(`Wrote dist/ato-check.js: ${DATA.pages.length} ATO pages, ${DATA.quotes.length} quoted links. Paste it into the console on any www.ato.gov.au page.`);
