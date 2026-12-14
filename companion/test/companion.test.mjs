// Tests for the call companion: search quality, dates, and the quick drawdown calculator.
// Run after building: node --test companion/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const ctx = vm.createContext({ console });
for (const f of ['search.js', 'dates.js', 'parse.js', 'drawdown.js', 'calcs.js', 'guides.js']) {
  vm.runInContext(readFileSync(new URL(`src/${f}`, root), 'utf8'), ctx, { filename: f });
}
const { CompanionSearch, CompanionDates: D, CompanionDrawdown, CompanionParse: P, CompanionCalcs: C, CompanionGuides } = vm.runInContext('({ CompanionSearch, CompanionDates, CompanionDrawdown, CompanionParse, CompanionCalcs, CompanionGuides })', ctx);
const data = JSON.parse(readFileSync(new URL('dist/companion-data.json', root), 'utf8'));
const engine = CompanionSearch.create(data);
const strip = (t) => String(t).replace(/\{\{[a-z0-9-]+:/g, '').replace(/\}\}/g, '');
const cases = JSON.parse(readFileSync(new URL('test/search-cases.json', root), 'utf8'));

test('search: each query finds its card in the top three', () => {
  const misses = [];
  for (const c of cases.cases) {
    const type = c.type ?? 'rule';
    const res = engine.search(c.q, { product: c.product ?? '' }).results.filter((r) => r.type === type).slice(0, 3).map((r) => r.id);
    if (!res.includes(c.expect)) misses.push(`"${c.q}" -> expected ${c.expect}, got [${res.join(', ')}]`);
  }
  assert.deepEqual(misses, [], `${misses.length} of ${cases.cases.length} queries missed:\n${misses.join('\n')}`);
});

test('search: misspelt queries still find their card', () => {
  const misses = [];
  for (const c of cases.typos) {
    const type = c.type ?? 'rule';
    const res = engine.search(c.q).results.filter((r) => r.type === type).slice(0, 3).map((r) => r.id);
    if (!res.includes(c.expect)) misses.push(`"${c.q}" -> expected ${c.expect}, got [${res.join(', ')}]`);
  }
  assert.deepEqual(misses, [], misses.join(' | '));
});

test('search: everyday situations find the right card', () => {
  const misses = [];
  for (const c of cases.situations) {
    const type = c.type ?? 'rule';
    const res = engine.search(c.q).results.filter((r) => r.type === type).slice(0, 3).map((r) => r.id);
    if (!res.includes(c.expect)) misses.push(`"${c.q}" -> expected ${c.expect}, got [${res.join(', ')}]`);
  }
  assert.deepEqual(misses, [], misses.join(' | '));
});

test('search: correctly spelt words are never "corrected"', () => {
  const changed = [];
  for (const c of cases.cases) {
    const fixes = engine.correctQuery(c.q).fixes;
    if (fixes.length) changed.push(`${c.q}: ${fixes.map((f) => f.from + '>' + f.to).join(' ')}`);
  }
  for (const r of data.rules) {
    const fixes = engine.correctQuery(r.q).fixes;
    if (fixes.length) changed.push(`${r.id}: ${fixes.map((f) => f.from + '>' + f.to).join(' ')}`);
  }
  assert.deepEqual(changed, []);
});

test('search: the product filter hides cards that do not apply', () => {
  for (const c of cases.hidden) {
    const res = engine.search(c.q, { product: c.product });
    assert.ok(!res.results.some((r) => r.type === 'rule' && r.id === c.absent), `${c.absent} should be hidden for ${c.product}`);
    assert.ok(res.hidden > 0, 'hidden count should be reported');
  }
});

test('search: numbers are normalised the same way in queries and text', () => {
  for (const [q, n] of [['$6,000', '6000'], ['6k', '6000'], ['six thousand', '6000'], ['$2.1 million', '2100000'], ['two point one million', '2100000'], ['$32,500', '32500']]) {
    assert.ok(CompanionSearch.normaliseNumbers(q).includes(n), `${q} -> ${CompanionSearch.normaliseNumbers(q)}`);
  }
});

test('search: unknown queries fall back to PDS passages', () => {
  const pages = engine.searchPages('credit union', 3);
  assert.ok(pages.length > 0);
  assert.equal(pages[0].doc, 'flexi');
});

test('search: every query runs quickly', () => {
  const t0 = performance.now();
  for (const c of cases.cases) engine.search(c.q);
  const per = (performance.now() - t0) / cases.cases.length;
  assert.ok(per < 20, `average ${per.toFixed(1)} ms per query`);
});

test('dates: Victorian holidays and business days', () => {
  const cal = D.makeCalendar([]);
  assert.equal(D.ymd(D.easterSunday(2027)), '2027-03-28');
  assert.equal(D.ymd(D.easterSunday(2028)), '2028-04-16');
  // Christmas 2027 is a Saturday: Mon 27 and Tue 28 Dec are holidays.
  assert.equal(cal.holidayName(D.parse('2027-12-27')), 'Christmas Day (additional)');
  assert.equal(cal.holidayName(D.parse('2027-12-28')), 'Boxing Day (additional)');
  assert.equal(cal.holidayName(D.parse('2027-03-08')), 'Labour Day');
  assert.equal(cal.holidayName(D.parse('2027-06-14')), "King's Birthday");
  assert.equal(cal.holidayName(D.parse('2027-11-02')), 'Melbourne Cup');
  // 5 business days from Wed 23 Dec 2026: Thu 24, (Fri 25 Christmas, Mon 28 Boxing Day substitute),
  // Tue 29, Wed 30, Thu 31, (Fri 1 Jan) -> Mon 4 Jan 2027.
  const r = cal.addBusinessDays(D.parse('2026-12-23'), 5);
  assert.equal(D.ymd(r.date), '2027-01-04');
  assert.deepEqual([...r.skipped], ['2026-12-25 Christmas Day', '2026-12-28 Boxing Day (additional)', "2027-01-01 New Year's Day"]);
  // Easter 2027: 2 business days from Thu 25 Mar -> Wed 31 Mar.
  assert.equal(D.ymd(cal.addBusinessDays(D.parse('2027-03-25'), 2).date), '2027-03-31');
});

test('dates: months and years keep the day where possible', () => {
  assert.equal(D.ymd(D.addMonths(D.parse('2026-01-31'), 16)), '2027-05-31');
  assert.equal(D.ymd(D.addMonths(D.parse('2026-08-31'), 6)), '2027-02-28');
  assert.equal(D.ymd(D.addYears(D.parse('2028-02-29'), 3)), '2031-02-28');
});

const rates = data.rates;
const calc = (o) => CompanionDrawdown.calculate({ freq: 'Monthly', type: 'Retirement Phase', ...o }, rates);

test('drawdown: PDS worked examples (same as the Excel checks)', () => {
  const gavin = calc({ dob: D.parse('1959-05-14'), start: D.parse('2026-10-01'), balance: 500000 });
  assert.equal(gavin.age, 67);
  assert.equal(gavin.daysLeft, 273);
  assert.equal(gavin.proMin, 18700);
  assert.equal(gavin.payments, 9);
  assert.equal(gavin.perMin, 2080);
  const stacey = calc({ dob: D.parse('1964-03-02'), start: D.parse('2026-07-01'), balance: 300000, type: 'TTR' });
  assert.equal(stacey.proMin, 12000);
  assert.equal(stacey.max, 30000);
  const bryn = calc({ dob: D.parse('1965-08-20'), start: D.parse('2027-04-01'), balance: 400000, type: 'TTR' });
  assert.equal(bryn.payments, 3);
  assert.equal(bryn.perMax, 13330);
});

test('drawdown: frequencies, leap year and warnings', () => {
  const base = { dob: D.parse('1959-05-14'), balance: 500000 };
  assert.equal(calc({ ...base, start: D.parse('2026-10-15'), freq: 'Quarterly' }).payments, 3);
  assert.equal(calc({ ...base, start: D.parse('2027-01-15'), freq: 'Half-yearly' }).payments, 1);
  assert.equal(calc({ ...base, start: D.parse('2026-10-01'), freq: 'Fortnightly', anchor: D.parse('2026-11-13') }).payments, 20);
  const est = calc({ ...base, start: D.parse('2026-10-01'), freq: 'Fortnightly' });
  assert.equal(est.payments, 20); // 273 days / 14, rounded
  assert.ok(est.warnings.some((w) => strip(w).startsWith('Fortnightly payments left is an estimate')));
  assert.equal(calc({ ...base, start: D.parse('2028-06-10') }).daysYear, 366);
  assert.ok(calc({ ...base, start: D.parse('2027-06-10') }).warnings.some((w) => strip(w).startsWith('Starts in June')));
  assert.ok(calc({ dob: D.parse('1952-03-10'), start: D.parse('2026-10-01'), balance: 500000 }).warnings.some((w) => strip(w).includes('steps up from 5% to 6%')));
  assert.ok(calc({ ...base, start: D.parse('2026-10-01'), balance: 20000 }).warnings.some((w) => strip(w).startsWith('Below the $25,000')));
  assert.ok(calc({ dob: D.parse('1970-01-01'), start: D.parse('2026-10-01'), balance: 300000, type: 'TTR' }).warnings.some((w) => strip(w).includes('Under preservation age')));
});

test('data: every PDS quote resolved to a PDF page', () => {
  const missing = [];
  const walk = (n, path) => {
    if (Array.isArray(n)) return n.forEach((x, i) => walk(x, `${path}[${i}]`));
    if (!n || typeof n !== 'object') return;
    if (typeof n.quote === 'string' && typeof n.doc === 'string' && !/^(ato|web)-/.test(n.doc) && !n.page) missing.push(path);
    for (const [k, v] of Object.entries(n)) if (v && typeof v === 'object') walk(v, `${path}.${k}`);
  };
  walk([data.rates, data.rules, data.forms, data.timeframes, data.explainers], 'bundle');
  assert.deepEqual(missing, []);
});

const iso = (d) => (d ? P.iso(d) : null);
test('parse: dates typed the way they appear on screen', () => {
  for (const [text, want] of [
    ['14/5/1959', '1959-05-14'], ['14/05/1959', '1959-05-14'], ['14.05.1959', '1959-05-14'], ['14-5-1959', '1959-05-14'],
    ['14051959', '1959-05-14'], ['1959-05-14', '1959-05-14'], ['14 May 1959', '1959-05-14'], ['14th may 1959', '1959-05-14'],
    ['May 14, 1959', '1959-05-14'], ['31/2/2027', null], ['hello', null],
  ]) assert.equal(iso(P.parseDate(text, 'past')), want, text);
  assert.equal(iso(P.parseDate('14/5/59', 'past')), '1959-05-14');
  assert.equal(iso(P.parseDate('1/10/26', 'any')), '2026-10-01');
  assert.equal(iso(P.parseDate('140559', 'past')), '1959-05-14');
  assert.ok(P.parseDate('today', 'any'));
});

test('parse: money and the member box', () => {
  for (const [text, want] of [['500000', 500000], ['$500,000.00', 500000], ['500k', 500000], ['1.2m', 1200000], ['$ 25 000', 25000], ['abc', null]]) {
    assert.equal(P.parseMoney(text), want, text);
  }
  assert.equal(P.parseAgeOrDate('67').age, 67);
  assert.equal(iso(P.parseAgeOrDate('14/5/1959').dob), '1959-05-14');
  assert.equal(P.parseAgeOrDate('5'), null);
});

test('parse: quick entry line', () => {
  const q = P.parseQuick('14/5/1959 500k 1/10/2026 TTR fortnightly');
  assert.equal(iso(q.dob), '1959-05-14');
  assert.equal(iso(q.start), '2026-10-01');
  assert.equal(q.balance, 500000);
  assert.equal(q.type, 'TTR');
  assert.equal(q.freq, 'Fortnightly');
  const q2 = P.parseQuick('age 67 $350,000 quarterly');
  assert.equal(q2.age, 67);
  assert.equal(q2.balance, 350000);
  assert.equal(q2.freq, 'Quarterly');
});

test('drawdown: works from an age when there is no date of birth', () => {
  const r = CompanionDrawdown.calculate({ age: 67, start: D.parse('2026-10-01'), balance: 500000, freq: 'Monthly', type: 'Retirement Phase' }, rates);
  assert.equal(r.proMin, 18700);
  assert.equal(r.pctNext, null);
  assert.ok(r.warnings.some((w) => strip(w).startsWith('Age entered without a date of birth')));
});

test('data: ATO sources are supplementary only', () => {
  for (const r of data.rules) {
    assert.ok(r.sources.length > 0, `${r.id} has no PDS source`);
    for (const s of r.sources) assert.ok(!s.doc.startsWith('ato-'), `${r.id} cites the ATO as its main source`);
  }
  assert.ok(data.rules.filter((r) => r.ato && r.ato.length).length >= 20, 'expected ATO links on at least 20 cards');
});

test('sources: ATO links open at the quoted words, under the heading they sit in', async () => {
  const { textFragment } = await import(new URL('tools/lib/fragment.mjs', root));
  // Short quotes whole; longer ones by first six and last four words; '-' and ',' escaped.
  assert.equal(textFragment('From 1 July 2026, the cap is $32,500.'), 'From%201%20July%202026%2C%20the%20cap%20is%20%2432%2C500.');
  assert.equal(textFragment('one two three four five six seven eight nine ten eleven'), 'one%20two%20three%20four%20five%20six,eight%20nine%20ten%20eleven');
  assert.ok(textFragment('non-concessional').includes('non%2Dconcessional'));

  const kinds = Object.fromEntries(data.sources.map((d) => [d.id, d.kind]));
  const supp = [];
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== 'object') return;
    if (typeof n.doc === 'string' && typeof n.quote === 'string' && kinds[n.doc] !== 'pds' && kinds[n.doc] !== 'form') supp.push(n);
    Object.values(n).forEach(walk);
  };
  walk([data.rules, data.explainers, data.procedures, data.timeframes, data.rates]);
  const ato = supp.filter((s) => kinds[s.doc] === 'ato');
  assert.ok(ato.length > 80, 'expected ATO quotes across cards, explainers, checklists and rates');
  for (const s of ato) {
    assert.ok(s.frag && s.anchor && s.section, `${s.doc} "${s.quote.slice(0, 50)}" has no sentence link or heading`);
    assert.ok(s.anchor.startsWith('ato-'), `${s.doc}: unexpected anchor ${s.anchor}`);
    // Page summaries ("How to…", "Eligibility criteria…") were swapped for the rule pages themselves.
    assert.ok(!/^(How to access|When you can access super early|Eligibility criteria|How much you can access|How to deal with)/.test(s.quote), `${s.doc} quotes a page summary`);
  }
  assert.ok(data.sources.filter((d) => d.kind === 'ato').every((d) => /^QC\d+$/.test(d.qc)), 'every ATO page has its QC number');
  for (const s of supp.filter((x) => kinds[x.doc] === 'web')) assert.ok(s.where, `${s.doc} "${s.quote.slice(0, 50)}" has no location on the page`);

  const app = loadApp();
  const run = (code) => vm.runInContext(code, app, { timeout: 3000 });
  app.item = data.rules.find((r) => r.id === 'carry-forward');
  const html = run('api.RENDER.rule(item)');
  assert.ok(html.includes('concessional-contributions-cap#:~:text=You%20can%20carry%20forward'), 'carry-forward links to its sentence');
  assert.ok(html.includes('Under: Carry forward unused contribution cap amounts'));
  assert.ok(html.includes('QC 19749'));
  // Copied notes label each supplementary page by kind, with the link that opens at the sentence.
  const copy = html.match(/data-copy="([^"]*)"/)[1].replace(/&#10;|\n/g, '\n');
  assert.ok(/See also:\s+ATO: Concessional contributions cap › Carry forward unused contribution cap amounts https:\/\/www\.ato\.gov\.au\/\S+:~:text=/.test(copy), 'copy text names the ATO page and section');
  assert.ok(!copy.includes('(ATO)'));
  app.item = data.rules.find((r) => r.id === 'hardship');
  const hard = run('api.RENDER.rule(item)');
  assert.ok(hard.includes('UniSuper form · supplementary') && hard.includes('ATO · supplementary'));
  app.item = data.timeframes.find((t) => t.id === 'pension-lump-sum');
  assert.ok(run('api.RENDER.timeframe(item)').includes('Look under: Currently retired? Withdrawing from your Flexi Pension is easy › Eligibility'));
  app.item = data.procedures.find((p) => p.id === 'hardship');
  const proc = run('api.procedureView(item)');
  assert.ok(proc.includes('Open on ato.gov.au') && proc.includes('preventing foreclosure or forced sale of your home.'));

  // PDS quotes name the heading they sit under (tools/pds-sections.py), on the card and in copied notes.
  const pds = [];
  const walkPds = (n) => {
    if (Array.isArray(n)) return n.forEach(walkPds);
    if (!n || typeof n !== 'object') return;
    if (typeof n.doc === 'string' && typeof n.quote === 'string' && kinds[n.doc] === 'pds') pds.push(n);
    Object.values(n).forEach(walkPds);
  };
  walkPds([data.rules, data.explainers, data.procedures, data.timeframes, data.rates]);
  assert.ok(pds.filter((s) => s.section).length / pds.length > 0.9, 'most PDS quotes have a section heading');
  const nom = pds.find((s) => s.quote.startsWith('you can make a separate binding nomination for each account'));
  assert.equal(nom.section, 'Nominating your beneficiaries › Binding death benefit nominations');
  app.item = data.rules.find((r) => r.sources.some((s) => s === nom || s.quote === nom.quote));
  const card = run('api.RENDER.rule(item)');
  assert.ok(card.includes('Under: Nominating your beneficiaries › Binding death benefit nominations'));
  assert.ok(card.includes('under &quot;Nominating your beneficiaries › Binding death benefit nominations&quot;') || card.includes('under "Nominating your beneficiaries'), 'copied source names the heading');
});

test('checklists: every member note uses an age condition and only the blanks an age fills', () => {
  const AGE = new Set(['under_25', 'under_55', 'under_60', 'over_60', 'age_67_74', 'age_75_plus', 'preservation_reached', 'preservation_not_reached']);
  for (const p of data.procedures) for (const st of p.steps) for (const n of st.member ?? []) {
    assert.ok(AGE.has(n.cond), `${p.id}: ${n.cond} isn't an age condition`);
    for (const m of n.text.matchAll(/\{(\w+)\}/g)) assert.ok(['name', 'age', 'presAge'].includes(m[1]), `${p.id}: blank {${m[1]}} can't be filled`);
  }
});

test('assumptions: every marker in the code and data names a registered assumption', () => {
  const ids = new Set(data.assumptions.map((a) => a.id));
  const used = new Set();
  for (const f of ['app.js', 'drawdown.js', 'figures.js', 'calcs.js', 'guides.js']) {
    const src = readFileSync(new URL(`src/${f}`, root), 'utf8');
    for (const m of src.matchAll(/\{\{([a-z0-9-]+):/g)) used.add(m[1]);
    for (const m of src.matchAll(/assume(?:Span)?\('([a-z0-9-]+)'/g)) used.add(m[1]);
  }
  for (const m of JSON.stringify([data.rules, data.procedures, data.timeframes, data.explainers]).matchAll(/\{\{([a-z0-9-]+):/g)) used.add(m[1]);
  for (const id of used) assert.ok(ids.has(id), `unknown assumption ${id}`);
  const unused = [...ids].filter((id) => !used.has(id));
  assert.deepEqual(unused, [], 'registered but never shown');
});

test('explainers: three levels of steps and blocks, with links that resolve', () => {
  const kinds = ['lead', 'options', 'table', 'example', 'note'];
  const exists = {
    rule: new Set(data.rules.map((r) => r.id)), proc: new Set(data.procedures.map((p) => p.id)),
    form: new Set(data.forms.map((f) => f.id)), timeframe: new Set(data.timeframes.map((t) => t.id)), explainer: new Set(data.explainers.map((x) => x.id)),
  };
  for (const e of data.explainers) {
    for (const v of ['simple', 'standard', 'detailed']) {
      assert.ok(Array.isArray(e[v]) && e[v].length >= 2, `${e.id} ${v} needs at least two blocks`);
      for (const b of e[v]) assert.ok(typeof b === 'string' || kinds.some((k) => k in b), `${e.id} ${v}: unknown block ${JSON.stringify(b).slice(0, 60)}`);
    }
    for (const old of ['short', 'walk', 'example', 'kid', 'plain', 'member']) assert.equal(e[old], undefined, `${e.id} still has ${old}`);
    assert.ok(e.links && e.links.length, `${e.id} has no links`);
    for (const l of e.links) {
      const [kind, id] = Object.entries(l)[0];
      assert.ok(kind === 'calc' || exists[kind]?.has(id), `${e.id} links to missing ${kind} ${id}`);
    }
  }
  const drawdown = data.explainers.find((x) => x.id === 'drawdown-order');
  for (const v of ['simple', 'standard', 'detailed']) assert.equal(drawdown[v].find((b) => b.options).options.length, 3, 'drawdown order shows its three methods as options');
});

// Loads the page script against a stand-in DOM and renders every card. A time limit turns a
// rendering loop (which would freeze the real page) into a failed test.
function loadApp(patch) {
  const el = () => {
    const e = {
      value: '', textContent: '', innerHTML: '', hidden: false, style: { setProperty() {} }, offsetHeight: 60, offsetWidth: 300, files: null,
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {}, getAttribute: () => null, hasAttribute: () => false, removeAttribute() {}, addEventListener() {},
      querySelector: () => null, querySelectorAll: () => [], contains: () => true, appendChild() {}, focus() {}, select() {}, click() {},
      getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 0, right: 0 }), closest: () => null, scrollIntoView() {},
    };
    e.querySelector = () => el();
    return e;
  };
  const els = {};
  const raw = JSON.parse(readFileSync(new URL('dist/companion-data.json', root), 'utf8'));
  const bundle = JSON.stringify(patch ? patch(raw) : raw);
  const document = {
    getElementById: (id) => (els[id] ||= Object.assign(el(), id === 'data' ? { textContent: bundle } : {})),
    querySelector: () => el(), querySelectorAll: () => [], createElement: () => el(), addEventListener() {},
    documentElement: el(), body: el(), activeElement: el(),
  };
  const window = { __companionTest: {}, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, scrollTo() {}, innerWidth: 1366, innerHeight: 768, isSecureContext: false };
  const appCtx = vm.createContext({ console, document, window, navigator: {}, setTimeout, clearTimeout, URL, Blob: class {} });
  for (const f of ['search.js', 'dates.js', 'parse.js', 'drawdown.js', 'figures.js', 'calcs.js', 'guides.js', 'charts.js', 'app.js']) {
    vm.runInContext(readFileSync(new URL(`src/${f}`, root), 'utf8'), appCtx, { filename: f, timeout: 5000 });
  }
  appCtx.api = window.__companionTest.api;
  return appCtx;
}

test('page: every card, checklist and explainer renders without hanging', () => {
  const app = loadApp();
  const run = (code) => vm.runInContext(code, app, { timeout: 3000 });
  const types = { rule: 'rules', form: 'forms', timeframe: 'timeframes', explainer: 'explainers', procedure: 'procedures' };
  for (const [type, list] of Object.entries(types)) {
    for (const x of data[list]) {
      app.item = x;
      const html = type === 'procedure' ? run('api.procedureView(item)') : run(`api.RENDER.${type}(item)`);
      assert.ok(html.length > 100, `${type} ${x.id} rendered nothing`);
      assert.ok(!/\{\{[a-z0-9-]+:/.test(html), `${type} ${x.id} shows a raw assumption marker`);
      run(`api.state.sel = { type: '${type}', id: item.id }; api.sideHtml()`);
    }
  }
  // Checklists again at several ages, so the age notes render too.
  for (const age of ['20', '50', '58', '62', '70', '80', '14/5/1966']) {
    app.age = age;
    run('api.setMember(age, "render")');
    for (const p of data.procedures) { app.item = p; assert.doesNotMatch(run('api.procedureView(item)'), /\{(name|age|presAge)\}/, `${p.id} at ${age}: unfilled blank`); }
  }
  assert.ok(run('api.startHtml()').includes('What did the member ask?'));
  assert.ok(run('api.datesToolHtml()').includes('When is it due?'));
});

test('search: common words and small-word phrases do not hijack results', () => {
  const top = (q) => engine.search(q).results.slice(0, 3).map((r) => r.id);
  assert.notEqual(top('super')[0], 'conditions-of-release', '"super" alone should not jump to conditions of release');
  assert.ok(!top('when will I get my money').includes('lpr'), '"when will…" should not bring up estates');
  assert.ok(!top('how much does my employer pay').some((id) => /fee/.test(id)), '"how much does…" should not bring up fees');
  assert.deepEqual([...engine.correctQuery('dying of cancer').fixes], [], 'cancer is a real word, not a typo of cancel');
  assert.deepEqual([...engine.correctQuery('im sick and cant work anymore').fixes], []);
  const fix = engine.correctQuery('insurence').fixes[0];
  assert.equal(fix && fix.to, 'insurance', 'corrections show a whole word, not a stem');
});

test('search: the wording of the question picks the kind of answer', () => {
  const first = (q) => engine.search(q).results[0];
  assert.equal(first('how long does a rollover take').type, 'timeframe');
  assert.equal(first('how long for my lump sum').type, 'timeframe');
  assert.equal(first('what form to change my address').type, 'form');
  assert.equal(first('whats the difference between ttr and retirement phase').type, 'explainer');
  // The very first result, across every type, for questions consultants hear daily.
  for (const [q, id] of [['how young super', 'pa-eligibility'], ['sal sac', 'salary-sacrifice'], ['my husband died', 'manual-death-benefit-claim'],
    ['get rid of my insurance', 'opt-out'], ['backpacker super', 'dasp'], ['ex wife wants my super', 'family-law']]) {
    assert.equal(first(q).id, id, `"${q}" should put ${id} first`);
  }
});

test('drawdown: an age alone still settles preservation age', () => {
  const start = new Date(2026, 10, 1);
  const at = (age, type) => CompanionDrawdown.calculate({ age, start, balance: 300000, type, freq: 'Monthly' }, data.rates);
  assert.equal(at(62, 'TTR').preservationReached, true);
  assert.ok(!at(62, 'TTR').warnings.some((w) => /Under preservation age/.test(w)));
  assert.equal(at(58, 'TTR').preservationAge, 60);
  assert.ok(at(58, 'TTR').warnings.some((w) => /Under preservation age \(60\)/.test(w)));
});

test('parse: the member box rejects ages and birth dates that cannot be right', () => {
  assert.equal(P.parseAgeOrDate('14').age, 14);
  assert.equal(P.parseAgeOrDate('110').age, 110);
  assert.ok(P.parseAgeOrDate('114').error, '114 is outside the ages the box takes');
  assert.ok(P.parseAgeOrDate('12').error);
  const thisYear = new Date().getFullYear();
  assert.ok(P.parseAgeOrDate('1/1/' + thisYear).error, 'born this year');
  assert.ok(P.parseAgeOrDate('1/1/' + (thisYear - 5)).error, 'five years old');
  assert.ok(P.parseAgeOrDate('14/5/1959').dob);
});

test('search: every common misspelling of beneficiary is read as beneficiary', () => {
  for (const w of ['benificiary', 'beneficary', 'benefishary', 'benefeciary', 'benificary', 'beneficiery', 'benefitiary', 'benefiary', 'beneficairy', 'beneficiry', 'bennificiary', 'benefactor', 'nominee']) {
    const fix = engine.correctQuery(w).fixes[0];
    assert.equal(fix && fix.to, 'beneficiary', `${w} should be read as beneficiary`);
    assert.equal(engine.search(w).results[0].id, 'nom-types', `${w} should put the nomination types card first`);
  }
});

test('internal notes: shown from a local file, never in the published page', () => {
  const example = JSON.parse(readFileSync(new URL('data/internal.example.json', root), 'utf8'));
  const app = loadApp((d) => ({ ...d, internal: example, local: { ...d.local, internal: true } }));
  const run = (code) => vm.runInContext(code, app, { timeout: 3000 });
  app.item = data.rules.find((r) => r.id === 'hardship');
  assert.match(run('api.RENDER.rule(item)'), /Internal · team only/);
  app.item = data.rules.find((r) => r.id === 'claims');
  assert.match(run('api.RENDER.rule(item)'), /Refer to/);
  assert.match(run('api.startHtml()'), /Start of call · internal/);
  // Without the local file there is no internal box anywhere.
  const pub = loadApp();
  pub.item = data.rules.find((r) => r.id === 'hardship');
  assert.doesNotMatch(vm.runInContext('api.RENDER.rule(item)', pub, { timeout: 3000 }), /Internal · team only/);
  // The published page is built from the public data only.
  const site = readFileSync(new URL('site/index.html', root), 'utf8');
  assert.doesNotMatch(site, /"internal":\{|"kind":"internal"/);
  assert.equal(data.internal, null);
});

test('missed searches: member numbers, TFNs and emails are blanked before saving', () => {
  const app = loadApp();
  const scrub = (s) => vm.runInContext(`api.scrub(${JSON.stringify(s)})`, app);
  assert.equal(scrub('member 12345678 withdrawal'), 'member ###### withdrawal');
  assert.equal(scrub('tfn 123 456 789'), 'tfn ######');
  assert.equal(scrub('email jo@example.com about split'), 'email [email] about split');
  assert.equal(scrub('ttr max 10%'), 'ttr max 10%');
});

test('calculators: caps, top-ups, spouse offset, Division 293 and cover by age', () => {
  const r = data.rates;
  const c = C.caps({ salary: 100000, employerRate: 0.12, salarySacrifice: 10000, tsb: 800000, age: 50, ncc: 0 }, r);
  assert.equal(c.cc, 22000); assert.equal(c.ccLeft, 10500);
  assert.equal(c.nccAvailable, 390000); assert.equal(c.period, 'Three years');
  assert.equal(C.caps({ tsb: 1900000, age: 50 }, r).nccAvailable, 260000);
  assert.equal(C.caps({ tsb: 2000000, age: 50 }, r).nccAvailable, 130000);
  assert.equal(C.caps({ tsb: 2200000, age: 50 }, r).nccAvailable, 0);
  assert.equal(C.caps({ tsb: 800000, age: 76 }, r).nccAvailable, 130000, 'no bring-forward at 75+');
  assert.equal(C.caps({ cc: 0, tsb: 600000, carryForward: 20000 }, r).ccAvailable, 32500, 'no carry-forward from $500,000');
  assert.equal(C.caps({ tsb: 400000, carryForward: 20000 }, r).ccAvailable, 52500);

  assert.equal(C.topups({ income: 40000, ncc: 1000 }, r).co, 500);
  assert.equal(C.topups({ income: 56793, ncc: 1000 }, r).co, 250, 'halfway through the taper');
  assert.equal(C.topups({ income: 64293, ncc: 1000 }, r).co, 0);
  assert.equal(C.topups({ income: 40000, ncc: 400 }, r).co, 200, '50 cents a dollar');
  assert.equal(C.topups({ income: 30000, cc: 5000 }, r).listo, 500);
  assert.equal(C.topups({ income: 30000, cc: 2000 }, r).listo, 300);
  assert.equal(C.topups({ income: 37001, cc: 2000 }, r).listo, 0);

  assert.equal(C.spouseOffset({ spouseIncome: 30000, contribution: 3000 }, r).offset, 540);
  assert.equal(C.spouseOffset({ spouseIncome: 38500, contribution: 3000 }, r).offset, 270);
  assert.equal(C.spouseOffset({ spouseIncome: 40000, contribution: 3000 }, r).offset, 0);
  assert.equal(C.spouseOffset({ spouseIncome: 20000, contribution: 1000 }, r).offset, 180);

  assert.equal(C.div293({ income: 240000, cc: 30000 }, r).tax, 3000);
  assert.equal(C.div293({ income: 300000, cc: 30000 }, r).tax, 4500);
  assert.equal(C.div293({ income: 200000, cc: 30000 }, r).applies, false);
  // Excess over the cap isn't a Division 293 contribution (How super works p12).
  const high = C.div293({ income: 300000, cc: 60000 }, r);
  assert.equal(high.counted, 32500); assert.equal(high.excess, 27500); assert.equal(high.tax, 4875);
  assert.equal(C.div293({ income: 3000000, cc: 32500 }, r).tax, 4875, 'a $3 million income');


  assert.equal(C.cover({ age: 35, units: 10 }, r).cover, 266000, 'the PDS example');
  assert.equal(C.cover({ age: 55, units: 10 }, r).cover, 86000);
  assert.equal(C.cover({ age: 38, units: 1 }, r).peak.age, 38);
  assert.equal(C.cover({ units: 10 }, r).curve.length, 61);

  // Income Protection: units from salary are rounded UP (Insurance PDS p5: Angela $120,000 -> 19.62 -> 20;
  // Accumulation 1 PDS p3: $130,000 -> 21.25 -> 22; Insurance PDS p13: Kent $90,000 -> 14.71 -> 15).
  assert.equal(C.ipCover({ salary: 120000 }, r).noEvidence, 20);
  assert.equal(C.ipCover({ salary: 130000 }, r).noEvidence, 22);
  assert.equal(C.ipCover({ salary: 90000 }, r).noEvidence, 15);
  // Without health evidence at most 23 units; with the Insurer's acceptance at most 69 (p29), both within 85% of salary.
  const hi = C.ipCover({ salary: 400000 }, r);
  assert.equal(hi.noEvidence, 23); assert.equal(hi.allowed, 66, '85% of $400,000 is 65.38, so 66 units');
  assert.equal(C.ipCover({ salary: 600000 }, r).allowed, 69, 'never more than 69 units');
  assert.equal(C.ipCover({ salary: 120000, units: 30 }, r).overAllowed, true, '30 units is over 85% of $120,000');
  assert.equal(C.ipCover({ salary: 200000, units: 30 }, r).needsEvidence, true, 'over 23 units needs health evidence');
  const ip = C.ipCover({ salary: 120000, age: 35, wait: '90', period: '2y', sex: 'm' }, r);
  assert.equal(ip.units, 20); assert.equal(ip.weekly, 2000);
  assert.equal(ip.rate, 3.21); assert.equal(ip.premium, 64.2);
  assert.equal(Math.round(ip.benefit), 8500, 'the lesser of the units ($8,667 a month) and 85% of income ($8,500)');
  assert.equal(ip.cash, 7300, '73% of $10,000 a month'); assert.equal(Math.round(ip.toSuper), 1200, 'up to 12% into super');
  assert.equal(C.ipCover({ salary: 120000, age: 50, wait: '30', period: '65', sex: 'f', units: 10 }, r).premium, 5404.9, 'to-65, 30-day, female, age 50: $540.49 a unit');
  const late = C.ipCover({ salary: 120000, age: 64, wait: '90', period: '65', sex: 'm', units: 10 }, r);
  assert.equal(late.converted, true); assert.equal(late.rate, 27.56, 'to-65 becomes two-year rates from 63');
  assert.equal(C.ipCover({ age: 66, units: 1 }, r).curve.length, 53);
});

test('calculators: carry-forward year by year, oldest first', () => {
  const r = data.rates;
  // Nothing entered: every past cap is unused ($27,500 x 3 + $30,000 x 2), on top of this year's $32,500.
  const none = C.carryForward({ tsb: 400000, past: [], now: 50000 }, r);
  assert.equal(none.carry, 142500); assert.equal(none.available, 175000);
  assert.deepEqual(JSON.parse(JSON.stringify(none.used)), [{ fy: '2021-22', amount: 17500 }], 'the oldest year is used first');
  assert.deepEqual({ ...none.expiring }, { fy: '2021-22', amount: 10000 }, 'what is left of 2021-22 expires this year (How super works p12)');
  assert.equal(none.nextYear, 115000);
  // A past year over its cap used the unused amounts before it, oldest first (the ATO's Sam example, from 2021-22).
  const sam = C.carryForward({ tsb: 300000, past: [13000, 14000, 15000, 97500, 20000], now: 32500 }, r);
  assert.deepEqual(sam.years.map((y) => y.usedLater), [14500, 13500, 12500, 0, 0]);
  assert.equal(sam.years[3].excess, 27000, 'amounts from before 2021-22 are not counted');
  assert.equal(sam.available, 42500);
  const rich = C.carryForward({ tsb: 600000, past: [0, 0, 0, 0, 0], now: 40000 }, r);
  assert.equal(rich.allowed, false); assert.equal(rich.available, 32500); assert.equal(rich.over, 7500, 'no carry-forward from $500,000');
});

test('calculators: bring-forward counts a period started in the last two years', () => {
  const r = data.rates;
  const mid = C.bringForward({ tsb: 900000, age: 50, prev: [0, 200000], now: 0 }, r);
  assert.equal(mid.running.cap, 360000, 'three times the 2025-26 cap, not indexed'); assert.equal(mid.available, 160000);
  assert.equal(mid.running.ends, '2027-28'); assert.ok(mid.assumed.includes('bring-forward-earlier'), 'a three-year period is assumed without the earlier balance');
  const last = C.bringForward({ tsb: 900000, age: 50, prev: [300000, 0], now: 0 }, r);
  assert.equal(last.available, 60000); assert.equal(last.running.ends, '2026-27');
  // $1.7 million before 2024-25: a two-year period ($240,000), so it ended in 2025-26 and this year starts fresh.
  const two = C.bringForward({ tsb: 900000, age: 50, prev: [300000, 0], tsbBefore: 1700000, now: 0 }, r);
  assert.equal(two.running, undefined); assert.equal(two.ended.years, 2); assert.equal(two.available, 390000);
  assert.equal(C.bringForward({ tsb: 2200000, age: 50, prev: [0, 200000], now: 0 }, r).available, 0, 'nil once the balance reaches the transfer balance cap');
  const fresh = C.bringForward({ tsb: 900000, age: 50, prev: [0, 0], now: 200000 }, r);
  assert.equal(fresh.triggers, true); assert.equal(fresh.leftAfter, 190000); assert.deepEqual([...fresh.laterYears], ['2027-28', '2028-29']);
  assert.equal(C.bringForward({ tsb: 1900000, age: 50, prev: [0, 0] }, r).available, 260000);
  assert.equal(C.bringForward({ tsb: 900000, age: 76, prev: [0, 0] }, r).available, 130000, 'no bring-forward at 75+');
});

test('calculators: death benefit tax by beneficiary', () => {
  const r = data.rates;
  // Non-dependant lump sum: 17% (with Medicare) of the taxed element (Flexi Pension PDS p30), tax-free component untaxed.
  const d = C.deathTax({ balance: 400000, taxFree: 60000, age: 55, benage: 30 }, r);
  assert.equal(d.taxable, 340000); assert.equal(d.nonDep.tax, 57800); assert.equal(d.nonDep.net, 342200);
  assert.equal(d.pensionFree, false, 'both under 60: marginal rates less 15%');
  // 32% on an untaxed element (How super works p18).
  const u = C.deathTax({ balance: 400000, taxFree: 60000, untaxed: 100000, age: 62 }, r);
  assert.equal(u.nonDep.tax, 72800); assert.equal(u.pensionFree, true, 'deceased 60 or over'); assert.ok(u.assumed.includes('death-untaxed'));
  assert.equal(C.deathTax({ balance: 400000, taxFree: 60000, benage: 61 }, r).pensionFree, true, 'beneficiary 60 or over');
  assert.equal(C.deathTax({ balance: 400000, taxFree: 60000, age: 50 }, r).pensionFree, null, 'depends on the beneficiary');
  assert.equal(C.deathTax({ balance: 100000, taxFree: 150000 }, r).taxFree, 100000, 'tax-free component never more than the benefit');
});

test('calculators: DBD defined benefit, inbuilt benefits, NTCs and a lifetime pension (PDS and ATO examples)', () => {
  const r = data.rates;
  // DBD and Accumulation 2 PDS: Leo, Alison, Carl and Anne.
  assert.equal(C.dbd({ salary: 80000, service: 11, age: 40 }, r).db, 158400, 'Leo: $80,000 × 11 × 18%');
  assert.equal(C.dbd({ salary: 80000, service: 11, age: 40, asf: 0.75 }, r).db, 118800, 'Leo part time: ASF 75%');
  const leo = C.dbd({ salary: 80000, service: 11, age: 40, employer: '17', level: 0.03, reducedYears: 3 }, r);
  assert.equal(leo.acf, 0.9774, 'ACF (8 × 100% + 3 × 91.7%) ÷ 11'); assert.equal(leo.db, 154820);
  assert.equal(leo.death.a, null, '3% is under the 4.45% that formula (a) needs');
  assert.equal(C.dbd({ salary: 75000, service: 5, age: 40 }, r).monthly, 3750, 'Alison: temporary incapacity');
  assert.equal(C.dbd({ salary: 150000, service: 5, age: 40, asf: 0.8 }, r).monthly, 6000, 'Carl: ASF 80%');
  const anne = C.dbd({ salary: 77500, service: 8, age: 48 }, r).death;
  assert.equal(anne.a, 325500); assert.equal(anne.db, 121520); assert.equal(anne.b, 316820); assert.equal(anne.paid, 325500, 'Anne: the greater of (a) and (b)');
  assert.equal(C.dbd({ salary: 77500, service: 8, age: 61 }, r).death.paid, C.dbd({ salary: 77500, service: 8, age: 61 }, r).db, 'from 60, the defined benefit');
  assert.equal(C.dbdLsf(40, r), 0.18); assert.equal(C.dbdLsf(65, r), 0.23); assert.equal(C.dbdLsf(30, r), 0.18); assert.ok(Math.abs(C.dbdLsf(52.5, r) - 0.205) < 1e-9, 'part years in between');
  assert.equal(C.dbdCf(0.0445, '17', r), 1); assert.equal(C.dbdCf(0.035, '17', r), 0.917, 'between rows: the lower factor'); assert.equal(C.dbdCf(0.0255, '14', r), 0.745);
  const by = C.dbd({ salary: 80000, service: 11, age: 40 }, r).byAge;
  assert.equal(by[0].age, 40); assert.equal(by[by.length - 1].age, 65); assert.ok(by.every((p, i) => !i || p.db >= by[i - 1].db), 'leaving benefit rises with age');
  // ATO: Peter's grandfathered NTCs ($27,000 capped at $25,000) plus $15,000 count as $40,000.
  const peter = C.ntc({ ntc: 27000, grandfathered: 'yes', cap: 25000, personal: 15000 }, r);
  assert.equal(peter.total, 40000); assert.equal(peter.capped, 2000); assert.equal(peter.over, 15000);
  assert.equal(C.ntc({ ntc: 27000, grandfathered: 'no', cap: 25000 }, r).total, 27000, 'not grandfathered: not capped');
  // ATO: Jane's lifetime pension, $5,753.42 for 14 days.
  const jane = C.dbPension({ payment: 5753.42, days: 14 }, r);
  assert.equal(jane.annual, 150000); assert.equal(jane.special, 2400000); assert.equal(jane.excess, 0, 'capped DB credits alone never make an excess');
  assert.equal(jane.overIncomeCap, 150000 - r.rates.find((x) => x.id === 'db_income_cap').value);
  const both = C.dbPension({ payment: 5753.42, days: 14, abp: 300000 }, r);
  assert.equal(both.excess, 600000); assert.equal(both.commute, 300000, 'only the account-based pension can be commuted');
  assert.equal(jane.assessable, 9375, 'from 60, half of the $18,750 over the income cap');
  // Joined before 2015 (leaving service and inbuilt benefits fact sheets).
  const dave = { salary: 95000, salary3: 100000, service: 11, preYears: 7, age: 50 };
  assert.equal(C.dbd(dave, r).db, 216000, 'Dave: two parts');
  assert.equal(C.dbd({ ...dave, asf: 0.8182 }, r).db, 176731, 'Dave: unpaid leave');
  assert.equal(C.dbd({ ...dave, employer: '17', level: 0.03, reducedYears: 3 }, r).db, 211118, 'Dave: reduced contributions');
  assert.equal(C.dbd({ ...dave, salary: 120000 }, r).db, 220000, 'the five-year salary is capped at the three-year one');
  const alison15 = C.dbd({ salary: 67500, salary3: 70000, service: 18, preYears: 10, age: 45 }, r);
  assert.equal(Math.round(alison15.salary), 68889); assert.equal(alison15.monthly, 3444);
  const andrea = C.dbd({ salary: 72000, salary3: 75000, service: 10, preYears: 5, age: 50 }, r);
  assert.deepEqual([andrea.salary, andrea.death.a, andrea.death.b], [73500, 308700, 301350]);
  assert.equal(andrea.continued, 308700 - 147000, 'within 90 days of leaving: death benefit less the leaving benefit');
  assert.equal(C.dbd({ salary: 80000, salary3: 90000, service: 11, age: 40 }, r).db, 158400, 'no years before 2015: the three-year salary does nothing');
  // Reduction factors (partial withdrawals fact sheet): Betty, both ways.
  const betty = { salary: 100000, service: 10, age: 50, laterAge: 60 };
  const dl = C.dbdReduce({ ...betty, kind: 'disable', laterSalary: 128000 }, r);
  assert.deepEqual([dl.before, dl.paid, dl.factor, dl.after, dl.laterWith], [200000, 100000, 5, 100000, 422400]);
  assert.deepEqual([dl.monthlyFull, dl.monthly], [5000, 4583], '60% down to 55%');
  const sp = C.dbdReduce({ ...betty, kind: 'split', amount: 75000, laterSalary: 135000 }, r);
  assert.deepEqual([sp.factor, sp.after, sp.laterWith], [3.75, 125000, 482625]);
  const second = C.dbdReduce({ ...betty, kind: 'split', amount: 25000, already: 3.75 }, r);
  assert.deepEqual([second.before, second.after, second.total], [125000, 100000, 5], 'a second payment adds to the factor');
  assert.equal(C.dbdReduce({ ...betty, kind: 'disable', service: 4.9 }, r).why, 'service');
  assert.equal(C.dbdReduce({ ...betty, kind: 'disable', age: 65 }, r).why, 'age');
  assert.equal(C.dbdReduce({ ...betty, kind: 'split', amount: 900000 }, r).paid, 200000, 'no more than the defined benefit');
  // NTC estimate (NTC fact sheets).
  const est = C.ntc({ salary: 100000, employer: '17', joined: 'c', paid: 'before' }, r);
  assert.deepEqual([est.reported, est.acc, est.total], [16800, 3000, 19800]);
  assert.equal(C.ntc({ salary: 100000, employer: '17', joined: 'c', paid: 'after' }, r).reported, 8400, '7% after tax comes off before the × 1.2');
  assert.equal(C.ntc({ salary: 100000, employer: '17', joined: 'b', paid: 'before', level: 0.047 }, r).reported, 18000);
  assert.equal(C.ntc({ salary: 100000, employer: '17', joined: 'c', paid: 'before', level: 0.0525 }, r).acc, 0, 'under 7%, all 17% goes to the defined benefit');
  assert.equal(C.ntc({ ntc: 20000, salary: 100000, employer: '17', joined: 'd' }, r).reported, 20000, 'a typed NTC wins');
  assert.equal(C.ntc({ ntc: 40000, joined: 'd' }, r).grandfathered, false); assert.equal(C.ntc({ ntc: 40000, joined: 'c' }, r).ntc, 32500);
  // Defined Benefit Indexed Pension at 65: Claire.
  const claire = C.dbIndexed({ joined: 'a', salary3: 75000, salary5: 72000, pre: 30, post: 5, pre2000: 15.92 }, r);
  assert.deepEqual([claire.a.pre, claire.a.post, claire.supp, claire.a.total], [39750, 3960, 3530, 47240]);
  assert.deepEqual([claire.b.pre, claire.b.post, claire.b.total], [38250, 6120, 47900]);
  assert.equal(C.dbIndexed({ joined: 'b', salary3: 75000, pre: 10, post: 5 }, r).a, null);
});

test('calculators: transitioned cover, deferral, salary cuts, indexed pension and cap options (UniSuper examples)', () => {
  const r = data.rates;
  // Insurance in your super: Kent.
  const kent = C.transitioned({ to: '1', salary: 90000, age: 50, sex: 'm' }, r);
  assert.deepEqual([kent.inbuilt, kent.unitValue, kent.units, kent.death, kent.tpd, kent.ipUnits], [189000, 13400, 15, 201000, 201000, 15]);
  assert.deepEqual([kent.deathCost, kent.tpdCost, kent.ipCost, kent.cost], [20.44, 26.13, 14.28, 60.85]);
  assert.equal(C.transitioned({ salary: 90000, age: 50, style: 'fixed', sex: 'm' }, r).death, 189000);
  const over60 = C.transitioned({ salary: 90000, age: 61, sex: 'f' }, r);
  assert.deepEqual([over60.death, over60.tpd, over60.ipUnits], [0, 0, 15], 'from 60: Income Protection only');
  const big = C.transitioned({ salary: 300000, age: 35, sex: 'f', tpd: 2500000 }, r);
  assert.ok(big.death <= 1200000 && big.capped); assert.equal(big.tpd, 500000, 'total TPD no more than $3 million'); assert.equal(big.ipUnits, 34);
  assert.equal(C.transitioned({ salary: 90000, age: 67 }, r).ipUnits, 0);
  // Deferral: UniSuper's Bob (Your super when you leave your job, pp. 14-15): 61, 15 years, leaving now and deferred a year at 2% CPI.
  const bob = C.dbdFuture({ salary: 95000, salary3: 98000, service: 15, preYears: 6.5, age: 61, scenario: 'defer', deferYears: 1, cpi: 0.02 }, r);
  assert.deepEqual([bob.now, bob.db, bob.x.asf, bob.deferred, bob.takeAge], [320679, 329761, 0.9375, 1, 62]);
  // Keep working: $100,000 now, 10 years at 50, taken at 55 with 3% salary growth: $100,000 × 1.03^5 × 15 × 21%.
  const grow = C.dbdFuture({ salary: 100000, service: 10, age: 50, takeAge: 55, growth: 0.03, cpi: 0.025 }, r);
  assert.equal(grow.db, Math.round(100000 * 1.03 ** 5 * 15 * 0.21)); assert.equal(grow.real, Math.round(grow.db / 1.025 ** 5));
  assert.deepEqual([grow.byAge[0].db, grow.byAge.length], [grow.now, 6], 'the chart starts at leaving now');
  assert.equal(C.dbdFuture({ salary: 100000, service: 10, age: 50 }, r).takeAge, 65, 'blank: taken at 65, where the Lump Sum Factor stops rising');
  // Every path is worked out to the same age: leave at 55 and defer to 60 against working on to 60.
  const later = C.dbdFuture({ salary: 100000, service: 10, age: 50, takeAge: 60, leaveAge: 55, cpi: 0.025 }, r);
  assert.equal(later.paths.continue.db, 100000 * 20 * 0.22);
  assert.ok(later.paths.defer.db < later.paths.continue.db && later.paths.defer.byAge.length === 11);
  assert.equal(later.paths.defer.byAge[5].db, 100000 * 15 * 0.21, 'the defer path at 55 is leaving then');
  // Work differently: half time from now. Benefit Service counts years, the Average Service Fraction falls.
  const halfTime = C.dbdFuture({ salary: 100000, service: 10, age: 50, takeAge: 55, scenario: 'change', sf: 0.5 }, r);
  assert.deepEqual([halfTime.x.service, halfTime.x.asf, halfTime.changed], [15, 0.8333, true]);
  assert.ok(halfTime.db < halfTime.paths.continue.db);
  // Reduced member contributions from 60: five years at 3% (contribution factor 80.2% at 17%) of 30.
  const lowCf = C.dbdFuture({ salary: 100000, service: 25, age: 60, takeAge: 65, scenario: 'change', newLevel: 0.03 }, r);
  assert.equal(lowCf.x.acf, Math.round((25 + 5 * C.dbdCf(0.03, '17', r)) / 30 * 10000) / 10000);
  // Salary cut from 57 to $70,000 (of $120,000), taken at 60: three of the five years in the average, three ways.
  const cut = C.dbdFuture({ salary: 120000, service: 20, age: 55, takeAge: 60, scenario: 'change', fromAge: 57, newSalary: 70000 }, r);
  assert.deepEqual([cut.options.nothing.take, cut.options.keep.take, cut.options.fraction.take, cut.options.fraction.asf], [90000 * 25 * 0.22, 120000 * 25 * 0.22, 627000, 0.95]);
  assert.equal(cut.db, cut.options.nothing.take, 'the lower salary unless another way is picked');
  assert.equal(C.dbdFuture({ salary: 120000, service: 20, age: 55, takeAge: 60, scenario: 'change', fromAge: 57, newSalary: 70000, cutWay: 'keep' }, r).db, cut.options.keep.take);
  assert.ok(!C.dbdFuture({ salary: 120000, service: 20, age: 55, takeAge: 60 }, r).changed, 'nothing set: no Work differently row');
  // Trust Deed B.7 and B.14: 15% on service before 2002 and 4% a year before December 2000.
  const old = { salary: 100000, salary3: 100000, service: 25, preYears: 15, pre2002: 4, age: 60 }, o = C.dbd(old, r);
  assert.deepEqual([o.improve, o.supp, o.db], [13200, 11660, 550000 + 13200 + 11660]); assert.equal(C.dbd({ ...old, pre2002: '' }, r).db, 550000);
  // Indexed pension at other ages (Trust Deed A.4, B.4, Schedules 1 and 2).
  const c = { joined: 'a', salary3: 100000, pre: 30, post: 5 };
  assert.equal(C.dbIndexed({ ...c, start: 70 }, r).b.total, Math.round(100000 * 30 * 0.019) + Math.round(100000 * 10 * 0.019));
  assert.equal(C.dbIndexed({ ...c, start: 70 }, r).a.total, Math.round(53000 * 1.9 / 1.7) + Math.round(11000 * 1.9 / 1.7));
  const at60 = C.dbIndexed({ ...c, start: 60 }, r);
  assert.deepEqual([at60.post, at60.a.method, at60.a.total, at60.b.total], [0, 'months', 45050, 45000], '60 months early: 60 × 72 ÷ 288 = 15% off');
  const half = C.dbIndexed({ ...c, take: 0.5 }, r);
  assert.equal(half.b.lump, Math.round(35 * 100000 * 0.23 / 2)); assert.equal(half.a.lump, Math.round(58500 * 9.5 / 2)); assert.equal(half.b.taken, 29750);
  assert.equal(C.dbIndexed({ ...c, start: 76 }, r).ok, false); assert.equal(C.dbIndexed({ ...c, start: 54 }, r).ok, false);
  // DBIP PDS: Josh, entitled to $25,000, takes $5,000.
  assert.equal(C.dbSurvivor({ division: 'a', full: 25000, paid: 5000 }, r).spouse, 15625); assert.equal(C.dbSurvivor({ division: 'b', full: 25000, paid: 5000 }, r).spouse, 3125);
  assert.equal(C.dbSurvivor({ division: 'b', full: 20000, spouse: 'no', kids: 2 }, r).total, 16000); assert.equal(C.dbSurvivor({ division: 'b', full: 20000, kids: 5, disabled: 1 }, r).total, 12500 + 7500 + 4000);
  // Additional service: the greater of the two.
  assert.deepEqual([C.dbdAdded({ account: 60000, years: 2, salary: 100000, age: 60 }, r).value, C.dbdAdded({ account: 30000, years: 2, salary: 100000, age: 60 }, r).value], [60000, 44000]);
  // Cap options fact sheets, $220,000: Jill (grandfathered) and Bob (not).
  const jill = C.ntc({ salary: 220000, joined: 'c', employer: '17', paid: 'before' }, r), bobN = C.ntc({ salary: 220000, joined: 'd', employer: '17', paid: 'before' }, r);
  assert.deepEqual([jill.total, jill.over, ...jill.options.map((x) => x.total)], [39100, 6600, 32500, 25080]);
  assert.deepEqual([bobN.total, bobN.over, ...bobN.options.map((x) => x.total)], [43560, 11060, 36960, 25080]);
  const wehi = C.ntc({ salary: 100000, joined: 'w', employer: '17', paid: 'before' }, r);
  assert.deepEqual([wehi.ntc, wehi.total], [20400, 23400], 'former WEHI member');
  // Break-even: the accumulation balance at that return equals the defined benefit.
  const vs = C.dbdVs({ salary: 100000, age: 35, years: 20, growth: 0.035 }, r);
  assert.ok(Math.abs(C.dbdVs({ salary: 100000, age: 35, years: 20, growth: 0.035, ret: vs.breakEven }, r).acc - vs.db) <= 1); assert.ok(vs.breakEven > 0 && vs.breakEven < 0.1);
});

test('calculators: every calculator renders its result with sample values', () => {
  const app = loadApp();
  const samples = {
    caps: { salary: '95000', employerRate: '0.17', salarySacrifice: '8000', personal: '', tsb: '450000', carryForward: '12000', age: '52', ncc: '20000' },
    topups: { income: '52000', ncc: '1000', cc: '4500' }, spouse: { spouseIncome: '38500', contribution: '3000' },
    div293: { income: '240000', cc: '30000' }, cover: { age: '35', units: '10' }, ip: { salary: '120000', age: '35', units: '', wait: '90', period: '2y', sex: 'm' },
    carry: { tsb: '350000', cy0: '12000', cy1: '', cy2: '20000', cy3: '45000', cy4: '18000', now: '60000' },
    bringfwd: { tsb: '900000', age: '58', n0: '', n1: '200000', tsbBefore: '', now: '100000' },
    deathtax: { balance: '400000', taxFree: '60000', untaxed: '20000', age: '55', benage: '' },
    dbd: { salary: '95000', salary3: '100000', preYears: '7', service: '11', age: '50', asf: '100', employer: '17', level: '3', reducedYears: '3', acf: '', pre2002: '2', asf03: '' },
    dbdreduce: { kind: 'disable', amount: '', salary: '100000', service: '10', age: '50', asf: '100', acf: '100', already: '', laterAge: '60', laterSalary: '128000' },
    ntc: { ntc: '', salary: '100000', share: '100', joined: 'c', employer: '17', paid: 'before', level: '', accEmployer: '', sacrifice: '5000', personal: '' },
    dbip: { joined: 'a', salary3: '75000', salary5: '72000', pre: '30', post: '5', pre2000: '15.92', asf: '100', asf03: '', acf: '100', start: '60', take: '50' },
    dbpension: { payment: '5753.42', days: '14', abp: '300000' },
    tcover: { to: '1', salary: '90000', pay: '', age: '50', asf: '100', sex: 'm', occ: 'pro', style: 'unit', tpd: '' },
    dbdfuture: { salary: '95000', salary3: '98000', service: '15', preYears: '6.5', pre2002: '2', age: '55', asf: '100', acf: '100', sfNow: '100', employer: '17', level: '', scenario: 'change', takeAge: '63', leaveAge: '58', deferYears: '5', fromAge: '60', sf: '80', newSalary: '70000', newLevel: '3', cutWay: 'fraction', growth: '3.5', cpi: '2.5' },
    dbdvs: { salary: '100000', joinAge: '35', years: '20', growth: '3.5', ret: '6', asf: '100' },
    dbdadded: { account: '60000', years: '2', salary: '100000', age: '60', asf: '100' },
    dbsurvive: { division: 'a', full: '25000', paid: '5000', spouse: 'yes', kids: '2', disabled: '1' },
  };
  for (const [id, raw] of Object.entries(samples)) {
    app.raw = raw; app.id = id;
    const html = vm.runInContext(`(() => { const d = api.SIMPLE[id], v = {};
      d.fields.forEach((f) => { if (f.kind === 'head') return; const x = raw[f.k]; v[f.k] = f.kind === 'choice' ? x : f.kind === 'rate' ? +x : (f.kind === 'age' || f.kind === 'number') ? (x === '' ? '' : parseInt(x, 10)) : f.kind === 'dec' ? (x === '' ? '' : parseFloat(x)) : (x === '' ? null : +x); });
      const r = d.compute(v); return (d.top ? api.marks(d.top(raw, r)) : '') + api.marks(d.out(raw, r)) + d.summary(raw, r); })()`, app, { timeout: 2000 });
    if (id === 'dbd' || id === 'dbdfuture') assert.match(html, /class="fx"[\s\S]*fx-total/, `${id}: the formula written across`);
    // A member before 2015: two rows (five factors each) and the two before-2002 amounts, as in the adviser fact sheet.
    if (id === 'dbd') {
      assert.match(html, /fx-stack/);
      assert.equal((html.match(/data-focus="cf-/g) || []).length, 12, 'dbd: each term goes to its box');
      for (const k of ['salary', 'salary3', 'service', 'preYears', 'age', 'asf', 'level', 'pre2002']) assert.match(html, new RegExp(`data-focus="cf-${k}"`), k);
    }
    assert.ok(html.length > 100, `${id} rendered nothing`);
    assert.doesNotMatch(html, /\{\{[a-z0-9-]+:|NaN|undefined/, `${id} shows a raw marker, NaN or undefined`);
  }
});

test('DBD join date: fills the DBD calculators, and a new date refills', () => {
  const app = loadApp();
  const run = (js) => vm.runInContext(js, app, { timeout: 2000 });
  run("api.setMember('55', 'member'); api.setJoined('9/2/1998', 'joined')");
  assert.equal(run('api.state.joined'), '1998-02-09');
  assert.equal(run("api.simpleValues('ntc').joined"), 'b');
  assert.equal(run("api.simpleValues('dbd').age"), '55', 'the age box fills the age');
  run("api.setJoined('1/7/2010', 'joined')");
  const dbd = run("api.simpleValues('dbd')");
  assert.ok(+dbd.preYears > 4 && +dbd.preYears < 5 && !dbd.pre2002, 'service before 2015 and 2002 from the typed date');
  assert.equal(run("api.simpleValues('ntc').joined"), 'd', 'joined from 12 May 2009');
  assert.ok(!run("api.simpleValues('dbip').pre"), 'no indexed pension years after June 1998');
  run("api.setJoined('15/3/1988', 'joined')");
  assert.equal(run("api.simpleValues('dbip').joined"), 'a', 'before 1990: Division A or B');
  assert.equal(run("api.simpleValues('ntc').joined"), 'a');
  run("api.state.cf.dbd.service = '20'; api.setJoined('1/1/2000', 'joined')");
  assert.equal(run("api.simpleValues('dbd').service"), '20', 'a typed value stays');
  // Timeline: 1 January 2000 is after the indexed pension dates and before the rest.
  const slot = run("api.timelineSlot('dbd-pre-2015')");
  assert.equal((slot.match(/jt-yes/g) || []).length, 3, 'three dated rules apply (2002, 2009, 2015)');
  assert.equal((slot.match(/class="jt-mark jt-on"/g) || []).length, 3);
  assert.match(slot, /Joined 1 Jan 2000/);
  assert.match(run("api.joinTimelineSvg('2025-03-01', true)"), /jt-band/, 'the Accumulation 2 window shows while it is open');
  run("api.setJoined('', 'clear')");
  assert.match(run("api.timelineSlot('dbd-ntc')"), /Enter the date they joined/);
  assert.equal(run("api.timelineSlot('dbd-death')"), '', 'only on the cards that turn on the date');
});

test('sliders: round steps, and latching onto caps and thresholds', () => {
  const app = loadApp();
  const latch = (key, v) => vm.runInContext(`api.latch(api.SLIDE[${JSON.stringify(key)}](), ${v})`, app);
  assert.equal(latch('caps.salary', 95400), 95000, 'salary in $1,000 steps');
  assert.equal(latch('caps.tsb', 1851000), 1840000, 'latches onto the $1.84m bring-forward threshold');
  assert.equal(latch('caps.tsb', 1500000), 1500000);
  assert.equal(latch('caps.salarySacrifice', 32100), 32500, 'latches onto the concessional cap');
  assert.equal(latch('topups.income', 49100), 49293, 'latches onto the co-contribution lower threshold');
  assert.equal(latch('topups.income', 45200), 45000);
  assert.equal(latch('div293.income', 247000), 250000);
  assert.equal(latch('cover.age', 37), 37, 'whole years stay exact (38 is a tick mark)');
  assert.equal(latch('cover.units', 10), 10);
  assert.equal(latch('caps.salary', -500), 0, 'stays in range');
  assert.equal(latch('caps.salary', 641200), 640000, '$5,000 steps between $300,000 and $1 million');
  assert.equal(latch('caps.salary', 1234000), 1230000, '$10,000 steps above $1 million');
  assert.equal(latch('caps.salary', 3000000), 3000000, 'reaches $3 million');
  const pos = (key, v) => vm.runInContext(`api.toPos(api.SLIDE[${JSON.stringify(key)}](), ${v})`, app);
  assert.equal(pos('caps.salary', 300000), 0.6, '$300,000 sits 60% along the stretched salary slider');
  assert.equal(vm.runInContext(`api.toValue(api.SLIDE['caps.salary'](), 0.85)`, app), 1000000);
  // No two latch points closer than the latch distance, so every one can be reached.
  for (const key of vm.runInContext('Object.keys(api.SLIDE)', app)) {
    const cfg = vm.runInContext(`api.SLIDE[${JSON.stringify(key)}]()`, app);
    if (cfg.ticksOnly) continue;
    const snaps = (cfg.snaps || []).filter((x) => x != null).sort((a, b) => a - b);
    for (let i = 1; i < snaps.length; i++) assert.ok(pos(key, snaps[i]) - pos(key, snaps[i - 1]) > 0.03 || key === 'dd.chosen', `${key}: ${snaps[i - 1]} and ${snaps[i]} too close`);
  }
});

test('sliders: every slider draws, with its tick marks', () => {
  const app = loadApp();
  for (const key of vm.runInContext('Object.keys(api.SLIDE)', app)) {
    const html = vm.runInContext(`api.sliderHtml(${JSON.stringify(key)}, 'x-' + ${JSON.stringify(key.replace('.', '-'))}, '12345', ${!/age|units/.test(key)})`, app, { timeout: 2000 });
    assert.match(html, /type="range"/, `${key} drew no slider`);
    assert.doesNotMatch(html, /NaN|undefined/, `${key}: ${html.slice(0, 120)}`);
  }
});

test('search: the member\'s product and age move their cards up', () => {
  const first = (q, o) => engine.search(q, o).results[0].id;
  const top3 = (q, o) => engine.search(q, o).results.slice(0, 3).map((r) => r.id);
  assert.equal(first('withdrawal', { product: 'ttr', products: ['ttr'] }), 'ttr-lump-sum', 'a TTR member asking about a withdrawal');
  assert.equal(first('withdrawal', { product: 'rp', products: ['rp'] }), 'pension-lump-sum');
  // A DBD member asking about insurance: the DBD insurance card first (inbuilt benefits, no Income Protection), then the IP card.
  assert.equal(first('insurance', { product: 'dbd', products: ['dbd'] }), 'dbd-insurance');
  assert.ok(top3('insurance', { product: 'dbd', products: ['dbd'] }).includes('ip-dbd'));
  assert.ok(engine.search('contributions', { age: 70 }).results.slice(0, 4).some((r) => r.id === 'contrib-age'), 'age 70: which contributions are accepted');
  assert.ok(!top3('contributions', { age: 30 }).includes('contrib-age'));
  assert.ok(top3('can i get my super', { age: 55 }).includes('preservation-age'));
  // Ranking changes the order, never what's found.
  const plain = engine.search('withdrawal').results.map((r) => r.id).sort();
  const ranked = engine.search('withdrawal', { products: ['ttr'], age: 62 }).results.map((r) => r.id).sort();
  assert.deepEqual(ranked, plain);
});

test('search: withdrawals lead with the right account type', () => {
  const top = (q, o = {}) => Array.from(engine.search(q, o).results.slice(0, 2), (r) => r.id);
  for (const q of ['withdrawal', 'withdraw', 'withdrawals']) {
    // Nothing chosen: the super (accumulation) withdrawal form and checklist lead.
    assert.deepEqual(top(q), ['super-withdraw-your-super', 'super-withdrawal'], `"${q}" with nothing chosen`);
    assert.equal(top(q, { product: 'ttr', products: ['ttr'], age: 62 })[0], 'ttr-lump-sum', `"${q}" for a TTR member`);
    assert.equal(top(q, { product: 'rp', products: ['rp'] })[0], 'pension-lump-sum', `"${q}" for a Retirement Phase member`);
  }
  // A question that names a product isn't nudged towards super.
  assert.equal(top('ttr turning 65')[0], 'ttr-convert');
  assert.equal(top('can i add money to my pension')[0], 'pension-no-additions');
  assert.equal(engine.tokens('withdrawal').join(), engine.tokens('withdraw').join(), 'withdraw and withdrawal are the same word');
});

test('date calculator: the situation search finds timeframes it can count', () => {
  const app = loadApp();
  const first = (q) => (vm.runInContext(`api.dtMatchesHtml(${JSON.stringify(q)})`, app).match(/data-dt-pick="([^"]+)"/) || [])[1];
  assert.equal(first('hardship'), 'hardship-processing');
  assert.equal(first('roll in'), 'rollover-in');
  const cooling = [...vm.runInContext(`api.dtMatchesHtml('cooling off')`, app).matchAll(/data-dt-pick="([^"]+)"/g)].map((m) => m[1]).slice(0, 2);
  assert.ok(cooling.includes('pension-cooling-off') && cooling.includes('acc-cooling-off'), 'both cooling-off periods');
  assert.equal(first('how long for a lump sum'), 'pension-lump-sum');
  const everything = vm.runInContext(`api.dtMatchesHtml('')`, app);
  assert.equal((everything.match(/data-dt-pick=/g) || []).length, data.timeframes.filter((t) => t.calc).length, 'nothing typed: every countable timeframe, to scroll through');
  const part = vm.runInContext(`api.dtMatchesHtml('withdr')`, app);
  assert.match(part, /data-dt-pick="pension-lump-sum"/, 'a part-word still matches');
  assert.ok((part.match(/data-dt-pick=/g) || []).length > 1, 'a part-word finds more than one');
});

// ----- guided answers -----
const G = CompanionGuides.create(data.rates, C);
const GTODAY = new Date(2026, 11, 10);
const ruleIds = new Set(data.rules.map((r) => r.id));

test('guides: questions with a figure for an answer get the right guide, and others get none', () => {
  const want = {
    'what is their minimum annual payment': 'g-pension-min', 'minimum pension payment': 'g-pension-min', 'how much do they have to take from their pension': 'g-pension-min',
    'ttr max': 'g-pension-max', 'maximum ttr payment': 'g-pension-max', 'when can i access my super': 'g-access', 'can I withdraw my super': 'g-access',
    'perservation age': 'g-preservation', 'is tax taken from my lump sum': 'g-withdrawal-tax', 'tax on death benefit to adult child': 'g-death-tax',
    'concessional cap': 'g-cc-cap', 'salary sacrifice limit': 'g-cc-cap', 'non concessional cap': 'g-ncc-cap', 'bring forward': 'g-ncc-cap',
    'co-contribution': 'g-cocontrib', 'listo': 'g-listo', 'spouse contribution': 'g-spouse', 'div 293': 'g-div293', 'why dont i have insurance': 'g-default-cover',
    'when does my tpd stop': 'g-cover-ends', 'transfer balance cap': 'g-tbc', 'downsizer': 'g-downsizer', 'work test': 'g-contrib-age', 'can i contribute at 76': 'g-contrib-age',
    'inactive account sent to ato': 'g-inactive', 'switch from dbd to accumulation 2': 'g-dbd-switch', 'indexed pension': 'g-dbip', 'grandfathered ntc': 'g-ntc-grandfather',
    'minimum to start a pension': 'g-start-pension', 'start a pension': 'g-start-pension'
  };
  for (const [q, id] of Object.entries(want)) assert.equal(G.match(engine.correctQuery(q).text)?.id, id, q);
  for (const q of ['change my bank', 'how long withdrawal', 'noi deadline', 'split with my wife', 'death benefit nomination', 'claim a deduction', 'tpd claim form', 'cooling off'])
    assert.equal(G.match(engine.correctQuery(q).text), null, q);
});

test('guides: every path through every guide answers cleanly and names real rule cards', () => {
  const tries = { age: ['20', '55', '58', '62', '66', '70', '76', '80'], money: ['20000', '45000', '60000', '300000', '1900000', '2200000'], number: ['30', '65'],
    date: ['1988-03-15', '1996-03-03', '2005-06-01', '2025-06-01'], dob: ['1959-05-14', '1964-08-01'] };
  let answers = 0;
  for (const g of G.list) {
    const walk = (ans, depth) => {
      const r = G.run(g, ans, { age: null, product: '', today: GTODAY });
      if (r.pending) {
        assert.ok(depth < 6, `${g.id}: too many questions`);
        const s = r.pending.step, vals = s.kind === 'choice' ? s.options.map((o) => o.v) : tries[s.kind];
        for (const v of vals) walk({ ...ans, [s.key]: v }, depth + 1);
        return;
      }
      for (const extra of [{}, Object.fromEntries(r.later.map((row) => [row.step.key, tries[row.step.kind][3] ?? tries[row.step.kind][0]]))]) {
        const a = G.run(g, { ...ans, ...extra }, { age: null, product: '', today: GTODAY }).result;
        const text = JSON.stringify(a);
        assert.ok(a.head && !/undefined|NaN|null/.test(text), `${g.id} ${JSON.stringify(ans)}: ${text}`);
        assert.ok(a.cards.length, `${g.id}: no rule cards`);
        for (const id of a.cards) assert.ok(ruleIds.has(id), `${g.id}: unknown rule card ${id}`);
        answers++;
      }
    };
    walk({}, 0);
  }
  assert.ok(answers > 150, `only ${answers} answers checked`);
});

test('guides: figures match the rates and calculators, and the boxes answer questions', () => {
  const run = (id, ans, c = {}) => G.run(G.byId[id], ans, { age: null, product: '', today: GTODAY, ...c });
  assert.equal(strip(run('g-pension-min', { account: 'rp', age: '67', balance: '500000' }).result.head), 'Minimum 5% of the balance a year: about $25,000');
  assert.match(run('g-pension-min', { account: 'ttr', age: '62', balance: '300000' }).result.lines.join(' '), /TTR maximum: 10% .*\$30,000/);
  assert.equal(run('g-pension-max', { account: 'ttr', balance: '300000' }).result.head, '10% of the balance a year: $30,000');
  assert.equal(run('g-ncc-cap', { age: '50', tsb: '1900000' }).result.head, '$260,000 over two years (bring-forward)');
  assert.equal(run('g-ncc-cap', { age: '50', tsb: '2200000' }).result.head, 'Nil: total super balance is $2,100,000 or more');
  assert.equal(run('g-cocontrib', { income: '40000', ncc: '1000' }).result.head, '$500');
  assert.equal(run('g-div293', { income: '240000', cc: '30000' }).result.head, 'Likely: 15% on $20,000 = $3,000');
  assert.equal(run('g-dbd-switch', { joined: '2025-06-01' }).result.head, 'Yes, until 1 Jun 2027');
  assert.match(run('g-dbip', { joined: '1988-03-15' }).result.head, /Division A or B/);
  // The Member and Product boxes answer the first two questions, so the answer is there straight away.
  const r = run('g-pension-min', {}, { age: 70, product: 'rp' });
  assert.equal(r.steps.map((s) => s.from).join(), 'product,age');
  assert.equal(strip(r.result.head), 'Minimum 5% of the balance a year');
  assert.equal(r.later[0].step.key, 'balance', 'the balance is offered to make it exact');
  // A typed answer wins over the box.
  assert.equal(run('g-pension-min', { account: 'ttr' }, { age: 70, product: 'rp' }).values.account, 'ttr');
  // The question's own words answer what they can, and a typed answer still wins.
  assert.equal(run('g-withdrawal-tax', {}, { q: 'is tax taken from my lump sum', age: 55 }).result.head, 'Taxable component: 22% or marginal rate, whichever is lower');
  assert.equal(run('g-pension-min', {}, { q: 'ttr minimum at 67', age: 50 }).steps.map((s) => s.from + ':' + s.value).join(), 'search:ttr,search:67');
  assert.equal(run('g-death-tax', {}, { q: 'tax on a lump sum death benefit to my adult son' }).values.who, 'adult');
  assert.equal(run('g-withdrawal-tax', {}, { q: 'tax on a pension lump sum' }).pending.step.key, 'form', 'both named: still asks');
  assert.equal(run('g-pension-min', { account: 'rp' }, { q: 'ttr minimum' }).values.account, 'rp');
  // The Joined DBD box answers the DBD questions.
  assert.match(run('g-dbd-switch', {}, { joined: '2010-01-01' }).result.head, /^No: the two years ended 1 Jan 2012/);
});

test('guides: offered as one search result, first, and answered from the boxes in the list', () => {
  const app = loadApp();
  const run = (js) => vm.runInContext(js, app, { timeout: 2000 });
  run("api.state.q = 'what is their minimum annual payment'");
  let list = run('api.railModel().list.map((r) => r.type + ":" + r.id)');
  assert.equal(list[0], 'guide:g-pension-min');
  assert.equal(list.filter((x) => x.startsWith('guide:')).length, 1);
  assert.ok(list.length > 1, 'the usual results are still there');
  assert.match(run("api.subOf('guide', api.itemOf('guide', 'g-pension-min'))"), /Which pension/);
  run("api.state.product = 'ttr'; api.setMember('63', 'member')");
  assert.equal(run("api.subOf('guide', api.itemOf('guide', 'g-pension-min'))"), 'Minimum 4% of the balance a year');
  const html = run("api.RENDER.guide(api.itemOf('guide', 'g-pension-min'))");
  assert.match(html, /from the Product box/);
  assert.match(html, /from the Member box/);
  assert.match(html, /data-open-rule="min-pct"/);
  assert.match(html, /class="sources"/);
  // Only on the Search tab, and not for searches that aren't this kind of question.
  run("api.state.tab = 'rule'");
  assert.ok(!run('api.railModel().list.some((r) => r.type === "guide")'));
  run("api.state.tab = 'all'; api.state.q = 'change my bank'");
  assert.ok(!run('api.railModel().list.some((r) => r.type === "guide")'));
  for (const g of G.list) { app.gid = g.id; assert.doesNotMatch(run('api.RENDER.guide(api.itemOf("guide", gid))'), /undefined|NaN/, g.id); }
});

test('forms: every UniSuper form is linked, says where the website lists it, and cites a source', () => {
  const forms = data.forms;
  for (const f of forms.filter((x) => x.group !== 'ATO')) {
    assert.ok(f.pdf || f.online || f.phone, `${f.id}: no link`);
    assert.match(f.listed ?? '', /^https:\/\/www\.unisuper\.com\.au\//, `${f.id}: no listing page`);
    assert.ok(f.pds || (f.form_quotes ?? []).length, `${f.id}: no source`);
  }
  const by = Object.fromEntries(forms.map((f) => [f.id, f]));
  // DBD forms: both on the forms page, and the indexed pension application printed in its PDS.
  for (const id of ['super-opt-into-the-defined-benefit-division', 'super-transfer-from-dbd-to-accumulation-2', 'pension-apply-dbip']) assert.ok(by[id], id);
  assert.deepEqual(by['pension-apply-dbip'].pdf_pages, [23, 27]);
  assert.deepEqual(by['pension-apply-lifetime-income'].pdf_pages, [17, 24]);
  // The employer tab, which has no topics.
  assert.equal(forms.filter((f) => f.group === 'Employer').length, 5);
  assert.ok(!by['insurance-apply-for-the-new-professional-classification'], 'forms no longer on the site are gone');
  const top = (q) => engine.search(q).results.filter((r) => r.type === 'form').slice(0, 3).map((r) => r.id);
  assert.ok(top('dbip application').includes('pension-apply-dbip'), top('dbip application').join());
  assert.ok(top('indexed pension form').includes('pension-apply-dbip'));
  assert.ok(top('lifetime income application').includes('pension-apply-lifetime-income'));
  assert.ok(top('term allocated pension withdrawal').includes('pension-term-allocated-pension-withdrawal'));
  assert.ok(top('employer refund contribution error').some((id) => /^employer-/.test(id)));
});

test('search: calculators come up by name, with "calculator" or without', () => {
  const app = loadApp();
  const ids = (q) => { app.cq = q; return vm.runInContext('api.calcHits(cq).map((c) => c.id)', app, { timeout: 2000 }); };
  assert.equal(ids('dbd calculator')[0], 'dbd');
  assert.ok(ids('dbd calculator').length >= 6, 'the other DBD calculators too');
  assert.equal(ids('dbd calc')[0], 'dbd', '"calc" is not read as "call"');
  assert.equal(ids('fbe')[0], 'dbdfuture');
  assert.equal(ids('future benefit estimate calculator')[0], 'dbdfuture');
  assert.equal(ids('defined benefit calculator')[0], 'dbd');
  assert.equal(ids('drawdown calculater')[0], 'drawdown');
  assert.equal(ids('carry forward')[0], 'carry');
  assert.equal(ids('div 293')[0], 'div293');
  assert.equal(ids('death benefit tax')[0], 'deathtax');
  assert.equal(ids('indexed pension calculator')[0], 'dbip');
  assert.ok(ids('calculator').length > 0);
  // Words a calculator doesn't cover bring none up.
  for (const q of ['change my bank', 'split with my wife', 'perservation age', 'noi deadline']) assert.equal(ids(q).length, 0, q);
});

test('calculators: before 2015, the defined benefit is the five-year part plus the three-year part (adviser fact sheet, Diagram 2)', () => {
  const x = C.dbd({ salary: 95000, salary3: 100000, preYears: 7, service: 11, age: 50, asf: 1, employer: '17' }, rates);
  const f = x.lsf * x.asf * x.acf;
  assert.equal(x.post, 4);
  assert.equal(x.part5, Math.round(95000 * 4 * f));
  assert.ok(Math.abs(x.part3 - 100000 * 7 * f) <= 1, `${x.part3}`);
  assert.equal(x.part5 + x.part3 + x.extras, x.db);
  // The five-year Benefit Salary can't be more than the three-year one.
  const capped = C.dbd({ salary: 120000, salary3: 100000, preYears: 7, service: 11, age: 50 }, rates);
  assert.ok(capped.capped);
  assert.equal(capped.part5, Math.round(100000 * 4 * capped.lsf * capped.asf * capped.acf));
  // Joined since 2015: one part.
  const one = C.dbd({ salary: 95000, service: 11, age: 50 }, rates);
  assert.equal(one.part3, 0);
  assert.equal(one.part5, one.db);
});
