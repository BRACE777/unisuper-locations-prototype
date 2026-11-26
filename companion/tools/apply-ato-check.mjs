// Saves the result of dist/ato-check.js (see tools/make-ato-check.mjs) into data/ato-excerpts.json:
// each page's QC number, "Last updated" date and the date it was checked, and for each excerpt the heading
// it sits under (h2, and the h3 within it if any). Prints any problems the check found and exits 1 if there were some.
// Run: node companion/tools/apply-ato-check.mjs <result.json>
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('Usage: node companion/tools/apply-ato-check.mjs <result.json>'); process.exit(2); }
const result = JSON.parse(readFileSync(file, 'utf8'));
const target = new URL('../data/ato-excerpts.json', import.meta.url);
const data = JSON.parse(readFileSync(target, 'utf8'));

let updated = 0;
for (const page of data.pages) {
  const r = result.pages[page.id];
  if (!r) continue;
  if (r.qc) page.qc = r.qc;
  if (r.updated) page.updated = r.updated;
  page.retrieved = result.checked;
  // Only keep headings for excerpts that are still in the file, in excerpt order.
  page.anchors = Object.fromEntries(page.excerpts.filter((e) => r.anchors[e]).map((e) => [e, r.anchors[e]]));
  page.subsections = Object.fromEntries(page.excerpts.filter((e) => r.anchors[e] && r.subsections?.[e]).map((e) => [e, r.subsections[e]]));
  const used = new Set(Object.values(page.anchors));
  page.sections = Object.fromEntries(Object.entries(r.sections).filter(([id]) => used.has(id)));
  updated++;
}
writeFileSync(target, JSON.stringify(data, null, 2) + '\n');
console.log(`Updated ${updated} of ${data.pages.length} ATO pages (checked ${result.checked}).`);
if (result.problems.length) {
  console.log(`\n${result.problems.length} problem(s) to fix in the data:\n` + result.problems.map((p) => '  ' + p).join('\n'));
  process.exit(1);
}
