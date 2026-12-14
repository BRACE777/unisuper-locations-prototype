// Call companion UI. Reads the inlined data bundle, renders search results and browse views.
(function () {
  'use strict';
  var DATA = JSON.parse(document.getElementById('data').textContent);
  var engine = CompanionSearch.create(DATA);
  var cal = CompanionDates.makeCalendar(DATA.holidays);
  var DOCS = {};
  DATA.sources.forEach(function (s) { DOCS[s.id] = s; });
  var RULES = {};
  DATA.rules.forEach(function (r) { RULES[r.id] = r; });
  var TIMEFRAMES = {};
  DATA.timeframes.forEach(function (t) { TIMEFRAMES[t.id] = t; });

  var PRODUCTS = [
    { id: '', label: 'All products' }, { id: 'super', label: 'Accumulation (Acc 1, Acc 2, PA)', short: 'Accumulation' }, { id: 'dbd', label: 'DBD' },
    { id: 'rp', label: 'Flexi Pension', short: 'Flexi Pension' }, { id: 'ttr', label: 'TTR' }, { id: 'bis', label: 'BIS' }
  ];
  var TABS = [
    { id: 'all', label: 'Search', types: null }, { id: 'rule', label: 'Rules', types: ['rule'] },
    { id: 'form', label: 'Forms', types: ['form'] }, { id: 'timeframe', label: 'Timeframes', types: ['timeframe'] },
    { id: 'explainer', label: 'Explainers', types: ['explainer'] }, { id: 'calc', label: 'Calculators', types: [] }
  ];
  var TYPE_LABEL = { procedure: 'Checklists', rule: 'Rules', form: 'Forms', timeframe: 'Timeframes', explainer: 'Explainers' };
  TABS.splice(1, 0, { id: 'proc', label: 'Checklists', types: ['procedure'] });
  var PROCS = {};
  DATA.procedures.forEach(function (p) { PROCS[p.id] = p; });
  var FORMS = {};
  DATA.forms.forEach(function (f) { FORMS[f.id] = f; });

  var store = {
    get: function (k) { try { return window.localStorage.getItem('companion.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem('companion.' + k, v); } catch (e) { /* storage unavailable */ } }
  };

  // Every launch starts on the quiet start screen; 'recent' is what was opened during this call.
  var state = { ticks: {}, q: '', product: '', tab: 'all', memberText: '', age: null, dob: null, showHidden: false, calcPreset: null,
    sel: null, pinned: false, recent: [], railList: [], callTicks: {}, callStartHidden: false, missOpen: false, calc: 'drawdown', cf: {},
    joined: null, joinedText: '', joinFill: {}, ga: {} };

  var $ = function (id) { return document.getElementById(id); };

  // ----- light / dark / automatic -----
  var THEMES = ['auto', 'light', 'dark'];
  function applyTheme(t) {
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
    var b = document.getElementById('theme');
    if (b) {
      b.setAttribute('data-mode', t);
      b.querySelector('span').textContent = { auto: 'Auto', light: 'Light', dark: 'Dark' }[t];
      b.title = 'Theme: ' + t + ' (click to change)';
    }
  }
  var theme = store.get('theme') || 'auto';
  applyTheme(theme);
  document.getElementById('theme').addEventListener('click', function () {
    theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    store.set('theme', theme);
    applyTheme(theme);
  });
  var qEl = $('q'), main = $('main');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return n == null ? '–' : '$' + Math.round(n).toLocaleString('en-AU'); }
  function pct(p) { return Math.round(p * 1000) / 10 + '%'; }
  function fmtDate(d) { return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  function issued(id) {
    var d = DOCS[id];
    if (!d || !d.issued) return '';
    var p = d.issued.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // ----- context: age and DOB -----
  function currentAge() {
    if (state.dob) return CompanionDrawdown.ageOn(CompanionDates.parse(state.dob), new Date());
    return state.age;
  }

  // ----- sources -----
  function sourceHtml(s) {
    var d = DOCS[s.doc] || { title: s.doc, url: '#' };
    var href = d.url + (s.page ? '#page=' + s.page : '');
    return '<div class="src"><a href="' + esc(href) + '" target="_blank" rel="noopener"><span class="src-doc">' + esc(d.title) + '</span>' +
      '<span class="src-meta">' + esc(issued(s.doc)) + (s.page ? ' · p.' + s.page : '') + ' ↗</span></a>' +
      (s.section ? '<span class="src-where">Under: ' + esc(s.section) + '</span>' : '') +
      '<q>' + esc(s.label || s.quote) + '</q></div>';
  }
  function sourcesHtml(list, ato) {
    // A card sourced only from a form or the website has no PDS line.
    return '<footer class="sources">' + (list.length ? '<span class="label">' + (list.length > 1 ? 'Sources' : 'Source') + ' · UniSuper PDS</span>' : '') + list.map(sourceHtml).join('') +
      (ato && ato.length ? atoHtml(ato) : '') + '</footer>';
  }
  // Supplementary material (ATO pages, UniSuper's public website, UniSuper forms): shown under the PDS source, never instead of it.
  // Where each one opens: an ATO page at the quoted words, highlighted (a text fragment; the heading it sits under is
  // shown as "Under:", and is the link only when there's no fragment, because the ATO site's own scrolling to a heading
  // id cancels the highlight), a form at its page, and the website at the top: its text loads after the page opens and
  // sits in collapsed panels, so `where` names the heading, panel or footnote instead.
  var SUPP_KIND = { ato: 'ATO', web: 'UniSuper website', form: 'UniSuper form' };
  function suppHref(d, s) {
    if (d.kind === 'form') return d.url + (s.page ? '#page=' + s.page : '');
    if (d.kind === 'ato' && s.frag) return d.url + '#:~:text=' + s.frag;
    if (d.kind === 'ato' && s.anchor) return d.url + '#' + s.anchor;
    return d.url;
  }
  function suppWhere(d, s) { return (d.kind === 'ato' ? s.section : d.kind === 'web' ? s.where : '') || ''; }
  // One line per page for copied notes: "ATO: Concessional contributions cap › Carry forward… https://…".
  function suppText(list) {
    var seen = {};
    return (list || []).map(function (s) {
      var d = DOCS[s.doc];
      if (!d || seen[s.doc]) return '';
      seen[s.doc] = true;
      var where = suppWhere(d, s);
      return SUPP_KIND[d.kind] + ': ' + d.title + (where ? ' › ' + where : '') + (d.kind === 'form' && s.page ? ', p.' + s.page : '') + ' ' + suppHref(d, s);
    }).filter(Boolean);
  }
  function atoHtml(list) {
    return [['form', 'UniSuper form · supplementary'], ['web', 'UniSuper website · supplementary'], ['ato', 'ATO · supplementary']].map(function (k) {
      var group = list.filter(function (s) { return (DOCS[s.doc] || {}).kind === k[0]; });
      return group.length ? '<div class="ato"><span class="label">' + k[1] + '</span>' + group.map(function (s) {
        var d = DOCS[s.doc], where = suppWhere(d, s);
        var meta = d.kind === 'form' ? (d.issued ? 'issued ' + esc(isoText(d.issued)) : 'form') + (s.page ? ' · p.' + s.page : '')
          : (d.qc ? esc(d.qc.replace(/^QC\s*/, 'QC ')) + ' · ' : '') + (d.updated ? 'updated ' + esc(d.updated) + ' · ' : '') + 'read ' + esc(isoText(d.retrieved));
        return '<div class="src"><a href="' + esc(suppHref(d, s)) + '" target="_blank" rel="noopener"' + (d.kind === 'ato' && s.frag ? ' title="Opens at this sentence, highlighted"' : '') + '><span class="src-doc">' + esc(d.title) + (d.kind === 'form' ? ' (form)' : '') + '</span>' +
          '<span class="src-meta">' + meta + ' ↗</span></a>' +
          (where ? '<span class="src-where">' + (d.kind === 'web' ? 'Look under: ' : 'Under: ') + esc(where) + '</span>' : '') +
          '<q>' + esc(s.quote) + '</q></div>';
      }).join('') + '</div>' : '';
    }).join('');
  }
  function isoText(iso) {
    if (!iso) return '';
    var p = iso.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function sourceText(s) {
    var d = DOCS[s.doc] || { title: s.doc };
    return d.title + ' (' + issued(s.doc) + ')' + (s.page ? ', PDF p. ' + s.page : '') + (s.section ? ', under "' + s.section + '"' : '') + ': "' + s.quote + '"';
  }

  // ----- hover-over terms: explainers and acronyms -----
  var EXPLAINERS = {};
  DATA.explainers.forEach(function (e) { EXPLAINERS[e.id] = e; });
  function reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  var TERM_TO_ID = {}, termAlts = [];
  DATA.explainers.forEach(function (e) {
    (e.terms || []).forEach(function (t) { var k = esc(t).toLowerCase(); TERM_TO_ID[k] = e.id; termAlts.push(reEsc(esc(t))); });
  });
  termAlts.sort(function (a, b) { return b.length - a.length; });
  var TERM_RE = termAlts.length ? new RegExp('(?<![A-Za-z0-9-])(?:' + termAlts.join('|') + ')(?![A-Za-z0-9-])', 'gi') : null;
  var ACRONYMS = {};
  DATA.glossary.terms.forEach(function (g) { if (/^[A-Z][A-Z0-9]{1,5}$/.test(g.term)) ACRONYMS[g.term] = g.means; });
  var ACR_RE = new RegExp('(?<![A-Za-z0-9-])(?:' + Object.keys(ACRONYMS).sort(function (a, b) { return b.length - a.length; }).join('|') + ')(?![A-Za-z0-9-])', 'g');

  // Wraps explainer phrases and acronyms in already-escaped text. Each one is marked once per
  // card (`seen`), so a card isn't covered in underlines.
  // ----- assumptions: a double-brace marker (assumption id, colon, words) becomes a red dotted underline with a hover-over -----
  var ASSUMPTIONS = {};
  DATA.assumptions.forEach(function (a) { ASSUMPTIONS[a.id] = a; });
  var MARK_RE = /\{\{([a-z0-9-]+):([^}]*)\}\}/g;
  function assumeSpan(id, html) { return '<span class="assume" data-assumption="' + id + '" tabindex="0">' + html + '</span>'; }
  function marks(escaped) { return escaped.replace(MARK_RE, function (all, id, words) { return ASSUMPTIONS[id] ? assumeSpan(id, words) : words; }); }
  function rich(text) { return marks(esc(text)); }
  function plain(text) { return String(text == null ? '' : text).replace(MARK_RE, '$2'); }

  function annotate(escaped, seen) {
    // Assumption markers are kept whole; terms and acronyms are found in the text around them.
    // A local regex: the recursive calls below must not share (and reset) a global regex's position,
    // or the loop finds the same marker forever and the page freezes.
    var markRe = new RegExp(MARK_RE.source, 'g'), mm = markRe.exec(escaped);
    if (mm) {
      var parts = [], last = 0;
      for (; mm; mm = markRe.exec(escaped)) { parts.push(annotate(escaped.slice(last, mm.index), seen)); parts.push(ASSUMPTIONS[mm[1]] ? assumeSpan(mm[1], mm[2]) : mm[2]); last = mm.index + mm[0].length; }
      return parts.join('') + annotate(escaped.slice(last), seen);
    }
    var found = [], m;
    if (TERM_RE) { TERM_RE.lastIndex = 0; while ((m = TERM_RE.exec(escaped))) found.push({ s: m.index, e: m.index + m[0].length, t: m[0], id: TERM_TO_ID[m[0].toLowerCase()], kind: 'x' }); }
    ACR_RE.lastIndex = 0;
    while ((m = ACR_RE.exec(escaped))) found.push({ s: m.index, e: m.index + m[0].length, t: m[0], id: m[0], kind: 'a' });
    found.sort(function (a, b) { return a.s - b.s || (b.e - b.s) - (a.e - a.s) || (a.kind === 'x' ? -1 : 1); });
    var out = '', at = 0;
    found.forEach(function (f) {
      if (f.s < at) return;
      var key = f.kind + ':' + f.id;
      if (seen[key] || (f.kind === 'x' && !EXPLAINERS[f.id])) return;
      seen[key] = true;
      out += escaped.slice(at, f.s) + (f.kind === 'x'
        ? '<span class="term" data-explainer="' + f.id + '" tabindex="0">' + f.t + '</span>'
        : '<abbr class="acr" data-acronym="' + f.id + '" tabindex="0">' + f.t + '</abbr>');
      at = f.e;
    });
    return out + escaped.slice(at);
  }
  function explainersIn(text) {
    var ids = [], m;
    if (!TERM_RE) return ids;
    TERM_RE.lastIndex = 0;
    while ((m = TERM_RE.exec(esc(text)))) { var id = TERM_TO_ID[m[0].toLowerCase()]; if (id && ids.indexOf(id) < 0) ids.push(id); }
    return ids;
  }
  function explainChips(ids) {
    if (!ids.length) return '';
    return '<div class="explain-row"><span class="label">Explain it</span>' + ids.slice(0, 4).map(function (id) {
      return '<button type="button" class="term-chip" data-explainer="' + id + '" data-open-explainer="' + id + '">' + esc(EXPLAINERS[id].title) + '</button>';
    }).join('') + '</div>';
  }

  // ----- interactive figures -----
  var FIGURE_FOR = { 'min-pct': 'bands', 'min-payment': 'bands', 'min-first-year': 'months', 'first-year-pro-rata': 'months',
    'drawdown-methods': 'layers', 'drawdown-order': 'layers', 'tbc-what': 'cap', 'tbc': 'cap',
    'dbd-member-contributions': 'dbcf', 'dbd-reduce-effects': 'dbcf', 'dbd-formula': 'dblsf', 'dbd-lsf': 'dblsf', 'defined-benefit': 'dblsf' };
  var SHORT_BANDS = DATA.rates.tables.minimum_drawdown.rows.map(function (r, i, rows) {
    return i === 0 ? '<' + rows[1].from_age : i === rows.length - 1 ? r.from_age + '+' : r.from_age + '–' + (rows[i + 1].from_age - 1);
  });
  function figureOptions(name) {
    var age = currentAge(), rows = DATA.rates.tables.minimum_drawdown.rows, band = -1;
    if (age != null) rows.forEach(function (r, i) { if (age >= r.from_age) band = i; });
    var now = new Date(), fy = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    if (name === 'bands') return { rows: rows.map(function (r, i) { return { label: r.label, short: SHORT_BANDS[i], pct: r.pct }; }), selected: band >= 0 ? band : 1, note: band >= 0 ? 'member is ' + age : '' };
    if (name === 'months') {
      var bal = state.dd && CompanionParse.parseMoney(state.dd.bal);
      return { fyStartYear: fy, selected: 3, balance: bal || 500000, pct: band >= 0 ? rows[band].pct : 0.05, example: !bal || band < 0 };
    }
    if (name === 'layers') return { names: DATA.rates.tables.drawdown_order.rows.slice(0, 8) };
    if (name === 'cap') return { cap: DATA.rates.rates.filter(function (r) { return r.id === 'tbc_general'; })[0].value, amount: 1500000 };
    var dv = state.cf.dbd || {};
    if (name === 'dbcf') {
      // The contribution factor at each member contribution level, for the employer rate in the DBD calculator.
      var e14 = dv.employer === '14', t = DATA.rates.tables.dbd_cf[e14 ? 'e14' : 'e17'], lvl = parseFloat(dv.level), at = 0;
      // The first row (highest level first) at or below the level entered, as the calculator works it.
      if (!isNaN(lvl)) { at = t.length - 1; for (var ci = 0; ci < t.length; ci++) if (lvl >= t[ci][0] * 100 - 1e-9) { at = ci; break; } }
      return { rows: t.map(function (x) { return { label: pct2(x[0]) + ' after tax (' + pct2(x[1]) + ' before tax)', short: pct2(x[0]), pct: x[2] }; }),
        selected: at, maxPct: 1, fmt: function (x) { return Math.round(x * 1000) / 10 + '%'; }, unit: 'contribution factor', title: 'Contribution factor', note: (e14 ? '14%' : '17%') + ' employer',
        aria: 'Pillars showing the DBD contribution factor for each member contribution level' };
    }
    if (name === 'dblsf') {
      // The defined benefit as a multiple of Benefit Salary by leaving age: from the DBD calculator, or an example.
      var known = dv.service !== '' && dv.service != null && !isNaN(parseFloat(dv.service)) && currentAge() != null;
      var a0 = known ? currentAge() : 30, n0 = known ? parseFloat(dv.service) : 0, asf = known && dv.asf ? parseFloat(dv.asf) / 100 : 1;
      var start = known ? Math.min(60, Math.max(40, Math.ceil(a0))) : 40, ages = [];
      for (var x = 0; x < 6; x++) { var ag = Math.round(start + (65 - start) * x / 5); if (ages.indexOf(ag) < 0) ages.push(ag); }
      // Worked by the DBD calculator (on $100,000, as a multiple), so reduced contributions (the ACF) count as well.
      var pc = function (x) { return x === '' || x == null || isNaN(parseFloat(x)) ? '' : parseFloat(x) / 100; };
      var calc = CompanionCalcs.dbd({ salary: 100000, service: n0, age: a0, asf: asf, employer: dv.employer, level: known ? pc(dv.level) : '', reducedYears: known ? parseFloat(dv.reducedYears) || 0 : 0 }, DATA.rates);
      var rowsL = ages.map(function (ag) {
        var n = Math.max(0, n0 + ag - a0), lsf = CompanionCalcs.dbdLsf(ag, DATA.rates), at = calc.byAge.filter(function (q) { return q.age === ag; })[0];
        var mult = at ? at.db / 100000 : n * lsf * asf, acf = n > 0 && lsf * asf > 0 ? mult / (n * lsf * asf) : 1;
        return { label: 'Leaving at ' + ag, short: String(ag), pct: mult, caption: (Math.round(n * 10) / 10) + ' years × ' + pct2(lsf) + (asf < 1 ? ' × ' + pct2(asf) : '') + (acf < 0.9999 ? ' × ' + pct2(acf) + ' ACF' : '') + ' = ' + mult.toFixed(2) + ' × Benefit Salary' };
      });
      return { rows: rowsL, selected: rowsL.length - 1, maxPct: Math.max(0.1, Math.max.apply(null, rowsL.map(function (q) { return q.pct; }))), fmt: function (q) { return q.toFixed(1) + '×'; },
        title: 'Defined benefit by leaving age', note: known ? 'from the DBD calculator' : 'example: joined at 30, full time, full contributions',
        aria: 'Pillars showing the defined benefit as a multiple of Benefit Salary by leaving age' };
    }
    return {};
  }
  function figureSlot(id) {
    var name = FIGURE_FOR[id];
    return name ? '<div class="fig" data-figure="' + name + '"></div>' : '';
  }
  var mounted = [];
  function mountFigures(root, list) {
    root.querySelectorAll('[data-figure]').forEach(function (host) {
      if (host.getAttribute('data-mounted')) return;
      host.setAttribute('data-mounted', '1');
      var name = host.getAttribute('data-figure');
      var h = CompanionFigures.mount(host, name, figureOptions(name));
      if (h) (list || mounted).push(h);
    });
  }
  function unmountFigures(list) { (list || mounted).splice(0).forEach(function (h) { h.destroy(); }); }
  function setMain(html) { unmountFigures(); hidePop(true); main.innerHTML = html; mountFigures(main); }

  // ----- age tables on rule cards -----
  function ageTableHtml(card) {
    var age = currentAge();
    if (card.age_table === 'minimum_drawdown') {
      var rows = DATA.rates.tables.minimum_drawdown.rows, hit = -1;
      if (age != null) rows.forEach(function (r, i) { if (age >= r.from_age) hit = i; });
      var note = hit >= 0 ? '<div class="age-note">Age ' + age + ': <b>' + pct(rows[hit].pct) + '</b> (' + esc(rows[hit].label) + ')</div>' : '';
      return note + '<table class="mini"><thead><tr><th>Age at start, then each 1 July</th><th class="num">Minimum</th></tr></thead><tbody>' + rows.map(function (r, i) {
        return '<tr class="' + (i === hit ? 'row-on' : '') + '"><td>' + esc(r.label) + '</td><td class="num">' + pct(r.pct) + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    if (card.age_table === 'preservation_age') {
      var prow = DATA.rates.tables.preservation_age.rows, phit = -1;
      if (state.dob) { for (var i = 0; i < prow.length; i++) if (state.dob < prow[i].born_before) { phit = i; break; } }
      var labels = prow.map(function (r, i) {
        var from = i ? CompanionDates.parse(prow[i - 1].born_before) : null, to = CompanionDates.addDays(CompanionDates.parse(r.born_before), -1);
        if (!from) return 'Before ' + P.fmt(CompanionDates.parse(r.born_before));
        return i === prow.length - 1 ? P.fmt(from) + ' or later' : P.fmt(from) + ' – ' + P.fmt(to);
      });
      var pnote = phit >= 0 ? '<div class="age-note">Born ' + esc(CompanionParse.fmt(CompanionDates.parse(state.dob))) + ': preservation age <b>' + prow[phit].age + '</b></div>' : (age != null ? '<div class="meta">Enter a date of birth to pick the row.</div>' : '');
      return pnote + '<table class="mini"><thead><tr><th>Date of birth</th><th class="num">Preservation age</th></tr></thead><tbody>' + prow.map(function (r, i) {
        return '<tr class="' + (i === phit ? 'row-on' : '') + '"><td>' + labels[i] + '</td><td class="num">' + r.age + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    if (card.age_table === 'dbd_lsf') {
      // Every fifth year, plus the member's age: the factor rises 0.2% a year in between.
      var L = DATA.rates.tables.dbd_lsf.rows, mine = age != null ? Math.max(L[0].age, Math.min(L[L.length - 1].age, age)) : null;
      var lnote = mine != null ? '<div class="age-note">Leaving at ' + age + ': <b>' + pct2(CompanionCalcs.dbdLsf(age, DATA.rates)) + '</b></div>' : '';
      return lnote + '<table class="mini"><thead><tr><th>Age when leaving</th><th class="num">Lump Sum Factor</th></tr></thead><tbody>' + L.filter(function (r) { return r.age % 5 === 0 || r.age === mine; }).map(function (r, i, arr) {
        return '<tr class="' + (r.age === mine ? 'row-on' : '') + '"><td>' + (i === 0 ? r.age + ' or under' : i === arr.length - 1 ? r.age + ' or over' : r.age) + '</td><td class="num">' + pct2(r.pct) + '</td></tr>';
      }).join('') + '</tbody></table><p class="meta">Up 0.2% a year in between; the days since the last birthday count.</p>';
    }
    if (card.age_table === 'bring_forward') {
      var b = DATA.rates.tables.bring_forward.rows, prev = 0;
      var fy = /(\d{4})-\d{2}/.exec(DATA.rates.tables.bring_forward.label);
      return '<table class="mini"><thead><tr><th>Total super balance' + (fy ? ' at 30 June ' + fy[1] : ' on the previous 30 June') + '</th><th class="num">First-year cap</th><th>Period</th></tr></thead><tbody>' + b.map(function (r) {
        var lab = r.tsb_below == null ? money(prev) + ' or more' : (prev ? money(prev) + ' to under ' : 'Under ') + money(r.tsb_below);
        prev = r.tsb_below || prev;
        return '<tr><td>' + lab + '</td><td class="num">' + money(r.cap) + '</td><td>' + esc(r.period) + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    return '';
  }

  // ----- cards -----
  function head(label, badges) {
    return '<header class="card-head"><span class="label">' + esc(label) + '</span>' + (badges ? '<span class="badges">' + badges + '</span>' : '') + '</header>';
  }
  function badge(text, tone) { return '<span class="badge' + (tone ? ' ' + tone : '') + '">' + esc(text) + '</span>'; }

  function ruleCard(c) {
    var seen = {};
    var products = c.products.map(function (p) {
      var lab = PRODUCTS.filter(function (x) { return x.id === p; })[0];
      return badge(lab ? lab.short || lab.label : p);
    }).join('');
    var see = c.see && c.see.length ? '<div class="see"><span class="label">Related</span>' + c.see.filter(function (id) { return RULES[id]; }).map(function (id) {
      return '<button class="link" data-open-rule="' + esc(id) + '">' + esc(RULES[id].q) + '</button>';
    }).join('') + '</div>' : '';
    var also = suppText(c.ato);
    var copy = plain(c.a) + '\n' + c.sources.map(sourceText).join('\n') + (also.length ? '\nSee also:\n' + also.join('\n') : '');
    return '<article class="card" data-id="' + esc(c.id) + '">' + head(c.topic, products) +
      '<h3 class="card-title">' + esc(c.q) + '</h3>' +
      '<p class="answer">' + annotate(esc(c.a), seen) + '</p>' +
      (c.detail ? '<p class="detail">' + annotate(esc(c.detail), seen) + '</p>' : '') + figureSlot(c.id) + timelineSlot(c.id) + ageTableHtml(c) +
      explainChips(explainersIn(c.q + ' ' + c.a + ' ' + (c.detail || ''))) +
      internalHtml('rule', c) + sourcesHtml(c.sources, c.ato) +
      '<div class="actions"><button class="btn" data-main-copy data-copy="' + esc(copy) + '">Copy answer and source</button>' +
      (c.calc === 'drawdown' ? calcButton('btn ghost', calcTypeOf(c)) : calcFor('rule', c.id) ? calcLink('btn ghost', calcFor('rule', c.id)) : '') + '</div>' + see + '</article>';
  }
  // The pension type a rule is about, so the calculator opens already set to it.
  function calcTypeOf(c) {
    if (!c) return '';
    var p = c.products || [];
    if (/^ttr/.test(c.id) || (p.indexOf('ttr') >= 0 && p.indexOf('rp') < 0)) return 'TTR';
    if (/^bis/.test(c.id) || (p.indexOf('bis') >= 0 && p.indexOf('rp') < 0)) return 'Beneficiary (BIS)';
    if (p.indexOf('rp') >= 0 && p.indexOf('ttr') < 0) return 'Retirement Phase';
    return '';
  }
  function calcButton(cls, type) {
    return '<button class="' + cls + '" data-goto-calc="drawdown"' + (type ? ' data-calc-type="' + esc(type) + '"' : '') + '>Drawdown calculator' + (type ? ' (' + esc(type === 'Beneficiary (BIS)' ? 'BIS' : type) + ')' : '') + ' →</button>';
  }

  function formSteps(f) {
    var steps = [];
    if (f.site_tab) {
      steps.push('Go to <span class="address">unisuper.com.au/forms</span>');
      // A tab without topics (For Employers) lists its forms straight under it.
      if (f.topics && f.topics.length) {
        steps.push('Choose the <b>' + esc(f.site_tab) + '</b> tab, then <b>Find by topic</b>');
        steps.push('Open <b>' + esc(f.topics[0]) + '</b>, then <b>' + esc(f.title) + '</b>');
      } else steps.push('Choose the <b>' + esc(f.site_tab) + '</b> tab, then <b>' + esc(f.title) + '</b>');
    } else if (f.where) {
      steps.push(esc(f.where));
    }
    return steps;
  }
  // The PDF, at the form's first page when it's printed inside a PDS.
  function formPdf(f) { return f.pdf ? f.pdf + (f.pdf_pages ? '#page=' + f.pdf_pages[0] : '') : ''; }
  // The public page that lists the form, shown as an address without the https://www.
  function listedText(u) { return u.replace(/^https:\/\/www\./, ''); }
  function formCard(f) {
    var seen = {};
    var badges = (f.online ? badge('Online', 'positive') : '') + (f.pdf ? badge('PDF' + (f.pdf_size ? ' ' + f.pdf_size : '')) : '') + (f.phone ? badge('Phone', 'info') : '');
    var steps = formSteps(f);
    var account = f.account_path ? '<div class="row-line"><span class="label">Online account</span><span>Log in, then <b>' + (f.account_path.verified ? esc(f.account_path.path) : assumeSpan('account-path-labels', esc(f.account_path.path))) + '</b>' +
      '' + '</span></div>' : '';
    var say = f.say ? '<div class="row-line"><span class="label">Say</span><span class="address">' + esc(f.say) + '</span></div>' : '';
    var reqs = f.requirements && f.requirements.length ? '<ul class="reqs">' + f.requirements.map(function (r) { return '<li>' + annotate(esc(r), seen) + '</li>'; }).join('') + '</ul>' : '';
    var directionsText = [f.title + (f.summary ? ': ' + f.summary : '')]
      .concat(f.online ? ['Online: ' + f.online] : [])
      .concat(f.pdf ? ['PDF form: ' + formPdf(f) + (f.pdf_pages ? ' (pages ' + f.pdf_pages[0] + '–' + f.pdf_pages[1] + ')' : '')] : [])
      .concat(f.listed ? ['Listed on: ' + f.listed] : [])
      .concat(f.phone ? ['Phone: ' + f.phone] : [])
      .concat(steps.length ? ['On the website: ' + steps.map(function (s) { return s.replace(/<[^>]+>/g, ''); }).join(', then ')] : [])
      .concat(f.requirements || []).join('\n');
    var srcs = [f.pds, f.account_source].filter(function (s) { return s && !/^form:/.test(s.doc); });
    var formSrcs = [f.account_source].filter(function (s) { return s && /^form:/.test(s.doc); }).concat(f.form_quotes || []);
    return '<article class="card" data-id="' + esc(f.id) + '">' + head(f.group + ' form', badges) +
      '<h3 class="card-title">' + esc(f.title) + '</h3>' +
      (f.summary ? '<p class="detail">' + annotate(esc(f.summary), seen) + '</p>' : '') + say +
      (steps.length ? '<ol class="steps">' + steps.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>' : '') +
      account + (f.phone ? '<div class="row-line"><span class="label">Phone</span><span class="num">' + esc(f.phone) + '</span></div>' : '') +
      (f.listed ? '<div class="row-line"><span class="label">Listed on</span><a class="address" href="' + esc(f.listed) + '" target="_blank" rel="noopener">' + esc(listedText(f.listed)) + ' ↗</a></div>' : '') + reqs +
      internalHtml('form', f) + (srcs.length || formSrcs.length ? sourcesHtml(srcs, formSrcs) : '') +
      '<div class="actions">' +
      (f.online ? '<a class="btn solid" href="' + esc(f.online) + '" target="_blank" rel="noopener">' + esc(f.online_label || 'Complete online') + ' ↗</a>' : '') +
      (f.pdf ? '<a class="btn" href="' + esc(formPdf(f)) + '" target="_blank" rel="noopener">' + (f.pdf_pages ? 'Open the PDS at page ' + f.pdf_pages[0] : 'Open PDF') + ' ↗</a><button class="btn" data-copy="' + esc(formPdf(f)) + '">Copy PDF link</button>' : '') +
      '<button class="btn" data-main-copy data-copy="' + esc(directionsText) + '">Copy directions</button></div></article>';
  }

  // The date a timeframe lands on if its clock starts today, so it can be read out without the calculator.
  function dueDate(t) {
    if (!t.calc) return null;
    return CompanionDates.apply({ type: t.calc.type, n: t.calc.n }, CompanionParse.today(), cal).date;
  }
  function shortDate(d) { return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  function timeframeCard(t) {
    var seen = {}, due = dueDate(t);
    var kind = { pds: 'PDS', law: 'Law', internal: 'Internal', form: 'Form' }[t.kind] || t.kind;
    return '<article class="card" data-id="' + esc(t.id) + '">' + head((t.topic || 'Timeframe') + ' · timeframe', badge(kind, t.kind === 'internal' ? 'caution' : '')) +
      '<h3 class="card-title">' + esc(t.task) + '</h3>' +
      // A count in plain days is taken as calendar days (an assumption the PDS doesn't settle).
      '<div class="figure-line">' + (t.calc && t.calc.type === 'days' ? assumeSpan('calendar-days', esc(t.timeframe)) : esc(t.timeframe)) + '</div>' +
      (due ? '<div class="due-line"><span class="label">If the clock starts today</span><b>' + esc(shortDate(due)) + '</b></div>' : '') +
      (t.starts ? '<div class="meta">Clock starts: ' + rich(t.starts) + '</div>' : '') +
      '<div class="say"><span class="label">Say</span><p>' + annotate(esc(t.say), seen) + '</p></div>' + internalHtml('timeframe', t) + (t.source || (t.ato && t.ato.length) ? sourcesHtml(t.source ? [t.source] : [], t.ato) : '') +
      '<div class="actions"><button class="btn" data-main-copy data-copy="' + esc(plain(t.say)) + '">Copy wording</button>' +
      (t.calc ? '<button class="btn ghost" data-calc-preset="' + esc(t.id) + '">Work out the date →</button>' : '') + '</div></article>';
  }

  // Three listeners, each an ordered chain: every step follows from the one before, or is the next thing to do.
  var VERSIONS = [['simple', 'Simple', 'The concept in a few steps'], ['standard', 'Standard', 'The rule and the key numbers, in order'], ['detailed', 'Detailed', 'The full rule, worked examples and edge cases']];
  var DEFAULT_VERSION = 'standard';
  function versionsHtml(attr) {
    return '<div class="seg" role="group" aria-label="Level of detail">' + VERSIONS.map(function (x) {
      return '<button type="button" ' + attr + '="' + x[0] + '" aria-pressed="' + (x[0] === DEFAULT_VERSION) + '" title="' + x[2] + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  // A level is a list of blocks. A plain string is a numbered step (the chain); the others break the
  // chain up where a list would blur together: {lead}, {options:[{name,text}]}, {table:{head,rows}},
  // {example}, {note}.
  var LETTERS = 'ABCDEFGH';
  function blockHtml(b) {
    if (typeof b === 'string') return '<div class="xstep">' + rich(b) + '</div>';
    if (b.lead) return '<p class="lead">' + rich(b.lead) + '</p>';
    if (b.options) {
      return '<div class="options" style="--n:' + Math.min(b.options.length, 3) + '"><span class="label">' + esc(b.label || b.options.length + ' options') + '</span><div class="opt-grid">' +
        b.options.map(function (o, i) {
          return '<div class="opt"><span class="opt-key">' + LETTERS[i] + '</span><strong>' + esc(o.name) + '</strong><p>' + rich(o.text) + '</p></div>';
        }).join('') + '</div></div>';
    }
    if (b.table) {
      return '<div class="table-wrap"><table class="ex-table"><thead><tr>' + b.table.head.map(function (h) { return '<th>' + rich(h) + '</th>'; }).join('') +
        '</tr></thead><tbody>' + b.table.rows.map(function (r) {
          return '<tr>' + r.map(function (c, i) { return i ? '<td>' + rich(c) + '</td>' : '<th scope="row">' + rich(c) + '</th>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
    }
    if (b.example) return '<div class="callout ex"><span class="label">Example</span><p>' + rich(b.example) + '</p></div>';
    if (b.note) return '<div class="callout note"><span class="label">Watch for</span><p>' + rich(b.note) + '</p></div>';
    return '';
  }
  function blockText(blocks) {
    var n = 0, numbered = blocks.filter(function (b) { return typeof b === 'string'; }).length > 1;
    return blocks.map(function (b) {
      if (typeof b === 'string') return (numbered ? (++n) + '. ' : '') + plain(b);
      if (b.lead) return plain(b.lead);
      if (b.options) return b.options.map(function (o, i) { return LETTERS[i] + ') ' + o.name + ': ' + plain(o.text); }).join('\n');
      if (b.table) return [b.table.head.filter(Boolean).map(plain).join(' | ')].concat(b.table.rows.map(function (r) { return r.map(plain).join(' | '); })).join('\n');
      if (b.example) return 'Example: ' + plain(b.example);
      if (b.note) return 'Watch for: ' + plain(b.note);
      return '';
    }).join('\n');
  }
  function chainsHtml(e) {
    return VERSIONS.map(function (x) {
      // A single numbered step reads oddly as "1", so it's shown without a number.
      var steps = e[x[0]].filter(function (b) { return typeof b === 'string'; }).length;
      return '<div class="script chain' + (steps < 2 ? ' no-num' : '') + '" data-script="' + x[0] + '" data-explainer-id="' + esc(e.id) + '" aria-label="' + x[2] + '"' + (x[0] === DEFAULT_VERSION ? '' : ' hidden') + '>' +
        e[x[0]].map(blockHtml).join('') + '</div>';
    }).join('');
  }
  function chainText(el) {
    var e = EXPLAINERS[el.getAttribute('data-explainer-id')];
    return e ? e.title + '\n' + blockText(e[el.getAttribute('data-script')]) : el.textContent;
  }
  // "Go to" links from an explainer to the calculator, checklists, rules, forms, timeframes and other explainers.
  function goLink(l) {
    if (l.calc) return '<button class="btn sm ghost" data-goto-calc="drawdown">Drawdown calculator →</button>';
    if (l.proc) { var p = DATA.procedures.filter(function (x) { return x.id === l.proc; })[0]; return p ? '<button class="btn sm ghost" data-open-proc="' + esc(p.id) + '">Checklist: ' + esc(p.title) + ' →</button>' : ''; }
    if (l.rule && RULES[l.rule]) return '<button class="btn sm ghost" data-open-rule="' + esc(l.rule) + '">Rule: ' + esc(RULES[l.rule].q) + '</button>';
    if (l.explainer && EXPLAINERS[l.explainer]) return '<button class="btn sm ghost" data-open-explainer="' + esc(l.explainer) + '">Explainer: ' + esc(EXPLAINERS[l.explainer].title) + '</button>';
    if (l.form) { var f = DATA.forms.filter(function (x) { return x.id === l.form; })[0]; return f ? '<button class="btn sm ghost" data-open-form="' + esc(f.id) + '">Form: ' + esc(f.title) + '</button>' : ''; }
    if (l.timeframe) { var t = DATA.timeframes.filter(function (x) { return x.id === l.timeframe; })[0]; return t ? '<button class="btn sm ghost" data-open-timeframe="' + esc(t.id) + '">Timeframe: ' + esc(t.task) + '</button>' : ''; }
    return '';
  }
  function linksHtml(e) {
    return e.links && e.links.length ? '<div class="go-row"><span class="label">Go to</span>' + e.links.map(goLink).join('') + '</div>' : '';
  }
  function explainerCard(e) {
    return '<article class="card explainer" data-id="' + esc(e.id) + '">' + head(e.topic + ' · explainer', '') +
      '<h3 class="card-title">' + esc(e.title) + '</h3>' + figureSlot(e.id) + timelineSlot(e.id) + versionsHtml('data-version') +
      chainsHtml(e) + linksHtml(e) +
      '<div class="general"><span class="label">Stay general</span><p>' + esc(e.general) + '</p></div>' + internalHtml('explainer', e) + sourcesHtml([].concat(e.source), e.also) +
      '<div class="actions"><button class="btn" data-main-copy data-copy-script>Copy this version</button></div></article>';
  }


  // ----- list of every assumption -----
  // ----- internal notes (local only: dist/companion.html built with data/internal.local.json) -----
  // Never in the published page: DATA.internal is null there.
  var INTERNAL = DATA.internal || null;
  function internalFor(type, x) {
    if (!INTERNAL) return { notes: [], referrals: [] };
    var keys = [type + ':' + x.id, 'topic:' + (x.topic || '')];
    var hit = function (n) { return (n.on || []).some(function (k) { return keys.indexOf(k) >= 0; }); };
    return { notes: (INTERNAL.notes || []).filter(hit), referrals: (INTERNAL.referrals || []).filter(hit) };
  }
  function internalHtml(type, x) {
    var it = internalFor(type, x);
    if (!it.notes.length && !it.referrals.length) return '';
    return '<div class="internal"><span class="label">Internal · team only</span>' +
      it.notes.map(function (n) { return '<p>' + esc(n.text) + '</p>'; }).join('') +
      it.referrals.map(function (r) {
        return '<div class="row-line"><span class="label">Refer to</span><span><b>' + esc(r.to) + '</b>' + (r.when ? ' · ' + esc(r.when) : '') + (r.how ? '<br><span class="meta">' + esc(r.how) + '</span>' : '') + '</span></div>';
      }).join('') + '</div>';
  }
  // Start-of-call checks: shown until ticked off or hidden, and back on every New call.
  function callStartHtml(compact) {
    var cs = INTERNAL && INTERNAL.callStart;
    if (!cs || state.callStartHidden) return '';
    var done = cs.steps.filter(function (s, i) { return state.callTicks[i]; }).length;
    return '<section class="call-start' + (compact ? ' compact' : '') + '"><div class="cs-head"><span class="label">' + esc(cs.title || 'Start of call') + ' · internal</span>' +
      '<span class="meta">' + done + ' of ' + cs.steps.length + '</span><button class="link" data-cs-hide>Hide for this call</button></div>' +
      '<ul>' + cs.steps.map(function (s, i) {
        return '<li><button class="cs-tick" data-cs-tick="' + i + '" aria-pressed="' + !!state.callTicks[i] + '">' + (state.callTicks[i] ? '✓' : '') + '</button><span>' + esc(s) + '</span></li>';
      }).join('') + '</ul></section>';
  }

  // ----- "Didn't find it": searches that let the consultant down, kept in this browser only -----
  // Long digit runs (member numbers, TFNs, phone numbers) and email addresses are blanked before saving.
  function scrub(s) { return String(s || '').replace(/\d[\d\s-]{5,}\d/g, '######').replace(/\S+@\S+/g, '[email]').trim().slice(0, 200); }
  function missedList() { try { return JSON.parse(store.get('missed') || '[]'); } catch (e) { return []; } }
  function saveMissed(list) { store.set('missed', JSON.stringify(list.slice(-500))); updateFoot(); }
  function missedText(list) {
    return list.map(function (m) { return m.at.slice(0, 10) + '  "' + m.q + '"' + (m.wanted ? '  -> wanted: ' + m.wanted : '') + (m.top.length ? '  (showed: ' + m.top.join(', ') + ')' : ''); }).join('\n');
  }
  function showMissed() {
    hidePop(true); ws = null;
    var list = missedList().slice().reverse();
    setMain('<h2 class="section-title"><span class="label">Missed searches</span><span class="count">' + list.length + '</span></h2>' +
      '<p class="hint">Searches marked <b>Didn\'t find it</b>, kept in this browser only and never sent anywhere. Export them now and then to turn them into better search terms. Don\'t type member names or numbers into the search.</p>' +
      '<div class="actions"><button class="btn solid" data-missed-copy' + (list.length ? '' : ' disabled') + '>Copy all</button><button class="btn" data-missed-download' + (list.length ? '' : ' disabled') + '>Download (.json)</button>' +
      '<button class="btn ghost" data-missed-clear' + (list.length ? '' : ' disabled') + '>Clear all</button></div>' +
      (list.length ? '<div class="stack missed-list">' + list.map(function (m, i) {
        return '<article class="card missed"><div class="row-line"><span class="label">' + esc(m.at.slice(0, 10)) + '</span><span><b>' + esc(m.q) + '</b>' + (m.wanted ? '<br>Wanted: ' + esc(m.wanted) : '') +
          (m.top.length ? '<br><span class="meta">Showed: ' + esc(m.top.join(', ')) + '</span>' : '<br><span class="meta">Showed nothing</span>') + '</span></div>' +
          '<div class="actions"><button class="btn sm ghost" data-q="' + esc(m.q) + '">Search again</button><button class="btn sm ghost" data-missed-del="' + (list.length - 1 - i) + '">Delete</button></div></article>';
      }).join('') + '</div>' : '<p class="meta">Nothing saved yet.</p>'));
    window.scrollTo(0, 0);
  }

  function showAssumptions() {
    hidePop(true);
    state.q = ''; qEl.value = '';
    setMain('<h2 class="section-title"><span class="label">Assumptions</span><span class="count">' + DATA.assumptions.length + '</span></h2>' +
      '<p class="hint">Everything the companion assumes rather than takes straight from the PDS. Wherever one is used, the words have a ' + assumeSpan('day-count', 'red dotted underline') + '; hover over them for the details.</p>' +
      '<div class="stack">' + DATA.assumptions.map(function (a) {
        return '<article class="card assumption-card" id="assume-' + esc(a.id) + '">' + head('Assumption', '') + '<h3 class="card-title">' + esc(a.title) + '</h3>' +
          '<p class="answer">' + esc(a.assumed) + '</p><div class="row-line"><span class="label">What the PDS says</span><span>' + esc(a.pds) + '</span></div>' +
          '<div class="row-line"><span class="label">To be sure</span><span>' + esc(a.check) + '</span></div></article>';
      }).join('') + '</div>');
    window.scrollTo(0, 0);
  }

  // ----- checklists -----
  // An age or date of birth gives the age-based checklist notes.
  // Preservation age is 60 for anyone under 60 now, and anyone 60 or over has reached theirs.
  function memberCtx() {
    var age = currentAge();
    if (age == null) return null;
    var pa = null;
    if (state.dob) { pa = 60; DATA.rates.tables.preservation_age.rows.some(function (r) { if (state.dob < r.born_before) { pa = r.age; return true; } return false; }); }
    else if (age < 60) pa = 60;
    var reached = pa == null || age >= pa;
    return { ageOnly: true, cond: { under_25: age < 25, under_55: age < 55, under_60: age < 60, over_60: age >= 60, age_67_74: age >= 67 && age <= 74,
      age_75_plus: age >= 75, preservation_reached: reached, preservation_not_reached: !reached },
      vars: { name: 'The member', age: age, presAge: pa != null ? pa : '60 or under' } };
  }
  function stepNotes(st, ctx) {
    if (!ctx || !st.member) return '';
    var tag = 'Age ' + ctx.vars.age;
    return st.member.filter(function (n) { return ctx.cond[n.cond]; }).map(function (n) {
      return '<div class="step-member"><span class="label">' + esc(tag) + '</span>' + rich(fillVars(n.text, ctx.vars)) + '</div>';
    }).join('');
  }
  function fillVars(text, vars) { return text.replace(/\{(\w+)\}/g, function (all, k) { return vars[k] != null && vars[k] !== '' ? vars[k] : all; }); }
  function stepLinks(st) {
    var out = [];
    if (st.form && FORMS[st.form]) {
      var f = FORMS[st.form];
      out.push(f.online ? '<a class="btn sm" href="' + esc(f.online) + '" target="_blank" rel="noopener">Online ↗</a>' : '');
      out.push(f.pdf ? '<a class="btn sm" href="' + esc(f.pdf) + '" target="_blank" rel="noopener">' + esc(f.title) + ' (PDF) ↗</a>' : '');
      if (!f.online && !f.pdf) out.push('<span class="btn sm">' + esc(f.title) + '</span>');
    }
    if (st.rule && RULES[st.rule]) out.push('<button class="btn sm ghost" data-open-rule="' + esc(st.rule) + '">Rule: ' + esc(RULES[st.rule].q) + '</button>');
    if (st.calc) out.push('<button class="btn sm ghost" data-goto-calc="drawdown">Drawdown calculator →</button>');
    return out.filter(Boolean).length ? '<div class="step-links">' + out.join('') + '</div>' : '';
  }
  // A step's source: one quote or several. Supplementary ones (ATO, website, forms) say so and open where atoHtml would.
  function stepSource(src) {
    var list = [].concat(src), d = DOCS[list[0].doc] || { title: list[0].doc, url: '#' }, supp = d.kind && d.kind !== 'pds';
    var where = supp ? suppWhere(d, list[0]) : list[0].section || '';
    return '<details class="step-src"><summary>' + (supp ? esc(SUPP_KIND[d.kind]) + ' · ' : '') + esc(d.title) + (list[0].page ? ' · p.' + list[0].page : '') + '</summary>' +
      list.map(function (s) { return '<q>' + esc(s.quote) + '</q>'; }).join('') + (where ? '<span class="src-where">Under: ' + esc(where) + '</span>' : '') +
      '<a href="' + esc(supp ? suppHref(d, list[0]) : d.url + (list[0].page ? '#page=' + list[0].page : '')) + '" target="_blank" rel="noopener">' + (supp ? 'Open on ' + (d.kind === 'ato' ? 'ato.gov.au' : d.kind === 'form' ? 'the form' : 'unisuper.com.au') : 'Open the PDS') + ' ↗</a></details>';
  }
  function procedureCard(p) {
    var done = Object.keys(state.ticks[p.id] || {}).length;
    return '<article class="card proc-card" data-id="' + esc(p.id) + '">' + head(p.topic + ' · checklist', badge(p.steps.length + ' steps')) +
      '<h3 class="card-title">' + esc(p.title) + '</h3><p class="detail">' + esc(p.when) + '</p>' +
      '<div class="actions"><button class="btn solid" data-open-proc="' + esc(p.id) + '">' + (done ? 'Continue (' + done + ' of ' + p.steps.length + ' done)' : 'Open checklist') + ' →</button></div></article>';
  }
  function procedureView(p) {
    var ticks = state.ticks[p.id] || {}, ctx = memberCtx(), seen = {};
    var done = p.steps.filter(function (s, i) { return ticks[i]; }).length;
    return '<article class="card proc" data-proc="' + esc(p.id) + '">' + head(p.topic + ' · checklist', '<span class="badge" id="proc-progress">' + done + ' of ' + p.steps.length + ' done</span>') +
      '<h3 class="card-title proc-title">' + esc(p.title) + '</h3><p class="detail">' + esc(p.when) + ' <span class="meta">Steps are in ' + assumeSpan('checklist-order', 'a suggested order') + '.</span></p>' +
      (ctx ? '<div class="proc-member">Notes for a member aged <b>' + esc(ctx.vars.age) + '</b> are shown under the steps their age affects.</div>' : '') +
      '<ol class="steps-list">' + p.steps.map(function (st, i) {
        return '<li class="step' + (ticks[i] ? ' done' : '') + '"><button class="tick" data-tick="' + i + '" aria-pressed="' + !!ticks[i] + '" aria-label="Mark step ' + (i + 1) + ' done"><span class="tick-n">' + (i + 1) + '</span></button>' +
          '<div class="step-body"><p>' + annotate(esc(st.do), seen) + '</p>' + stepNotes(st, ctx) + stepLinks(st) + (st.source ? stepSource(st.source) : '') + '</div></li>';
      }).join('') + '</ol>' +
      (p.mistakes && p.mistakes.length ? '<div class="general"><span class="label">Common mistakes</span><ul class="reqs">' + p.mistakes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') +
      internalHtml('procedure', p) +
      '<div class="actions"><button class="btn solid" data-main-copy data-copy-proc>Copy as call note</button><button class="btn ghost" data-reset-proc>Reset ticks</button></div></article>';
  }
  function openProcedure(id) { openItem('procedure', id); }
  function procNote(p) {
    var ticks = state.ticks[p.id] || {};
    return 'Checklist: ' + p.title + '\n' + p.steps.map(function (st, i) { return (ticks[i] ? '[x] ' : '[ ] ') + (i + 1) + '. ' + plain(st.do); }).join('\n');
  }

  var RENDER = { procedure: procedureCard, rule: ruleCard, form: formCard, timeframe: timeframeCard, explainer: explainerCard, guide: function (g) { return guideCard(g); } };

  function highlight(snippet, terms) {
    var out = esc(snippet);
    terms.filter(function (t) { return t.length > 2; }).forEach(function (t) {
      out = out.replace(new RegExp('\\b(' + reEsc(t) + '[a-z]*)', 'gi'), '<mark>$1</mark>');
    });
    return out;
  }
  function pagesHtml(q, open) {
    var hits = engine.searchPages(q, 6);
    if (!hits.length) return '';
    return '<details class="pages"' + (open ? ' open' : '') + '><summary><span class="label">PDS text</span> ' + hits.length + ' passages that mention this</summary>' + hits.map(function (h) {
      var d = DOCS[h.doc];
      return '<div class="passage"><a href="' + esc(d.url + '#page=' + h.page) + '" target="_blank" rel="noopener"><span class="src-doc">' + esc(d.title) + '</span><span class="src-meta">p.' + h.page + ' ↗</span></a><p>' + highlight(h.snippet, h.terms) + '</p></div>';
    }).join('') + '</details>';
  }

  // ----- views -----
  // Call flow: a quiet start screen; once the consultant types or browses, a three-column workspace:
  // results (compact, keyboard-navigable) | the selected answer | related timeframes, forms, checklists.
  function sectionTitle(text, count) {
    return '<h2 class="section-title"><span class="label">' + esc(text) + '</span>' + (count != null ? '<span class="count">' + count + '</span>' : '') + '</h2>';
  }
  function groupBy(list, key) {
    var g = {}, order = [];
    list.forEach(function (x) { var k = x[key] || 'Other'; if (!g[k]) { g[k] = []; order.push(k); } g[k].push(x); });
    return order.map(function (k) { return [k, g[k]]; });
  }

  var TYPE_ONE = { procedure: 'Checklist', rule: 'Rule', form: 'Form', timeframe: 'Timeframe', explainer: 'Explainer', guide: 'Quick answer' };
  // ----- guided answers -----
  // One search result for questions with a figure for an answer: it asks what the answer turns on, one question
  // at a time, using what the Member, Joined DBD and Product boxes already know. See src/guides.js.
  var GUIDES = CompanionGuides.create(DATA.rates, CompanionCalcs);
  var GUIDE_FROM = { age: 'Member', dob: 'Member', joined: 'Joined DBD', product: 'Product' };
  function guideCtx() { return { age: currentAge(), dob: state.dob, product: state.product, joined: state.joined, today: P.today(), q: state.q.trim() ? engine.correctQuery(state.q).text : '' }; }
  function guideRun(g) { return GUIDES.run(g, state.ga[g.id], guideCtx()); }
  function guideFor(q) { return q.trim() ? GUIDES.match(engine.correctQuery(q).text) : null; }
  function guideSub(g) {
    var r = guideRun(g);
    return r.result ? plain(r.result.head) : 'Asks ' + (r.steps.length ? 'one more thing' : 'a question or two') + ', then answers: ' + r.pending.step.q;
  }
  function guideShown(s, v) {
    if (v == null || v === '') return '';
    if (s.kind === 'money') return (+v).toLocaleString('en-AU');
    if (s.kind === 'date' || s.kind === 'dob') return dmy(CompanionDates.parse(v));
    return String(v);
  }
  var GUIDE_HINT = { age: '67 or 14/5/1959', dob: '14/5/1959', date: '3/3/1996', money: '500000 or 500k', number: '45' };
  function guideStep(row, now) {
    var s = row.step, ctl;
    if (s.kind === 'choice') {
      ctl = '<span class="chips">' + s.options.map(function (o) {
        return '<button type="button" class="chip" role="radio" data-guide-pick="' + esc(s.key) + '" data-v="' + esc(o.v) + '" aria-checked="' + (row.value === o.v) + '">' + esc(o.label) + '</button>';
      }).join('') + '</span>';
    } else {
      ctl = '<input class="g-input" type="text" inputmode="' + (s.kind === 'money' || s.kind === 'number' ? 'decimal' : 'text') + '" autocomplete="off" data-guide-input="' + esc(s.key) + '" data-kind="' + s.kind + '" value="' + esc(guideShown(s, row.value)) + '" placeholder="' + esc(GUIDE_HINT[s.kind] || '') + '" aria-label="' + esc(s.q) + '"><span class="echo g-echo"></span>';
    }
    var from = row.from === 'search' ? '<span class="g-from">from the question</span>' : row.from && row.from !== 'typed' ? '<span class="g-from">from the ' + GUIDE_FROM[row.from] + ' box</span>' : '';
    return '<li class="g-step' + (now ? ' now' : '') + (row.value != null ? ' done' : '') + '"><span class="g-q">' + esc(s.q) + from + '</span><span class="g-a">' + ctl + '</span></li>';
  }
  function guideCard(g) {
    var r = guideRun(g), typed = Object.keys(state.ga[g.id] || {}).length;
    var html = '<article class="card guide" data-guide="' + esc(g.id) + '">' +
      head('Quick answer', badge(r.result ? 'Answered' : 'Question ' + (r.steps.length + 1), r.result ? 'positive' : '')) +
      '<h3 class="card-title">' + esc(g.title) + '</h3>' +
      '<ol class="g-steps">' + r.steps.map(function (row) { return guideStep(row, false); }).join('') + (r.pending ? guideStep(r.pending, true) : '') + '</ol>';
    if (r.result) {
      var a = r.result, cards = (a.cards || []).filter(function (id) { return RULES[id]; });
      html += '<div class="g-answer' + (a.tone ? ' ' + a.tone : '') + '"><span class="label">Answer</span><p class="answer">' + rich(a.head) + '</p>' +
        (a.lines && a.lines.length ? '<ul class="g-lines">' + a.lines.map(function (l) { return '<li>' + rich(l) + '</li>'; }).join('') + '</ul>' : '') +
        (r.later.length ? '<ol class="g-steps g-later"><span class="label">For an exact figure</span>' + r.later.map(function (row) { return guideStep(row, false); }).join('') + '</ol>' : '') +
        '<div class="actions">' + cards.map(function (id) { return '<button class="btn sm ghost" data-open-rule="' + esc(id) + '">Rule: ' + esc(RULES[id].q) + '</button>'; }).join('') +
        (a.calc && CALC_BY_ID[a.calc] ? calcLink('btn sm', a.calc) : '') +
        '<button class="btn sm" data-guide-copy data-main-copy>Copy answer</button>' + (typed ? '<button class="btn sm ghost" data-guide-reset>Start again</button>' : '') + '</div></div>';
      var srcs = [], ato = [], seen = {};
      cards.forEach(function (id) {
        (RULES[id].sources || []).forEach(function (s) { var k = s.doc + '|' + s.quote; if (!seen[k]) { seen[k] = 1; srcs.push(s); } });
        (RULES[id].ato || []).forEach(function (s) { var k = (s.url || s.doc) + '|' + s.quote; if (!seen[k]) { seen[k] = 1; ato.push(s); } });
      });
      html += sourcesHtml(srcs, ato);
    } else if (typed) html += '<div class="actions"><button class="btn sm ghost" data-guide-reset>Start again</button></div>';
    html += '<p class="meta g-note">' + (r.result ? 'Worked out from the rule cards above for the details given. ' : 'The Member, Joined DBD and Product boxes answer what they can. ') + 'Nothing typed here is saved or sent.</p>';
    return html + '</article>';
  }
  function guideText(g) {
    var r = guideRun(g);
    if (!r.result) return g.title;
    return g.title + '\n' + r.steps.map(function (row) {
      var s = row.step, v = s.kind === 'choice' ? s.options.filter(function (o) { return o.v === row.value; })[0].label : guideShown(s, row.value);
      return s.q + ' ' + v;
    }).join('\n') + '\nAnswer: ' + plain(r.result.head) + (r.result.lines || []).map(function (l) { return '\n- ' + plain(l); }).join('');
  }
  // A typed answer: ages and dates of birth go to the Member box, join dates to Joined DBD, so the rest of the
  // companion uses them too; amounts stay with the question.
  var guideTimer = null;
  function guideInput(el) {
    var id = el.closest('[data-guide]').getAttribute('data-guide'), k = el.getAttribute('data-guide-input'), kind = el.getAttribute('data-kind'), t = el.value.trim();
    var echo = el.nextElementSibling, ok = false, apply;
    if (!t) { ok = true; apply = function () { if (kind === 'age' || kind === 'dob') setMember('', 'guide'); else if (kind === 'date') setJoined('', 'guide'); else if (state.ga[id]) delete state.ga[id][k]; }; }
    else if (kind === 'age' || kind === 'dob') {
      var r = P.parseAgeOrDate(t);
      ok = r && (kind === 'dob' ? !!r.dob : (r.age != null || r.dob));
      if (ok) apply = function () { setMember(t, 'guide'); };
    } else if (kind === 'date') {
      var d = P.parseDate(t, 'past');
      ok = d && d < P.today() && d.getFullYear() >= 1950;
      if (ok) apply = function () { setJoined(t, 'guide'); };
    } else {
      var n = kind === 'money' ? P.parseMoney(t) : /^\d{1,3}$/.test(t) ? +t : null;
      ok = n != null;
      if (ok) apply = function () { (state.ga[id] = state.ga[id] || {})[k] = String(n); };
    }
    if (echo) { echo.textContent = ok ? '' : kind === 'money' ? 'Try 500000, $500,000 or 500k' : kind === 'number' ? 'A whole number' : 'Try ' + GUIDE_HINT[kind]; echo.classList.toggle('bad', !ok); }
    clearTimeout(guideTimer);
    if (!ok) return;
    guideTimer = setTimeout(function () {
      apply();
      renderWorkspace(true);
      var again = ws && ws.detail.querySelector('[data-guide-input="' + k + '"]');
      if (again) { again.focus(); var L = again.value.length; try { again.setSelectionRange(L, L); } catch (e) { /* not a text input */ } }
    }, 350);
  }

  var TYPE_TAB = { procedure: 'proc', rule: 'rule', form: 'form', timeframe: 'timeframe', explainer: 'explainer' };
  function itemOf(type, id) {
    return type === 'guide' ? GUIDES.byId[id] || null : type === 'procedure' ? PROCS[id] : type === 'rule' ? RULES[id] : type === 'form' ? FORMS[id] : type === 'timeframe' ? TIMEFRAMES[id] : type === 'explainer' ? EXPLAINERS[id] : null;
  }
  function titleOf(type, x) {
    return type === 'rule' ? x.q : type === 'timeframe' ? x.task : x.title;
  }
  // The one line under a result: enough to answer from the list without opening it.
  function subOf(type, x) {
    if (type === 'rule') return plain(x.a);
    if (type === 'guide') return guideSub(x);
    if (type === 'timeframe') { var due = dueDate(x); return x.timeframe + (due ? ' · from today: ' + shortDate(due) : ''); }
    if (type === 'form') return x.summary || '';
    if (type === 'procedure') return x.steps.length + ' steps · ' + x.when;
    if (type === 'explainer') { var s = x.standard.filter(function (b) { return typeof b === 'string'; })[0] || (x.standard[0] && x.standard[0].lead) || ''; return plain(s); }
    return '';
  }
  function key(type, id) { return type + ':' + id; }

  function hitHtml(type, x, selected) {
    return '<button class="hit' + (selected ? ' on' : '') + '" data-sel="' + esc(key(type, x.id)) + '" aria-current="' + selected + '">' +
      '<span class="hit-type t-' + type + '">' + TYPE_ONE[type] + '</span>' +
      '<span class="hit-title">' + esc(titleOf(type, x)) + '</span>' +
      '<span class="hit-sub">' + esc(subOf(type, x)) + '</span></button>';
  }

  // What the results rail lists right now: search results, or everything of the browsed type.
  // Who the results are ranked for: the Product menu (loading a member sets it to their pension), or with
  // "All products", every account type the loaded member has; and the age.
  var PRODUCT_NAME = { super: 'Accumulation', dbd: 'DBD', rp: 'Flexi Pension', ttr: 'TTR', bis: 'BIS' };
  function searchContext() {
    var products = state.product ? [state.product] : [];
    return { products: products, age: currentAge() };
  }
  function contextNote() {
    var c = searchContext(), bits = c.products.map(function (p) { return PRODUCT_NAME[p] || p; });
    if (c.age != null) bits.push('age ' + c.age);
    return bits.length ? '<div class="ranked-for" title="Cards for this member’s product and age are moved up; cards for other products and ages are moved down. Clear the member or product to see the general order."><span class="label">Ranked for</span> ' + esc(bits.join(' · ')) + '</div>' : '';
  }
  function railModel() {
    var tab = TABS.filter(function (t) { return t.id === state.tab; })[0] || TABS[0];
    if (state.q.trim()) {
      var ctx = searchContext();
      var res = engine.search(state.q, { product: state.showHidden ? '' : state.product, products: ctx.products, age: ctx.age, limit: 80 });
      var counts = {};
      res.results.forEach(function (r) { counts[r.type] = (counts[r.type] || 0) + 1; });
      var list = res.results.filter(function (r) { return !tab.types || tab.types.indexOf(r.type) >= 0; })
        .map(function (r) { return { type: r.type, id: r.item.id, item: r.item }; });
      // A question with a figure for an answer gets one guided result, first in the list.
      var g = state.tab === 'all' ? guideFor(state.q) : null;
      if (g) list.unshift({ type: 'guide', id: g.id, item: g });
      return { search: true, res: res, counts: counts, total: res.results.length + (g ? 1 : 0), list: list, groups: null };
    }
    var type = tab.types && tab.types[0];
    var source = { procedure: DATA.procedures, rule: DATA.rules.filter(function (r) { return !state.product || !r.products.length || r.products.indexOf(state.product) >= 0; }),
      form: DATA.forms, timeframe: DATA.timeframes, explainer: DATA.explainers }[type] || [];
    var groups = groupBy(source, type === 'form' ? 'group' : 'topic').map(function (g) {
      return [g[0], g[1].map(function (x) { return { type: type, id: x.id, item: x }; })];
    });
    return { search: false, list: [].concat.apply([], groups.map(function (g) { return g[1]; })), groups: groups };
  }

  function railHtml(m) {
    var html = '';
    if (m.search) {
      var res = m.res;
      html += '<div class="rail-head"><span class="label">' + m.total + ' match' + (m.total === 1 ? '' : 'es') + '</span>' +
        '<button class="link miss-link" data-miss aria-expanded="' + state.missOpen + '">Didn\'t find it?</button><div class="type-chips">' +
        '<button class="tchip" data-tab="all" aria-pressed="' + (state.tab === 'all') + '">All <span>' + m.total + '</span></button>' +
        ['procedure', 'rule', 'form', 'timeframe', 'explainer'].filter(function (t) { return m.counts[t]; }).map(function (t) {
          return '<button class="tchip" data-tab="' + TYPE_TAB[t] + '" aria-pressed="' + (state.tab === TYPE_TAB[t]) + '">' + TYPE_LABEL[t] + ' <span>' + m.counts[t] + '</span></button>';
        }).join('') + '</div></div>';
      html += contextNote();
      if (state.missOpen) {
        html += '<div class="miss-form"><label for="miss-wanted">What were you after? <span class="meta">(optional; no member details)</span></label>' +
          '<input id="miss-wanted" type="text" autocomplete="off" placeholder="e.g. the TPD claim form">' +
          '<div class="actions"><button class="btn sm solid" data-miss-save>Save</button><button class="btn sm ghost" data-miss>Cancel</button></div>' +
          '<p class="meta">Saved in this browser only, for improving search later.</p></div>';
      }
      if (res.corrections && res.corrections.length) {
        html += '<div class="fixes"><span class="label">Spelling</span>' + res.corrections.map(function (f) { return '<s>' + esc(f.from) + '</s> → <b>' + esc(f.to) + '</b>'; }).join(', ') + '</div>';
      }
      if (res.glossary.length) html += '<div class="gloss">' + res.glossary.map(function (g) { return '<span><b>' + esc(g.term) + '</b>' + esc(g.means) + '</span>'; }).join('') + '</div>';
      if (res.hidden) html += '<div class="notice">' + res.hidden + ' hidden by the product filter. <button class="link" data-show-hidden>Show</button></div>';
      if (!m.list.length && !(state.tab === 'all' && calcHits(state.q).length)) html += '<div class="empty"><p>Nothing matches “' + esc(state.q) + '”' + (state.tab !== 'all' ? ' here. <button class="link" data-tab="all">Search everything</button>' : '.') + '</p></div>';
      if (state.tab === 'all') html += calcHitsHtml(calcHits(state.q));
      html += '<div class="hits">' + m.list.map(function (r) { return hitHtml(r.type, r.item, state.sel && key(r.type, r.id) === key(state.sel.type, state.sel.id)); }).join('') + '</div>';
      html += pagesHtml(state.q, !m.list.length);
    } else {
      html += '<div class="rail-head"><span class="label">' + esc(TABS.filter(function (t) { return t.id === state.tab; })[0].label) + '</span><span class="count">' + m.list.length + '</span></div>';
      m.groups.forEach(function (g) {
        html += '<div class="hit-group"><span class="label">' + esc(g[0]) + '</span>' + g[1].map(function (r) {
          return hitHtml(r.type, r.item, state.sel && key(r.type, r.id) === key(state.sel.type, state.sel.id));
        }).join('') + '</div>';
      });
    }
    return html;
  }

  // ----- related: what sits alongside the selected item -----
  var RELATED_CAPS = { timeframe: 3, form: 3, procedure: 2, rule: 4, explainer: 3 };
  function relatedFor(type, x) {
    var out = { timeframe: [], form: [], procedure: [], rule: [], explainer: [] };
    function add(t, id) {
      if (!out[t] || (t === type && id === x.id) || !itemOf(t, id) || out[t].indexOf(id) >= 0) return;
      out[t].push(id);
    }
    // Direct links first: the ones the data says belong together.
    if (type === 'rule') {
      (x.see || []).forEach(function (id) { add('rule', id); });
      explainersIn(x.q + ' ' + x.a + ' ' + (x.detail || '')).forEach(function (id) { add('explainer', id); });
      DATA.procedures.forEach(function (p) { if (p.steps.some(function (s) { return s.rule === x.id; })) add('procedure', p.id); });
    }
    if (type === 'procedure') x.steps.forEach(function (s) { if (s.form) add('form', s.form); if (s.rule) add('rule', s.rule); });
    if (type === 'guide') { var gr = guideRun(x); ((gr.result && gr.result.cards) || []).forEach(function (id) { add('rule', id); }); }
    if (type === 'form') DATA.procedures.forEach(function (p) { if (p.steps.some(function (s) { return s.form === x.id; })) add('procedure', p.id); });
    if (type === 'explainer') (x.links || []).forEach(function (l) {
      if (l.proc) add('procedure', l.proc); if (l.rule) add('rule', l.rule); if (l.form) add('form', l.form); if (l.timeframe) add('timeframe', l.timeframe); if (l.explainer) add('explainer', l.explainer);
    });
    if (type === 'timeframe') explainersIn(x.task + ' ' + x.say).forEach(function (id) { add('explainer', id); });
    // Then whatever the search engine finds for the item's own title, up to a few of each type.
    var sc = searchContext();
    engine.search(titleOf(type, x), { product: state.product, products: sc.products, age: sc.age, limit: 40 }).results.forEach(function (r) {
      if (out[r.type] && out[r.type].length < RELATED_CAPS[r.type]) add(r.type, r.item.id);
    });
    Object.keys(out).forEach(function (t) { out[t] = out[t].slice(0, RELATED_CAPS[t] + 1); });
    return out;
  }
  function miniHtml(type, x) {
    var sub = type === 'timeframe' ? '<span class="mini-figure">' + esc(x.timeframe) + '</span>' :
      type === 'form' ? '<span class="mini-sub">' + (x.online ? 'Online' : '') + (x.online && x.pdf ? ' · ' : '') + (x.pdf ? 'PDF' : '') + (x.phone ? ' · Phone' : '') + '</span>' :
      type === 'rule' ? '<span class="mini-sub">' + esc(plain(x.a).slice(0, 90)) + (plain(x.a).length > 90 ? '…' : '') + '</span>' : '';
    return '<button class="mini" data-sel="' + esc(key(type, x.id)) + '"><span class="mini-title">' + esc(titleOf(type, x)) + '</span>' + sub + '</button>';
  }
  function sideHtml() {
    var html = '';
    if (state.sel && itemOf(state.sel.type, state.sel.id)) {
      var rel = relatedFor(state.sel.type, itemOf(state.sel.type, state.sel.id));
      var order = ['timeframe', 'form', 'procedure', 'explainer', 'rule'];
      var any = false;
      order.forEach(function (t) {
        if (!rel[t].length) return;
        any = true;
        html += '<section class="side-group"><span class="label">' + TYPE_LABEL[t] + '</span>' + rel[t].map(function (id) { return miniHtml(t, itemOf(t, id)); }).join('') + '</section>';
      });
      if (!any) html += '<p class="meta">Nothing else linked to this one.</p>';
      if (state.sel.type === 'rule' && RULES[state.sel.id].calc === 'drawdown' || state.sel.type === 'explainer' && (EXPLAINERS[state.sel.id].links || []).some(function (l) { return l.calc; })) {
        html = calcButton('btn solid wide', state.sel.type === 'rule' ? calcTypeOf(RULES[state.sel.id]) : '') + html;
      } else if (calcFor(state.sel.type, state.sel.id)) {
        html = calcLink('btn solid wide', calcFor(state.sel.type, state.sel.id)) + html;
      }
    }
    var recent = state.recent.filter(function (r) { return !state.sel || key(r.type, r.id) !== key(state.sel.type, state.sel.id); });
    if (recent.length) {
      html += '<section class="side-group this-call"><span class="label">Earlier in this call</span>' + recent.slice(0, 6).map(function (r) { return miniHtml(r.type, itemOf(r.type, r.id)); }).join('') + '</section>';
    }
    return callStartHtml(true) + '<span class="label side-title">Alongside</span>' + (html || '<p class="meta">Related timeframes, forms and checklists show here.</p>');
  }

  function detailHtml() {
    if (state.sel && state.sel.type === 'tool') return datesToolHtml();
    if (!state.sel) return '<div class="empty detail-empty"><p>' + (state.q.trim() ? 'No card matches. Try other words, or check the PDS text matches.' : 'Pick something from the list.') + '</p></div>';
    var x = itemOf(state.sel.type, state.sel.id);
    if (!x) return '';
    if (state.sel.type === 'procedure') return procedureView(x);
    var html = RENDER[state.sel.type](x);
    if (state.sel.type === 'timeframe' && x.calc) { state.calcPreset = x.id; html += datesToolHtml(); }
    return html;
  }

  var ws = null;
  function renderWorkspace(keepRailScroll) {
    var m = railModel();
    state.railList = m.list;
    if (!state.sel || (!state.pinned && !m.list.some(function (r) { return key(r.type, r.id) === key(state.sel.type, state.sel.id); }))) {
      state.sel = m.list.length ? { type: m.list[0].type, id: m.list[0].id } : (state.sel && state.sel.type === 'tool' ? state.sel : null);
    }
    var railScroll = ws && keepRailScroll ? ws.rail.scrollTop : 0;
    if (!ws || !main.contains(ws.root)) {
      setMain('<div class="ws"><aside class="rail" id="rail" aria-label="Results"></aside><section class="detail" id="detail" tabindex="-1" aria-label="Answer"></section><aside class="side" id="side" aria-label="Alongside"></aside></div>');
      ws = { root: main.querySelector('.ws'), rail: $('rail'), detail: $('detail'), side: $('side') };
    }
    ws.rail.innerHTML = railHtml(m);
    ws.rail.scrollTop = railScroll;
    renderDetail();
  }
  function renderDetail() {
    unmountFigures(); hidePop(true);
    ws.detail.innerHTML = detailHtml();
    mountFigures(ws.detail);
    // Screen readers hear which item is open, not the whole card on every arrow press.
    var sel = state.sel && state.sel.type !== 'tool' && itemOf(state.sel.type, state.sel.id);
    var live = $('sr-live');
    if (live) live.textContent = sel ? TYPE_ONE[state.sel.type] + ': ' + titleOf(state.sel.type, sel) : '';
    if ($('dt-from')) bindDates();
    ws.side.innerHTML = sideHtml();
    ws.rail.querySelectorAll('.hit').forEach(function (b) {
      var on = !!state.sel && b.getAttribute('data-sel') === key(state.sel.type, state.sel.id);
      b.classList.toggle('on', on); b.setAttribute('aria-current', String(on));
    });
  }
  function rememberInCall(sel) {
    if (!sel || sel.type === 'tool') return;
    state.recent = [sel].concat(state.recent.filter(function (r) { return key(r.type, r.id) !== key(sel.type, sel.id); })).slice(0, 8);
  }
  // Opens an item in the middle column without throwing away the search on the left.
  function openItem(type, id, opts) {
    if (!itemOf(type, id)) return;
    hidePop(true);
    state.sel = { type: type, id: id };
    state.pinned = true;
    rememberInCall(state.sel);
    if (state.tab === 'calc' || (!state.q.trim() && (state.tab === 'all' || state.tab !== TYPE_TAB[type]))) {
      state.tab = TYPE_TAB[type];
      renderTabs();
      renderWorkspace();
    } else if (ws && main.contains(ws.root)) {
      renderDetail();
    } else renderWorkspace();
    if (!opts || !opts.stay) scrollToDetail();
  }
  function scrollToDetail() {
    if (!ws) return;
    var r = ws.detail.getBoundingClientRect(), topH = document.querySelector('.top').offsetHeight;
    if (window.innerWidth < 900 || r.top < topH || r.top > window.innerHeight * 0.6) window.scrollTo({ top: window.scrollY + r.top - topH - 12, behavior: 'smooth' });
  }
  // Arrow keys in the search box move through the results.
  function moveSel(step) {
    var list = state.railList || [];
    if (!list.length) return;
    var i = state.sel ? list.findIndex(function (r) { return key(r.type, r.id) === key(state.sel.type, state.sel.id); }) : -1;
    var next = list[Math.max(0, Math.min(list.length - 1, i + step))];
    state.sel = { type: next.type, id: next.id }; state.pinned = false;
    renderDetail();
    var b = ws.rail.querySelector('.hit.on');
    if (b) b.scrollIntoView({ block: 'nearest' });
  }

  var TRY = ['ttr max', 'noi deadline', 'change my bank', 'how long withdrawal', 'perservation age', 'split with my wife'];
  var COMMON = ['noi', 'start-rp', 'pension-withdrawal', 'bdbn', 'split', 'change-payments'];
  function startHtml() {
    var recent = state.recent.length ? '<section class="start-block"><span class="label">Earlier in this call</span><div class="start-list">' +
      state.recent.slice(0, 6).map(function (r) { return miniHtml(r.type, itemOf(r.type, r.id)); }).join('') + '</div></section>' : '';
    return '<section class="start">' +
      callStartHtml() + '<h1>What did the member ask?</h1>' +
      '<p>Type it in their words, in the box above. Results show on the left, the answer in the middle, and related timeframes, forms and checklists on the right.</p>' +
      '<p class="keys"><kbd>↑</kbd> <kbd>↓</kbd> move through results · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> copy the answer · <kbd>Shift</kbd>+<kbd>Enter</kbd> jump into the answer · <kbd>/</kbd> back to the search box</p>' +
      '<div class="try"><span class="label">For example</span>' + TRY.map(function (t) { return '<button class="chip" data-q="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' +
      recent +
      '<section class="start-block"><span class="label">Common tasks</span><div class="start-grid">' + COMMON.filter(function (id) { return PROCS[id]; }).map(function (id) {
        return '<button class="start-task" data-open-proc="' + id + '"><span class="hit-type t-procedure">Checklist</span><b>' + esc(PROCS[id].title) + '</b></button>';
      }).join('') + '</div></section>' +
      '<section class="start-block"><span class="label">Tools</span><div class="start-grid">' +
      CALCS.map(function (c) { return '<button class="start-task" data-goto-calc="' + c.id + '"><span class="hit-type">Calculator · ' + esc(c.group) + '</span><b>' + esc(c.title) + '</b></button>'; }).join('') +
      '<button class="start-task" data-tab="explainer"><span class="hit-type t-explainer">Explainers</span><b>' + DATA.explainers.length + ' concepts, explained three ways</b></button>' +
      '</div></section></section>';
  }

  function renderBrowse() {
    ws = null;
    setMain(startHtml());
  }

  // ----- popover for hover-over terms -----
  var pop = null, popHandles = [], popTarget = null, showTimer = 0, hideTimer = 0;
  function popEl() {
    if (!pop) { pop = document.createElement('div'); pop.className = 'pop'; pop.setAttribute('role', 'dialog'); pop.hidden = true; document.body.appendChild(pop); }
    return pop;
  }
  function showPop(target) {
    clearTimeout(hideTimer);
    if (popTarget === target && !popEl().hidden) return;
    unmountFigures(popHandles);
    popTarget = target;
    var p = popEl(), id = target.getAttribute('data-explainer'), acr = target.getAttribute('data-acronym'), asm = target.getAttribute('data-assumption');
    if (asm && ASSUMPTIONS[asm]) {
      var a = ASSUMPTIONS[asm];
      p.innerHTML = '<span class="label assume-label">Assumption</span><h4>' + esc(a.title) + '</h4>' +
        '<p class="script">' + esc(a.assumed) + '</p>' +
        '<div class="pop-row"><span class="label">What the PDS says</span><p>' + esc(a.pds) + '</p></div>' +
        '<div class="pop-row"><span class="label">To be sure</span><p>' + esc(a.check) + '</p></div>' +
        '<div class="actions"><button class="btn ghost" data-show-assumptions>All assumptions →</button></div>';
      p.setAttribute('aria-label', 'Assumption: ' + a.title);
      p.classList.remove('wide'); p.hidden = false;
      var ar = target.getBoundingClientRect(), aw = p.offsetWidth, ah = p.offsetHeight;
      p.style.left = Math.max(8, Math.min(ar.left, window.innerWidth - aw - 8)) + 'px';
      p.style.top = (ar.bottom + 8 + ah > window.innerHeight - 8 ? Math.max(8, ar.top - ah - 8) : ar.bottom + 8) + 'px';
      return;
    }
    if (id && EXPLAINERS[id]) {
      var e = EXPLAINERS[id];
      p.innerHTML = '<span class="label">' + esc(e.topic) + ' · explainer</span><h4>' + esc(e.title) + '</h4>' + figureSlot(id) + versionsHtml('data-pop-version') +
        chainsHtml(e) + linksHtml(e) +
        '<div class="actions"><button class="btn" data-copy-script>Copy</button><button class="btn ghost" data-open-explainer="' + id + '">Open explainer →</button></div>';
      p.setAttribute('aria-label', e.title);
    } else if (acr) {
      p.innerHTML = '<span class="label">Acronym</span><h4>' + esc(acr) + '</h4><p class="script">' + esc(ACRONYMS[acr]) + '</p>';
      p.setAttribute('aria-label', acr);
    } else return;
    p.classList.toggle('wide', !!(id && FIGURE_FOR[id]));
    p.hidden = false;
    mountFigures(p, popHandles);
    var r = target.getBoundingClientRect(), pw = p.offsetWidth, ph = p.offsetHeight;
    var left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
    var top = r.bottom + 8;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8);
    p.style.left = left + 'px';
    p.style.top = top + 'px';
  }
  function hidePop(now) {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    var go = function () { if (pop) pop.hidden = true; unmountFigures(popHandles); popTarget = null; };
    if (now === true) go(); else hideTimer = setTimeout(go, 220);
  }
  var TERM_SEL = '[data-explainer], [data-acronym], [data-assumption]';
  document.addEventListener('mouseover', function (e) {
    if (pop && pop.contains(e.target)) { clearTimeout(hideTimer); return; }
    var t = e.target.closest && e.target.closest(TERM_SEL);
    if (!t) return;
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    showTimer = setTimeout(function () { showPop(t); }, 160);
  });
  document.addEventListener('mouseout', function (e) {
    var to = e.relatedTarget;
    if (to && ((pop && pop.contains(to)) || (popTarget && popTarget.contains(to)))) return;
    if (e.target.closest && (e.target.closest(TERM_SEL) || (pop && pop.contains(e.target)))) { clearTimeout(showTimer); hidePop(); }
  });
  document.addEventListener('focusin', function (e) {
    var t = e.target.closest && e.target.closest(TERM_SEL);
    if (t && !t.hasAttribute('data-open-explainer')) showPop(t);
    else if (pop && !pop.hidden && !pop.contains(e.target)) hidePop();
  });
  window.addEventListener('scroll', function () { if (pop && !pop.hidden) hidePop(true); }, { passive: true });

  // ----- calculators -----
  var P = CompanionParse;
  var DD_TYPES = ['Retirement Phase', 'TTR', 'Beneficiary (BIS)'];
  var DD_FREQS = ['Fortnightly', 'Monthly', 'Quarterly', 'Half-yearly', 'Annual'];
  var UNITS = [['business_days', 'Business days'], ['days', 'Days'], ['months', 'Months'], ['years', 'Years']];
  // Type and frequency start fresh on every launch and every new call; `touched` is what the consultant typed or picked.
  var DD_DEFAULTS = { type: 'Retirement Phase', freq: 'Monthly' };
  state.dd = { start: '', bal: '', anchor: '', chosen: '', n: '', type: DD_DEFAULTS.type, freq: DD_DEFAULTS.freq, touched: {} };
  state.dt = { from: '', n: '5', unit: 'business_days' };
  function resetCalc() {
    state.dd = { start: '', bal: '', anchor: '', chosen: '', n: '', type: DD_DEFAULTS.type, freq: DD_DEFAULTS.freq, touched: {} };
  }
  function dmy(d) { return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear(); }

  function echoHtml(id) { return '<span class="echo" id="' + id + '-echo"></span>'; }
  function setEcho(id, text, bad) {
    var el = $(id + '-echo');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('bad', !!bad);
  }
  function echoDate(id, text) {
    if (!String(text).trim()) return setEcho(id, '');
    var d = P.parseDate(text, 'any');
    setEcho(id, d ? fmtDate(d) : 'Not a date I recognise. Try 1/10/2026 or 1 Oct 2026', !d);
  }
  function echoMoney(id, text) {
    if (!String(text).trim()) return setEcho(id, '');
    var n = P.parseMoney(text);
    setEcho(id, n != null ? money(n) : 'Not an amount. Try 500000, $500,000 or 500k', n == null);
  }
  // The header shows just the age for a date of birth (the box already shows a typed age); the calculator says more.
  function memberEchoShort() {
    if (!state.memberText.trim()) return '';
    if (state.dob) return 'age ' + currentAge();
    if (state.age != null) return '';
    return state.memberError || 'Type an age (67) or a date of birth (14/5/1959)';
  }
  function memberEcho() {
    var t = state.memberText;
    if (!t.trim()) return '';
    if (state.dob) return 'Born ' + P.fmt(CompanionDates.parse(state.dob)) + ', age ' + currentAge();
    if (state.age != null) return 'Age ' + state.age;
    if (state.memberError) return state.memberError;
    return 'Type an age (67) or a date of birth (14/5/1959)';
  }
  function setMember(text, from) {
    state.memberText = text;
    var r = P.parseAgeOrDate(text);
    state.dob = r && r.dob ? P.iso(r.dob) : null;
    state.age = r && r.age != null ? r.age : null;
    state.memberError = r && r.error ? r.error : null;
    var bad = text.trim() && state.dob == null && state.age == null;
    if (from !== 'member') $('member').value = text;
    if (from !== 'dd-member' && $('dd-member')) $('dd-member').value = text;
    setEcho('member', memberEchoShort(), bad);
    setEcho('dd-member', memberEcho(), bad);
  }

  // ----- DBD join date -----
  // Many DBD rules turn on the date the member joined: the indexed pension (before July 1998; Division A before 1990),
  // the extra for service before 2002, NTC grandfathering (before 12 May 2009), the two-part formula (before 2015),
  // the switch to Accumulation 2 (first 24 months) and rejoining (from 1 November 2021). The date fills the DBD
  // calculators' blanks.
  function joinedFacts(j) {
    var f = [], n = Math.floor(yearsFrom(j)), d = CompanionDates.parse(j);
    f.push(n + (n === 1 ? ' year' : ' years') + ' since joining');
    if (j < '1990-01-01') f.push('indexed pension: Division A or B'); else if (j < '1998-07-01') f.push('indexed pension (Division B)');
    if (j < '2002-01-01') f.push('extra for service before 2002');
    if (j < '2009-05-12') f.push('NTCs can be grandfathered');
    if (j < '2015-01-01') f.push('two salaries (before and from 2015)');
    var w = new Date(d.getFullYear(), d.getMonth() + 24, d.getDate());
    if (w > P.today()) f.push('can switch to Accumulation 2 until ' + P.fmt(w));
    if (j >= '2021-11-01') f.push('can’t rejoin after moving to an accumulation account');
    return f.join(' · ');
  }
  // Always shown next to Member, so it's there whenever a DBD member calls.
  function showJoined() { $('joined-wrap').hidden = false; }
  function setJoined(text, from) {
    var was = state.joined, t = String(text || ''), d = t.trim() ? P.parseDate(t, 'past') : null;
    state.joinedText = t;
    state.joined = d && d < P.today() && d.getFullYear() >= 1950 ? P.iso(d) : null;
    if (from !== 'joined') $('joined').value = t;
    var bad = !!t.trim() && !state.joined;
    setEcho('joined', bad ? 'Not a past date I recognise. Try 3/3/1996 or 3 Mar 1996' : state.joined ? joinedFacts(state.joined) : '', bad);
    $('joined-timeline').innerHTML = state.joined ? joinTimelineSvg(state.joined, 'mini') : '';
    // In the DBD calculators, values filled automatically (and not changed since) give way to the new date's.
    if (state.joined !== was) Object.keys(state.joinFill).filter(function (id) { return JOIN_FILL[id]; }).forEach(function (id) {
      var v = state.cf[id] || {}, filled = state.joinFill[id];
      Object.keys(filled).forEach(function (k) { if (v[k] === filled[k]) delete v[k]; });
      state.joinFill[id] = {};
    });
    showJoined();
  }
  // The dates that decide DBD rules, for the join-date timeline. 'before': applies to members who joined before
  // the date; 'from': to those who joined on or after it.
  var JOIN_MARKS = [
    { d: '1990-01-01', y: '1990', on: 'before', what: 'Before 1 January 1990: a Division A or B indexed pension.', card: 'dbip-division' },
    { d: '1998-07-01', y: '1998', on: 'before', what: 'Before 1 July 1998, and stayed: the Defined Benefit Indexed Pension.', card: 'dbip-what' },
    { d: '2002-01-01', y: '2002', on: 'before', what: 'Before 1 January 2002: an extra amount for service before then.', card: 'dbd-pre-2002' },
    { d: '2009-05-12', y: '2009', on: 'before', what: 'Before 12 May 2009: notional taxed contributions can be grandfathered.', card: 'dbd-ntc' },
    { d: '2015-01-01', y: '2015', on: 'before', what: 'Before 1 January 2015: service before then uses the three-year Benefit Salary.', card: 'dbd-pre-2015' },
    { d: '2021-11-01', y: '2021', on: 'from', what: 'From 1 November 2021: can’t rejoin in a new DBD eligible role after moving to an accumulation account.', card: 'dbd-eligibility' }
  ];
  function joinApplies(mk, j) { return mk.on === 'before' ? j < mk.d : j >= mk.d; }
  // An SVG timeline of the marks, with the join date (and the Accumulation 2 window while it's open) when known.
  function joinTimelineSvg(j, compact) {
    // 'mini' is the header's one-line version: no year labels or join label (hover a mark for what it means).
    var mini = compact === 'mini', W = mini ? 200 : compact ? 440 : 560, H = mini ? 22 : compact ? 50 : 58, pad = mini ? 6 : 16, yA = mini ? 11 : compact ? 26 : 32;
    var now = P.today(), t = function (iso) { return CompanionDates.parse(iso).getTime(); };
    var y0 = Math.min(1985, j ? +j.slice(0, 4) - 1 : 1985), t0 = new Date(y0, 0, 1).getTime(), t1 = new Date(now.getFullYear() + 1, 6, 1).getTime();
    var x = function (ms) { return Math.round((pad + (ms - t0) / (t1 - t0) * (W - 2 * pad)) * 10) / 10; };
    var out = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(joinTimelineLabel(j)) + '">';
    out += '<line class="jt-axis" x1="' + pad + '" y1="' + yA + '" x2="' + (W - pad) + '" y2="' + yA + '"/>';
    if (j) {
      var d = CompanionDates.parse(j), w = new Date(d.getFullYear(), d.getMonth() + 24, d.getDate());
      if (w > now) out += '<rect class="jt-band" x="' + x(d.getTime()) + '" y="' + (yA - 4) + '" width="' + Math.max(2, x(w.getTime()) - x(d.getTime())) + '" height="8" rx="4"><title>Accumulation 2 switch open until ' + esc(P.fmt(w)) + '</title></rect>';
    }
    JOIN_MARKS.forEach(function (mk) {
      var cls = j ? (joinApplies(mk, j) ? ' jt-on' : ' jt-off') : '', mx = x(t(mk.d));
      out += '<g class="jt-mark' + cls + '"><title>' + esc(mk.what) + '</title><line x1="' + mx + '" y1="' + (yA - 6) + '" x2="' + mx + '" y2="' + (yA + 6) + '"/><circle cx="' + mx + '" cy="' + yA + '" r="4"/>' +
        (mini ? '' : '<text x="' + mx + '" y="' + (yA + 19) + '" text-anchor="middle">' + mk.y + '</text>') + '</g>';
    });
    var tx = x(now.getTime());
    out += '<g class="jt-today"><line x1="' + tx + '" y1="' + (yA - 8) + '" x2="' + tx + '" y2="' + (yA + 8) + '"/></g>';
    if (j) {
      var jx = x(t(j)), label = 'Joined ' + P.fmt(CompanionDates.parse(j)), anchor = jx > W - 120 ? 'end' : jx < 120 ? 'start' : 'middle';
      out += mini ? '<g class="jt-me"><title>' + esc(label) + '</title><line x1="' + jx + '" y1="' + (yA - 9) + '" x2="' + jx + '" y2="' + (yA + 9) + '"/></g>'
        : '<g class="jt-me"><line x1="' + jx + '" y1="' + (yA - 12) + '" x2="' + jx + '" y2="' + (yA + 6) + '"/><path d="M' + (jx - 4) + ' ' + (yA - 14) + 'h8l-4 5z"/>' +
        '<text x="' + jx + '" y="' + (yA - 17) + '" text-anchor="' + anchor + '">' + esc(label) + '</text></g>';
    }
    return out + '</svg>';
  }
  function joinTimelineLabel(j) {
    if (!j) return 'DBD dates that decide which rules apply: ' + JOIN_MARKS.map(function (mk) { return mk.what; }).join(' ');
    return 'Joined the DBD ' + P.fmt(CompanionDates.parse(j)) + '. Applies: ' + (JOIN_MARKS.filter(function (mk) { return joinApplies(mk, j); }).map(function (mk) { return mk.what; }).join(' ') || 'none of the dated rules.');
  }
  // The full timeline on DBD rule cards and explainers that depend on the join date, with what applies.
  var TIMELINE_FOR = { 'dbd-pre-2015': 1, 'dbd-pre-2002': 1, 'dbd-ntc': 1, 'dbip-what': 1, 'dbip-division': 1, 'dbd-indexed-pension': 1, 'dbd-switch-acc2': 1, 'dbd-eligibility': 1, 'defined-benefit': 1, 'indexed-pension': 1 };
  function timelineSlot(id) {
    if (!TIMELINE_FOR[id]) return '';
    var j = state.joined;
    var rows = JOIN_MARKS.map(function (mk) {
      var yes = j && joinApplies(mk, j);
      return '<li class="' + (j && !yes ? 'jt-dim' : '') + '"><span class="' + (yes ? 'jt-yes' : 'jt-no') + '">' + (j ? (yes ? '✓' : '–') : '') + '</span><span>' + esc(mk.what) + '</span>' +
        (mk.card !== id && RULES[mk.card] ? '<button class="link" type="button" data-sel="rule:' + mk.card + '">Open</button>' : '<span></span>') + '</li>';
    });
    if (j) {
      var d = CompanionDates.parse(j), w = new Date(d.getFullYear(), d.getMonth() + 24, d.getDate());
      if (w > P.today()) rows.push('<li><span class="jt-yes">✓</span><span>First 24 months: can switch to Accumulation 2 until ' + esc(P.fmt(w)) + '.</span>' + (id !== 'dbd-switch-acc2' ? '<button class="link" type="button" data-sel="rule:dbd-switch-acc2">Open</button>' : '<span></span>') + '</li>');
    }
    return '<div class="jt jt-full"><span class="label">Dates that decide the rules</span>' + joinTimelineSvg(j, false) +
      (j ? '' : '<p class="meta">Enter the date they joined in <b>Joined DBD</b> at the top to mark which apply.</p>') +
      '<ul class="jt-list">' + rows.join('') + '</ul></div>';
  }
  function dbdYears(j) { return { service: yearsFrom(j), preYears: j < '2015-01-01' ? yearsFrom(j, '2015-01-01') : null, pre2002: j < '2002-01-01' ? yearsFrom(j, '2002-01-01') : null }; }
  var JOIN_FILL = {
    dbd: dbdYears, dbdfuture: dbdYears,
    dbdreduce: function (j) { return { service: yearsFrom(j) }; },
    ntc: function (j) { return { joined: j < '1990-01-01' ? 'a' : j < '1998-07-01' ? 'b' : j < '2009-05-12' ? 'c' : 'd' }; },
    dbip: function (j) {
      if (j >= '1998-07-01') return { joined: null, pre: null, post: null, pre2000: null };
      var age = currentAge();
      return { joined: j < '1990-01-01' ? 'a' : 'b', pre: yearsFrom(j, '2015-01-01'), pre2000: j < '2000-12-01' ? yearsFrom(j, '2000-12-01') : null, post: age != null ? yearsFrom('2015-01-01') + Math.max(0, 65 - age) : null };
    },
    dbdvs: function (j) { var age = currentAge(); return age != null ? { joinAge: Math.max(15, Math.round(age - yearsFrom(j))) } : {}; }
  };

  function syncCalcFields() {
    ['start', 'bal', 'anchor', 'chosen', 'n'].forEach(function (k) { var el = $('dd-' + k); if (el && el !== document.activeElement) el.value = state.dd[k]; });
    setSeg('type', state.dd.type);
    setSeg('freq', state.dd.freq);
    echoDrawdown();
    runDrawdown();
  }

  function seg(name, values, current) {
    return '<div class="seg" role="group">' + values.map(function (v) {
      var val = Array.isArray(v) ? v[0] : v, lab = Array.isArray(v) ? v[1] : v;
      return '<button type="button" data-seg="' + name + '" data-val="' + esc(val) + '" aria-pressed="' + (val === current) + '">' + esc(lab) + '</button>';
    }).join('') + '</div>';
  }
  function field(id, label, inner) { return '<label for="' + id + '">' + label + '</label><div class="cell">' + inner + '</div>'; }
  function textInput(id, value, placeholder, mode) {
    return '<input id="' + id + '" type="text" autocomplete="off" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '"' + (mode ? ' inputmode="' + mode + '"' : '') + '>' + echoHtml(id);
  }

  function renderDrawdown(body) {
    var dd = state.dd;
    if (!dd.start) dd.start = dmy(P.today());
    var fortnightly = dd.freq === 'Fortnightly';
    body.innerHTML = '<div class="calc-layout">' +
      '<section class="card" id="calc-drawdown"><span class="label">Flexi Pension</span><h3>Minimum and maximum payments</h3>' +
      '<p class="detail">Same arithmetic as the Excel workbook. Type values the way you see them; each field shows what it understood.</p>' +
      '<div class="quick"><label for="dd-quick">Quick entry</label>' +
      '<input id="dd-quick" type="text" autocomplete="off" placeholder="e.g. 14/5/1959 500k 1/10/2026 TTR fortnightly">' + echoHtml('dd-quick') + '</div>' +
      '<div class="form-grid">' +
      field('dd-member', 'Age or date of birth', textInput('dd-member', state.memberText, '67 or 14/5/1959')) +
      field('dd-start', 'Pension start date', textInput('dd-start', dd.start, '1/10/2026 or 1 Oct') +
        '<div class="presets"><button type="button" class="btn sm" data-start="today">Today</button><button type="button" class="btn sm" data-start="next-month">1st of next month</button><button type="button" class="btn sm" data-start="july">Next 1 July</button></div>') +
      field('dd-bal', 'Opening balance', textInput('dd-bal', dd.bal, '500000, $500,000 or 500k', 'decimal') + sliderHtml('dd.bal', 'dd-bal', dd.bal, true)) +
      '<span class="label">Type</span><div class="cell">' + seg('type', DD_TYPES, dd.type) + '</div>' +
      '<span class="label">Frequency</span><div class="cell">' + seg('freq', DD_FREQS, dd.freq) + '</div>' +
      '<label for="dd-anchor" class="anchor-row"' + (fortnightly ? '' : ' hidden') + '>Any fortnightly payment date</label><div class="cell anchor-row"' + (fortnightly ? '' : ' hidden') + '>' +
        textInput('dd-anchor', dd.anchor, 'optional, e.g. 13/11/2026') +
        '<span class="field-help">Fortnightly payments go out every second Friday. One past payment date from the account history tells the calculator which Fridays, so it can count exactly. ' + assumeSpan('fortnightly', 'Leave it blank to estimate one payment every 14 days') + '.</span></div>' +
      field('dd-chosen', 'Chosen annual amount', textInput('dd-chosen', dd.chosen, 'optional', 'decimal') + sliderHtml('dd.chosen', 'dd-chosen', dd.chosen, true)) +
      field('dd-n', 'Payments left', textInput('dd-n', dd.n, 'optional: overrides the count', 'numeric')) +
      '</div><div class="actions"><button type="button" class="btn ghost" data-clear-calc>Clear calculator</button></div></section>' +
      '<section class="card results-card"><span class="label">Result</span><div class="results" id="dd-out"></div></section></div>';

    $('dd-quick').addEventListener('input', quickEntry);
    $('dd-member').addEventListener('input', function () { setMember(this.value, 'dd-member'); runDrawdown(); });
    ['start', 'bal', 'anchor', 'chosen', 'n'].forEach(function (k) {
      $('dd-' + k).addEventListener('input', function () { state.dd[k] = this.value; state.dd.touched[k] = true; echoDrawdown(); scheduleRun(runDrawdown); });
    });
    bindSlider('dd-bal', true);
    bindSlider('dd-chosen', true);
    setMember(state.memberText, 'render');
    echoDrawdown();
    runDrawdown();
  }


  // ----- calculators section -----
  // Drawdown and dates are the original two; the rest are worked from rates.json by calcs.js.
  var CALCS = [
    { id: 'drawdown', group: 'Pension', title: 'Minimum and maximum pension payments', words: 'minimum maximum pension payment payments drawdown flexi ttr bis retirement phase income annual' },
    { id: 'caps', group: 'Contributions', title: 'Contribution caps', words: 'concessional non-concessional contribution contributions cap caps salary sacrifice sg super guarantee excess' },
    { id: 'carry', group: 'Contributions', title: 'Carry-forward: unused concessional cap', words: 'carry forward unused concessional cap catch up' },
    { id: 'bringfwd', group: 'Contributions', title: 'Bring-forward: after-tax cap over three years', words: 'bring forward non-concessional after-tax cap three years tsb total super balance' },
    { id: 'topups', group: 'Contributions', title: 'Co-contribution and LISTO', words: 'co-contribution government listo low income' },
    { id: 'spouse', group: 'Contributions', title: 'Spouse contribution tax offset', words: 'spouse contribution tax offset' },
    { id: 'div293', group: 'Contributions', title: 'Division 293 tax', words: 'division div 293 high income tax' },
    { id: 'cover', group: 'Insurance', title: 'Death and TPD cover by age', words: 'death tpd total permanent disablement insurance cover units age premium' },
    { id: 'ip', group: 'Insurance', title: 'Income Protection cover by age', words: 'income protection insurance cover' },
    { id: 'deathtax', group: 'Death benefits', title: 'Death benefit tax by beneficiary', words: 'death benefit tax beneficiary dependant non-dependant taxable component' },
    { id: 'dbd', group: 'DBD', title: 'DBD defined benefit and inbuilt benefits', words: 'dbd defined benefit formula lump sum factor lsf benefit salary benefit service asf acf average service fraction contribution factor inbuilt death disablement resignation' },
    { id: 'dbdreduce', group: 'DBD', title: 'Reduction factor: disablement lump sum, split or hardship', words: 'dbd reduction factor disablement lump sum partial withdrawal split family law hardship' },
    { id: 'ntc', group: 'DBD', title: 'Notional taxed contributions and the cap', words: 'dbd notional taxed contributions ntc concessional cap excess' },
    { id: 'tcover', group: 'DBD', title: 'Transitioned cover on leaving the DBD', words: 'dbd transitioned cover leaving inbuilt' },
    { id: 'dbdfuture', group: 'DBD', title: 'Future defined benefit: keep working, defer, or work differently', words: 'dbd fbe future benefit estimate projection keep working defer deferral deferred part time salary cut reduce change employer' },
    { id: 'dbdvs', group: 'DBD', title: 'DBD and Accumulation 2: break-even return', words: 'dbd accumulation acc2 switch transfer break even return compare' },
    { id: 'dbdadded', group: 'DBD', title: 'Additional service bought before July 1998', words: 'dbd additional service bought purchase 1998' },
    { id: 'dbip', group: 'DBD', title: 'Defined Benefit Indexed Pension by start age', words: 'dbd dbip defined benefit indexed pension lifetime start age' },
    { id: 'dbsurvive', group: 'DBD', title: 'Indexed pension after death: spouse and children', words: 'dbd dbip indexed pension death spouse reversionary children' },
    { id: 'dbpension', group: 'DBD', title: 'Lifetime pension and the transfer balance cap', words: 'dbd dbip lifetime pension transfer balance cap tbc special value' },
    { id: 'dates', group: 'Dates', title: 'When is it due? Dates and business days', words: 'date dates business days due when deadline timeframe' }
  ];
  var CALC_BY_ID = {};
  CALCS.forEach(function (c) { CALC_BY_ID[c.id] = c; });
  // Which calculator goes with which card.
  var CALC_FOR = {
    rule: { 'cc-cap': 'caps', 'cc-excess': 'caps', 'carry-forward': 'carry', 'ncc-cap': 'caps', 'ncc-excess': 'caps', 'bring-forward': 'bringfwd', 'salary-sacrifice': 'caps', 'sg-rate': 'caps',
      'co-contribution': 'topups', listo: 'topups', 'spouse-offset': 'spouse', div293: 'div293',
      'unit-value': 'cover', 'cover-types': 'cover', 'fixed-cover': 'cover', 'default-cover': 'cover', 'ip-cover': 'ip',
      'death-tax-lump': 'deathtax', 'death-tax-pension': 'deathtax', 'dependant-tax': 'deathtax',
      'dbd-formula': 'dbd', 'dbd-lsf': 'dbd', 'dbd-reduce-effects': 'dbd', 'dbd-member-contributions': 'dbd', 'dbd-inbuilt': 'dbd', 'dbd-ti': 'dbd',
      'dbd-disablement': 'dbdreduce', 'dbd-disablement-lump': 'dbdreduce', 'dbd-partial-withdrawal': 'dbdreduce', 'dbd-pre-2015': 'dbd', 'dbd-continued': 'dbd', 'dbd-indexed-pension': 'dbip', 'dbd-death': 'dbd', 'dbd-salary-changes': 'dbdfuture', 'dbd-salary-options': 'dbdfuture', 'dbd-defer': 'dbdfuture', 'dbd-defer-growth': 'dbdfuture', 'dbd-change-employer': 'dbdfuture', 'dbd-pre-2002': 'dbd', 'dbd-additional-service': 'dbdadded', 'dbd-suits': 'dbdvs', 'dbd-switch-acc2': 'dbdvs', 'dbd-cap-options': 'ntc', 'dbd-wehi': 'ntc',
      'dbd-transitioned-cover': 'tcover', 'tc-acc1': 'tcover', 'tc-acc2': 'tcover', 'tc-amount': 'tcover', 'tc-cost': 'tcover', 'tc-exclusion': 'tcover', 'tc-vs-inbuilt': 'tcover',
      'dbip-what': 'dbip', 'dbip-part': 'dbip', 'dbip-division': 'dbip', 'dbip-start-date': 'dbip', 'dbip-spouse': 'dbsurvive', 'dbip-child': 'dbsurvive', 'dbip-tax': 'dbpension', 'dbd-ntc': 'ntc', 'dbd-excess': 'ntc', 'dbd-div293': 'div293', 'dbd-lifetime-pension': 'dbpension' },
    explainer: { 'carry-forward': 'carry', 'bring-forward': 'bringfwd', 'concessional-vs-non': 'caps', 'unitised-cover': 'cover', 'tax-components': 'deathtax',
      'defined-benefit': 'dbd', 'inbuilt-benefits': 'dbd', 'notional-taxed': 'ntc', 'transitioned-cover': 'tcover', 'indexed-pension': 'dbip', 'deferred-benefit': 'dbdfuture' }
  };
  // Calculators a search matches. They aren't cards, so they're listed above the results rather than in them.
  // "calculator", "calc" or "work out" in the question lists more of them; otherwise every other word has to match.
  var CALC_INTENT = /^(calculators?|calcs?|calculate|calculation|calculations|calculating|calculater|calcualtor|tool|tools|estimate|work|figure)$/;
  var CALC_SKIP = /^(the|a|an|of|for|and|to|my|i|me|what|whats|is|how|much|can|do|does|will|on|in|with|by|out|it|be|would|get|their|his|her)$/;
  function calcWords(t) { return String(t).toLowerCase().replace(/[’']s\b/g, '').match(/[a-z0-9]+/g) || []; }
  function calcHits(q) {
    var raw = calcWords(q), fixed = calcWords(engine.correctQuery(q).text);
    var intent = raw.some(function (w) { return CALC_INTENT.test(w); }) || fixed.some(function (w) { return CALC_INTENT.test(w); });
    var hay = CALCS.map(function (c) { return { c: c, title: calcWords(c.title), all: calcWords(c.title + ' ' + c.group + ' ' + (c.words || '')) }; });
    function hit(list, w) { return list.some(function (h) { return h === w || (w.length >= 3 && h.indexOf(w) === 0) || (h.length >= 4 && w.indexOf(h) === 0); }); }
    // A typed word that matches some calculator is kept as typed; otherwise its spelling-corrected form is used.
    var words = raw.map(function (w, i) {
      if (CALC_INTENT.test(w) || CALC_SKIP.test(w) || hay.some(function (h) { return hit(h.all, w); }) || raw.length !== fixed.length) return w;
      return fixed[i];
    }).filter(function (w) { return !CALC_INTENT.test(w) && !CALC_SKIP.test(w); });
    if (!words.length) return intent ? CALCS.slice(0, 6) : [];
    return hay.map(function (h, i) {
      var all = words.every(function (w) { return hit(h.all, w); });
      // A word in the title counts for more, unless it's only the group's name (every DBD calculator says DBD).
      var g = h.c.group.toLowerCase();
      return { c: h.c, ok: all, score: words.filter(function (w) { return w !== g && hit(h.title, w); }).length * 10 - i / 100 };
    }).filter(function (x) { return x.ok; }).sort(function (a, b) { return b.score - a.score; })
      .slice(0, intent ? 8 : 3).map(function (x) { return x.c; });
  }
  function calcHitsHtml(list) {
    if (!list.length) return '';
    return '<div class="calc-hits"><span class="label">Calculators</span>' + list.map(function (c) {
      return '<button class="hit calc-hit" data-goto-calc="' + esc(c.id) + '"><span class="hit-type t-calc">' + esc(c.group) + '</span><span class="hit-title">' + esc(c.title) + ' →</span></button>';
    }).join('') + '<button class="link calc-all" data-tab="calc">All calculators</button></div>';
  }
  function calcFor(type, id) { return (CALC_FOR[type] || {})[id] || null; }
  function calcLink(cls, id) { return '<button class="' + cls + '" data-goto-calc="' + id + '">Calculator: ' + esc(CALC_BY_ID[id].title) + ' →</button>'; }

  function moneyOrNull(v) { var n = P.parseMoney(v); return n == null ? null : n; }
  function rateEntry(id) { return DATA.rates.rates.filter(function (x) { return x.id === id; })[0] || DATA.rates.tables[id]; }
  function calcSources(ids) {
    var entries = ids.map(rateEntry).filter(Boolean);
    var all = entries.map(function (x) { return { doc: x.doc, quote: x.quote, page: x.page }; });
    // The ATO line that confirms a figure, once per quote (two rates can share one).
    var confirm = [], seenQ = {};
    entries.forEach(function (x) { (x.ato || []).forEach(function (s) { if (!seenQ[s.doc + s.quote]) { seenQ[s.doc + s.quote] = true; confirm.push(s); } }); });
    var pds = all.filter(function (x) { return (DOCS[x.doc] || {}).kind === 'pds'; }), supp = all.filter(function (x) { return (DOCS[x.doc] || {}).kind !== 'pds'; }).concat(confirm);
    return sourcesHtml(pds, supp);
  }

  // The past years' caps (carry-forward and bring-forward), and this year's dates from them.
  var CC_HIST = DATA.rates.tables.cc_cap_history, NCC_HIST = DATA.rates.tables.ncc_history;
  function lastJune() { return '30 June ' + CC_HIST.current.slice(0, 4); }
  function nextFyLabel(fy) { var a = parseInt(fy.slice(0, 4), 10) + 1; return a + '-' + String(a + 1).slice(2); }

  // Future defined benefit: the paths' names, and what the chosen one assumes, in a line.
  function fbeNames(r) { return { 'continue': 'Keep working as now', defer: (r.leaveAge > r.age ? 'Leave at ' + r.leaveAge : 'Leave now') + ' and defer', change: 'Work differently' + (r.fromAge > r.age ? ' from ' + r.fromAge : '') }; }
  function fbeHow(r) {
    var sf = function (x) { return x < 1 ? pct2(x) + ' of full time' : 'full time'; }, cf = function (x) { return x < 1 ? ', contribution factor ' + pct2(x) : ''; };
    var grow = '{{dbd-future:salary up ' + pct2(r.growth) + ' a year}}';
    if (r.scenario === 'defer') return (r.leaveAge > r.age ? 'Working as now (' + sf(r.sfNow) + ') to ' + r.leaveAge + ', ' + grow + '; then deferred ' : 'Leaving now, deferred ') + Math.round(r.deferred * 100) / 100 + ' years: {{dbd-defer-cpi:Benefit Salary follows CPI at ' + pct2(r.cpi) + '}} and service counts at a zero Service Fraction';
    if (r.scenario === 'change') return (r.fromAge > r.age ? 'As now to ' + r.fromAge + ', then ' : 'From now, ') + sf(r.sf) + (r.share !== 1 ? ', full-time salary ' + money(r.newSalary) + ' in today’s dollars' : '') + cf(r.cfNew) + ', ' + grow + ', to ' + r.takeAge;
    return 'Working as now to ' + r.takeAge + ': ' + sf(r.sfNow) + cf(r.cfNow) + ', ' + grow;
  }
  // The Lump Sum Factor table in a sentence, from the rates.
  function lsfNote() { var L = DATA.rates.tables.dbd_lsf.rows, a = L[0], b = L[L.length - 1]; return 'Set by age at leaving: ' + pct2(a.pct) + ' to ' + a.age + ', rising ' + pct2(L[1].pct - a.pct) + ' a year to ' + pct2(b.pct) + ' at ' + b.age + '.'; }
  // Simple calculators: fields in, a result, a chart and a copyable summary out.
  var SIMPLE = {
    caps: {
      intro: 'This financial year\'s before-tax (concessional) and after-tax (non-concessional) contributions against the caps.',
      fields: [
        { k: 'salary', label: 'Salary', ph: 'e.g. 95000' }, { k: 'employerRate', label: 'Employer rate', kind: 'rate' },
        { k: 'salarySacrifice', label: 'Salary sacrifice this year', ph: 'optional' }, { k: 'personal', label: 'Personal contributions to be claimed', ph: 'optional, with a notice of intent' },
        { k: 'tsb', label: 'Total super balance last 30 June', ph: 'all funds, e.g. 450000' }, { k: 'carryForward', label: 'Unused cap carried forward', ph: 'optional, from ATO online services' },
        { k: 'age', label: 'Age', kind: 'age' }, { k: 'ncc', label: 'After-tax contributions this year', ph: 'optional' }],
      compute: function (v) { return CompanionCalcs.caps(v, DATA.rates); },
      sources: ['cc_cap', 'ncc_cap', 'carry_forward_tsb', 'bring_forward', 'sg_rate', 'employer_rates'],
      out: function (v, r) {
        return '<div class="calc-block"><span class="label">Before-tax (concessional)</span><div class="headline">' + tw('cc', r.cc) + '<span>of ' + money(r.ccAvailable) + (r.carry ? ' (cap plus carry-forward)' : ' cap') + '</span></div>' +
          '<div class="ch-host" id="ch-cc"></div>' +
          (r.ccOver ? '<p class="warn-line">' + money(r.ccOver) + ' over: excess concessional contributions are taxed at the member\'s marginal rate, less a 15% offset.</p>' : '<p class="meta">' + money(r.ccLeft) + ' of room left this year.</p>') +
          (v.salary ? row('{{employer-estimate:Employer contributions (salary × rate)}}', money(r.employer)) : '') +
          (v.carryForward ? row(r.carryAllowed ? '{{carry-forward-relevance:Carry-forward available}}' : 'Carry-forward', r.carryAllowed ? money(r.carry) : 'Not available: total super balance $500,000 or more') : '') +
          '<div class="actions"><button class="btn sm ghost" data-goto-calc="carry">Carry-forward year by year →</button></div>' +
          '</div><div class="calc-block"><span class="label">After-tax (non-concessional)</span><div class="headline">' + tw('ncc', r.ncc) + '<span>of ' + money(r.nccAvailable) + ' available this year</span></div>' +
          '<div class="ch-host" id="ch-ncc"></div>' +
          (!r.under75 ? '<p class="meta">75 or over: no bring-forward, and voluntary contributions stop 28 days after the end of the month of the 75th birthday.</p>' :
            r.tsbKnown ? row('Bring-forward from this balance', esc(r.period || '')) + (r.nccAvailable > DATA.rates.rates.filter(function (x) { return x.id === 'ncc_cap'; })[0].value ? '<p class="meta">{{bring-forward-status:Assumes no bring-forward period is already running}}.</p>' : '') :
            '<p class="meta">Add the total super balance to see the bring-forward limit.</p>') +
          (r.nccOver ? '<p class="warn-line">' + money(r.nccOver) + ' over the after-tax limit.</p>' : '') +
          '<div class="actions"><button class="btn sm ghost" data-goto-calc="bringfwd">Bring-forward with earlier years →</button></div></div>';
      },
      charts: function (v, r) {
        CompanionCharts.meter($('ch-cc'), { fmt: money, label: 'Before-tax contributions against the cap',
          parts: [{ value: r.employer, label: 'Employer', cls: 'ch-p1' }, { value: P.parseMoney(v.salarySacrifice) || 0, label: 'Salary sacrifice', cls: 'ch-p2' },
            { value: P.parseMoney(v.personal) || 0, label: 'Personal, claimed', cls: 'ch-p3' }],
          max: r.ccAvailable, marks: [{ value: r.ccCap, label: money(r.ccCap) + ' cap' }].concat(r.carry ? [{ value: r.ccAvailable, label: '+ carry-forward' }] : []) });
        CompanionCharts.meter($('ch-ncc'), { fmt: money, label: 'After-tax contributions against the limit',
          parts: [{ value: r.ncc, label: 'After-tax so far', cls: 'ch-p1' }], max: Math.max(r.nccAvailable, r.nccGeneral),
          marks: [{ value: r.nccGeneral, label: money(r.nccGeneral) + ' a year' }].concat(r.nccAvailable > r.nccGeneral ? [{ value: r.nccAvailable, label: money(r.nccAvailable) + ' with bring-forward' }] : []) });
      },
      summary: function (v, r) { return 'Before-tax ' + money(r.cc) + ' of ' + money(r.ccAvailable) + (r.ccOver ? ' (' + money(r.ccOver) + ' over)' : ', ' + money(r.ccLeft) + ' left') + '. After-tax ' + money(r.ncc) + ' of ' + money(r.nccAvailable) + (r.period ? ' (' + r.period + ')' : '') + '.'; }
    },
    topups: {
      intro: 'What the government may add: the co-contribution for after-tax contributions, and LISTO on before-tax contributions.',
      fields: [{ k: 'income', label: 'Total income', ph: 'e.g. 52000' }, { k: 'ncc', label: 'After-tax contributions (not claimed)', ph: 'e.g. 1000' }, { k: 'cc', label: 'Before-tax contributions', ph: 'for LISTO, e.g. 4500' }],
      compute: function (v) { return CompanionCalcs.topups(v, DATA.rates); },
      sources: ['cocontrib_lower', 'cocontrib_upper', 'cocontrib_max', 'cocontrib_rate', 'listo_income', 'listo_max'],
      out: function (v, r) {
        return '<div class="calc-block"><span class="label">Government co-contribution</span><div class="headline">{{cocontrib-estimate:' + tw('co', r.co) + '}}<span>50 cents per dollar, up to ' + money(r.max) + '</span></div>' +
          '<div class="ch-host" id="ch-co"></div>' +
          '<p class="meta">The most it can be, by income, for ' + (P.parseMoney(v.ncc) ? money(P.parseMoney(v.ncc)) : '$1,000 or more') + ' of after-tax contributions. It phases out between ' + money(r.lower) + ' and ' + money(r.upper) + '. Under 71, and other ATO tests apply.</p></div>' +
          '<div class="calc-block"><span class="label">LISTO</span><div class="headline">{{listo-estimate:' + tw('listo', r.listo) + '}}<span>15% of before-tax contributions, up to ' + money(r.listoMax) + ', income up to ' + money(r.listoIncome) + '</span></div></div>';
      },
      charts: function (v, r) {
        var inc = P.parseMoney(v.income);
        CompanionCharts.line($('ch-co'), { points: r.coCurve, fx: money, fy: money, label: 'Co-contribution by income', yMax: r.max * 1.1,
          xTicks: [30000, r.lower, r.upper, 70000], band: [r.lower, r.upper, 'phases out'], marker: inc != null ? { x: inc, y: r.co } : null });
      },
      summary: function (v, r) { return 'Income ' + money(P.parseMoney(v.income)) + ': co-contribution about ' + money(r.co) + ', LISTO about ' + money(r.listo) + ' (estimates; the ATO works these out).'; }
    },
    spouse: {
      intro: 'The tax offset for contributing to a spouse\'s super: 18% of up to $3,000, reducing as the spouse\'s income goes over $37,000.',
      fields: [{ k: 'spouseIncome', label: 'Spouse\'s income', ph: 'e.g. 38000' }, { k: 'contribution', label: 'Spouse contribution', ph: 'e.g. 3000' }],
      compute: function (v) { return CompanionCalcs.spouseOffset(v, DATA.rates); },
      sources: ['spouse_offset_max', 'spouse_offset_income', 'spouse_offset_cutout'],
      out: function (v, r) {
        return '<div class="calc-block"><span class="label">Tax offset</span><div class="headline">' + tw('offset', r.offset) + '<span>up to ' + money(r.max) + '</span></div>' +
          '<div class="ch-host" id="ch-spouse"></div>' +
          '<p class="meta">Between ' + money(r.from) + ' and ' + money(r.to) + ' of spouse income, the $3,000 the offset applies to drops by $1 for each $1 over ' + money(r.from) + '. Not available if the spouse\'s total super balance is $2.1 million or more, or they\'re over their after-tax cap. The contribution can\'t be accepted once the spouse is 75.</p></div>';
      },
      charts: function (v, r) {
        var inc = P.parseMoney(v.spouseIncome);
        CompanionCharts.line($('ch-spouse'), { points: r.curve, fx: money, fy: money, label: 'Offset by spouse income', yMax: r.max * 1.15,
          xTicks: [34000, r.from, r.to, 41000], band: [r.from, r.to, 'reduces'], marker: inc != null ? { x: inc, y: r.offset } : null });
      },
      summary: function (v, r) { return 'Spouse income ' + money(P.parseMoney(v.spouseIncome)) + ', contribution ' + money(P.parseMoney(v.contribution)) + ': offset about ' + money(r.offset) + '.'; }
    },
    div293: {
      intro: 'An extra 15% on pre-tax (concessional) contributions when income plus those contributions is over $250,000. Contributions over the cap are left out: they\'re taxed as excess instead.',
      fields: [{ k: 'income', label: 'Taxable income (after salary sacrifice), plus fringe benefits', ph: 'e.g. 240000' },
        { k: 'cc', label: 'Pre-tax contributions: employer, salary sacrifice, claimed personal', ph: 'e.g. 30000' }],
      compute: function (v) { return CompanionCalcs.div293(v, DATA.rates); },
      sources: ['div293_threshold'],
      out: function (v, r) {
        return '<div class="calc-block"><span class="label">Division 293 tax</span><div class="headline">{{div293-estimate:' + tw('d293', r.tax) + '}}<span>' + (r.applies ? '15% of ' + money(r.taxed) + ' of pre-tax contributions' : 'income plus pre-tax contributions under ' + money(r.threshold)) + '</span></div>' +
          '<div class="ch-host" id="ch-293"></div>' +
          (r.excess > 0 ? '<p class="warn-line">' + money(r.excess) + ' is over the ' + money(r.counted) + ' concessional cap: it\'s excess, taxed at the member\'s marginal rate instead, and left out of Division 293.</p>' : '') +
          '<p class="meta">Division 293 income is broadly taxable income, reportable fringe benefits and net investment losses, so salary sacrifice isn\'t counted twice. Taxed on the lesser of the pre-tax contributions and the amount over ' + money(r.threshold) + '. The ATO assesses it; it can be paid personally or released from super. For DBD members, the tax on defined benefit contributions is deferred to a debt account until a benefit is paid.</p>' +
          '<div class="actions"><button class="btn sm ghost" data-goto-calc="ntc">DBD: notional taxed contributions →</button></div></div>';
      },
      charts: function (v, r) {
        var inc = P.parseMoney(v.income) || 0, cc = P.parseMoney(v.cc) || 0;
        CompanionCharts.meter($('ch-293'), { fmt: money, label: 'Income and contributions against the threshold', max: r.threshold,
          parts: [{ value: inc, label: 'Income', cls: 'ch-muted' }, { value: r.counted - r.taxed, label: 'Pre-tax contributions, not taxed extra', cls: 'ch-p2' }, { value: r.taxed, label: 'Taxed an extra 15%', cls: 'ch-p1' }],
          marks: [{ value: r.threshold, label: money(r.threshold) }] });
      },
      summary: function (v, r) { return 'Taxable income ' + money(P.parseMoney(v.income)) + ' plus pre-tax contributions ' + money(r.counted) + (r.excess ? ' (' + money(r.excess) + ' excess left out)' : '') + ': Division 293 about ' + money(r.tax) + '.'; }
    },
    ip: {
      intro: 'Income Protection is bought in units of $100 a week, up to 85% of salary (rounded up to the next whole unit): up to 23 units without health evidence, and up to 69 with the Insurer’s acceptance. The cover doesn’t change with age; the premium does. Cover stops at 67.',
      fields: [
        { k: 'salary', label: 'Salary', ph: 'e.g. 120000' }, { k: 'age', label: 'Age', kind: 'age' },
        { k: 'units', label: 'Units of Income Protection', ph: 'blank: the most without health evidence', kind: 'number' },
        { k: 'wait', label: 'Waiting period', kind: 'choice', options: [['90', '90 days'], ['60', '60 days'], ['30', '30 days']], dflt: '90' },
        { k: 'period', label: 'Benefit period', kind: 'choice', options: [['2y', '2 years'], ['5y', '5 years'], ['65', 'To age 65']], dflt: '2y' },
        { k: 'sex', label: 'Sex at birth (sets the premium)', kind: 'choice', options: [['m', 'Male'], ['f', 'Female']], dflt: 'm' }],
      compute: function (v) { return CompanionCalcs.ipCover(v, DATA.rates); },
      sources: ['ip_unit_value', 'ip_salary_pct', 'ip_round_up', 'ip_units_no_evidence', 'ip_units_max', 'ip_units_transitioned', 'ip_cash_pct', 'ip_ceases', 'ip_to65_switch', 'ip_premiums'],
      out: function (v, r) {
        var periodName = { '2y': 'two-year', '5y': 'five-year', '65': 'to-age-65' }[r.period];
        return '<div class="calc-block"><span class="label">Cover</span><div class="headline">' + tw('ipweek', r.weekly) + '<span>a week · ' + r.units + ' units · about ' + money(r.monthly) + ' a month</span></div>' +
          (r.bySalary != null ? row('85% of salary', r.bySalary + ' units (' + money(r.bySalary * 100) + ' a week, rounded up)') : '') +
          row('Without health evidence', 'up to ' + r.noEvidence + ' units' + (r.bySalary == null || r.bySalary > r.noEvidenceMax ? ' (' + r.noEvidenceMax + ' at most)' : '')) +
          row('With the Insurer’s acceptance', 'up to ' + r.allowed + ' units' + (r.bySalary == null || r.bySalary > r.maxUnits ? ' (' + r.maxUnits + ' at most)' : '')) +
          (r.overAllowed ? '<p class="warn-line">' + r.units + ' units is more than can be held: ' + r.allowed + ' is the most for this salary (85% of salary, at most ' + r.maxUnits + ' units).</p>'
            : r.needsEvidence ? '<p class="meta">Over ' + r.noEvidence + ' units needs an application with health evidence, accepted by the Insurer.</p>' : '') +
          '<p class="meta">Leaving the DBD, transitioned cover is at most ' + r.transitionedMax + ' units.</p>' +
          (r.benefit != null ? '<div class="ch-host" id="ch-ipb"></div><p class="meta">At claim, the monthly benefit is the lesser of the units and 85% of pre-disability income: up to 73% of income is paid to the member and the rest, up to 12%, into super.</p>' : '<p class="meta">Add the salary to see what would be paid at claim.</p>') +
          '</div><div class="calc-block"><span class="label">Premium</span><div class="headline">' + (r.premium != null ? tw('ipprem', r.premium) : '–') + '<span>a year' + (r.rate != null ? ' · ' + money(r.rate) + ' a unit · ' + r.wait + '-day wait, ' + periodName + ' benefit' : r.age == null ? ': add an age' : ': no cover at this age') + '</span></div>' +
          '<div class="ch-host" id="ch-ipp"></div>' +
          (r.converted ? '<p class="meta">From 63 a to-age-65 benefit period becomes two years, so the two-year rates apply.</p>' : '') +
          '<p class="meta">Annual cost for ' + r.units + ' units by age. Shorter waits and longer benefit periods cost more. Personal Account members also multiply by their occupation rating factor.</p></div>';
      },
      charts: function (v, r) {
        if (r.benefit != null) {
          CompanionCharts.meter($('ch-ipb'), { fmt: money, label: 'Monthly benefit at claim against income', max: r.income,
            parts: [{ value: r.cash, label: 'Paid to the member', cls: 'ch-p1' }, { value: r.toSuper, label: 'Into super', cls: 'ch-p2' }],
            marks: [{ value: r.income * 0.85, label: '85% of income' }, { value: r.income, label: money(r.income) + ' a month' }] });
        }
        CompanionCharts.line($('ch-ipp'), { points: r.curve, fx: function (a) { return 'age ' + a; }, fy: money, label: 'Annual premium by age',
          xTicks: [14, 30, 40, 50, 60, 66], marker: r.premium != null ? { x: r.age, y: r.premium } : null });
      },
      summary: function (v, r) {
        return r.units + ' units of Income Protection: ' + money(r.weekly) + ' a week (about ' + money(r.monthly) + ' a month)' +
          (r.premium != null ? '; about ' + money(r.premium) + ' a year at age ' + r.age + ' (' + r.wait + '-day wait, ' + { '2y': '2-year', '5y': '5-year', '65': 'to-65' }[r.period] + ' benefit)' : '') + '.';
      }
    },
    cover: {
      intro: 'Unitised Death and TPD cover: what the member\'s units are worth at each age. The cover per unit peaks at 38, then falls.',
      fields: [{ k: 'age', label: 'Age', kind: 'age' }, { k: 'units', label: 'Units of Death/TPD cover', ph: 'default cover is 10 units', kind: 'number' }],
      compute: function (v) { return CompanionCalcs.cover({ age: v.age === '' ? null : v.age, units: v.units === '' ? 10 : v.units }, DATA.rates); },
      sources: ['unit_cover'],
      out: function (v, r) {
        var later = r.age != null ? DATA.rates.tables.unit_cover.rows.filter(function (x) { return x.age === Math.min(r.maxAge, r.age + 10); })[0] : null;
        return '<div class="calc-block"><span class="label">Cover now</span><div class="headline">' + (r.cover != null ? tw('cover', r.cover) : '–') + '<span>' + r.units + ' units' + (r.age != null ? ' at age ' + r.age : ': add an age') + '</span></div>' +
          '<div class="ch-host" id="ch-cover"></div>' +
          (later && later.age !== r.age ? row('At ' + later.age, money(later.cover * r.units)) : '') + row('Peak, at ' + r.peak.age, money(r.peak.cover * r.units)) +
          (r.premium ? row('Death premium, illustrative', money(r.premium.male) + ' a year (male) · ' + money(r.premium.female) + ' (female)') : '') +
          '<p class="meta">TPD cover stops at 70; Death cover is available to 74. Premiums in the PDS table are illustrative; the actual cost is worked out per $1,000 of cover.</p>' +
          '<details class="calc-table"><summary>Show the table</summary><table class="mini"><thead><tr><th>Age</th><th class="num">Per unit</th><th class="num">' + r.units + ' units</th></tr></thead><tbody>' +
          DATA.rates.tables.unit_cover.rows.map(function (x) { return '<tr class="' + (x.age === r.age ? 'row-on' : '') + '"><td>' + x.age + '</td><td class="num">' + money(x.cover) + '</td><td class="num">' + money(x.cover * r.units) + '</td></tr>'; }).join('') +
          '</tbody></table></details></div>';
      },
      charts: function (v, r) {
        CompanionCharts.line($('ch-cover'), { points: r.curve, fx: function (a) { return 'age ' + a; }, fy: money, label: 'Cover by age for ' + r.units + ' units',
          xTicks: [14, 25, 38, 50, 62, 74], marker: r.cover != null ? { x: r.age, y: r.cover } : null });
      },
      summary: function (v, r) { return r.units + ' units of Death/TPD cover' + (r.age != null ? ' at age ' + r.age + ': ' + money(r.cover) : '') + '. Peak ' + money(r.peak.cover * r.units) + ' at ' + r.peak.age + '.'; }
    },
    carry: {
      intro: 'Unused concessional (before-tax) cap from the last five years, year by year, and how much can go in this year. A year under its cap leaves the rest unused; a year over its cap uses unused amounts, oldest first.',
      fields: [{ k: 'tsb', label: 'Total super balance on ' + lastJune(), ph: 'all funds, e.g. 350000' }].concat(
        CC_HIST.rows.map(function (row, i) { return { k: 'cy' + i, label: 'Concessional contributions ' + row.fy, ph: 'cap was ' + money(row.cap) }; }),
        [{ k: 'now', label: 'Concessional contributions ' + CC_HIST.current, ph: 'so far, or planned' }]),
      compute: function (v) { return CompanionCalcs.carryForward({ tsb: v.tsb, past: CC_HIST.rows.map(function (x, i) { return v['cy' + i]; }), now: v.now }, DATA.rates); },
      sources: ['cc_cap', 'carry_forward_tsb', 'carry_forward_years', 'cc_cap_history'],
      out: function (v, r) {
        var endJune = '30 June ' + (parseInt(r.fy, 10) + 1);
        return '<div class="calc-block"><span class="label">Available ' + esc(r.fy) + '</span><div class="headline">' + tw('cfAvail', r.available) + '<span>' + money(r.cap) + ' cap' + (r.allowed && r.carry ? ' plus ' + money(r.carry) + ' carried forward' : '') + '</span></div>' +
          '<div class="ch-host" id="ch-cf"></div>' +
          (!r.tsbKnown ? '<p class="meta">Add the total super balance: carry-forward can only be used if it was under ' + money(r.threshold) + ' on ' + lastJune() + '.</p>'
            : !r.allowed ? '<p class="warn-line">Total super balance ' + money(r.threshold) + ' or more on ' + lastJune() + ': the ' + money(r.carry) + ' unused can’t be used this year. It stays available in later years, until each year’s amount expires.</p>' : '') +
          (r.over ? '<p class="warn-line">' + money(r.over) + ' over: excess concessional contributions are taxed at the member’s marginal rate, less a 15% offset.</p>'
            : '<p class="meta">' + money(r.room) + ' of room left this year' + (r.carryUsed ? '; ' + money(r.carryUsed) + ' of it is carried forward, oldest first (' + r.used.map(function (u) { return esc(u.fy); }).join(', ') + ')' : '') + '.</p>') +
          '</div><div class="calc-block"><span class="label">Unused cap by year</span>' +
          '<table class="mini wide"><thead><tr><th>Year</th><th class="num">Cap</th><th class="num">Contributed</th><th class="num">Unused left</th></tr></thead><tbody>' +
          r.years.map(function (y) {
            return '<tr><td>' + esc(y.fy) + '</td><td class="num">' + money(y.cap) + '</td><td class="num">' + (y.blank ? '<span class="meta">none entered</span>' : money(y.contributed)) + '</td><td class="num">' + money(y.left) +
              (y.usedLater ? '<br><span class="meta">' + money(y.usedLater) + ' used later</span>' : '') + (y.excess ? '<br><span class="meta">' + money(y.excess) + ' excess</span>' : '') + '</td></tr>';
          }).join('') +
          '<tr class="row-on"><td>' + esc(r.fy) + '</td><td class="num">' + money(r.cap) + '</td><td class="num">' + money(r.now) + '</td><td class="num">' + money(Math.max(0, r.cap - r.now)) + '</td></tr></tbody></table>' +
          (r.expiring.amount ? row('Expires ' + endJune + ' (unused ' + r.expiring.fy + ')', money(r.expiring.amount)) : '') +
          row('Carries into ' + nextFyLabel(r.fy), money(r.nextYear)) +
          '<p class="meta">{{carry-forward-history:Worked out from the contributions entered}}. The member’s actual amounts are in ATO online services. Contributions count in the year the fund receives them. Using carry-forward in ' + nextFyLabel(r.fy) + ' needs a total super balance under ' + money(r.threshold) + ' on ' + endJune + '.</p></div>';
      },
      charts: function (v, r) {
        CompanionCharts.meter($('ch-cf'), { fmt: money, label: 'This year’s concessional contributions against the cap and carry-forward',
          parts: [{ value: Math.min(r.now, r.cap), label: 'This year’s cap', cls: 'ch-p1' }, { value: r.carryUsed, label: 'Carried forward', cls: 'ch-p2' }, { value: r.over, label: 'Over', cls: 'ch-p3' }],
          max: r.available, marks: [{ value: r.cap, label: money(r.cap) + ' cap' }].concat(r.available > r.cap ? [{ value: r.available, label: '+ carry-forward' }] : []) });
      },
      summary: function (v, r) {
        return r.fy + ': ' + money(r.available) + ' available (' + money(r.cap) + ' cap' + (r.allowed && r.carry ? ' + ' + money(r.carry) + ' carried forward' : '') + '); ' + money(r.now) + ' contributed' + (r.over ? ', ' + money(r.over) + ' over' : ', ' + money(r.room) + ' left') + '.' +
          (r.expiring.amount ? ' ' + money(r.expiring.amount) + ' unused from ' + r.expiring.fy + ' expires 30 June ' + (parseInt(r.fy, 10) + 1) + '.' : '') + ' Estimate from the contributions entered; ATO online services shows the actual amounts.';
      }
    },
    bringfwd: {
      intro: 'How much after-tax (non-concessional) money can go in this year, counting a bring-forward period started in the last two years. A period starts the first year contributions go over that year’s cap; its total is set then and isn’t indexed.',
      fields: [{ k: 'tsb', label: 'Total super balance on ' + lastJune(), ph: 'all funds, e.g. 900000' }, { k: 'age', label: 'Age', kind: 'age' }].concat(
        NCC_HIST.years.map(function (h, i) { return { k: 'n' + i, label: 'After-tax contributions ' + h.fy, ph: 'cap was ' + money(h.cap) }; }),
        [{ k: 'tsbBefore', label: 'Total super balance on the 30 June before that period started', ph: 'only if one started in ' + NCC_HIST.years.map(function (h) { return h.fy; }).join(' or ') },
          { k: 'now', label: 'After-tax contributions ' + NCC_HIST.current, ph: 'so far, or planned' }]),
      compute: function (v) { return CompanionCalcs.bringForward({ tsb: v.tsb, age: v.age, prev: NCC_HIST.years.map(function (h, i) { return v['n' + i]; }), tsbBefore: v.tsbBefore, now: v.now }, DATA.rates); },
      sources: ['ncc_cap', 'bring_forward_age', 'bring_forward', 'ncc_history', 'tbc_general'],
      out: function (v, r) {
        var p = r.running, status;
        if (p) {
          var usedBefore = p.used.reduce(function (t, u) { return t + u.amount; }, 0);
          status = '<p class="detail">' + (p.lengthAssumed ? '{{bring-forward-earlier:A ' + p.years + '-year period}}' : 'A ' + p.years + '-year period') + ' started in ' + esc(p.fy) + ': ' + money(p.cap) + ' in total, ' + money(usedBefore) + ' used so far, ' + money(p.left) + ' left. ' +
            (p.ends === r.fy ? 'This is its last year.' : 'It runs to the end of ' + esc(p.ends) + '.') + '</p>' +
            (p.nil ? '<p class="warn-line">Total super balance ' + money(r.tbc) + ' or more on ' + lastJune() + ': the rest of the period is nil this year.</p>' : '');
        } else if (!r.under75) {
          status = '<p class="meta">75 or over: no bring-forward. ' + money(r.general) + ' a year, and voluntary contributions stop 28 days after the end of the month of the 75th birthday.</p>';
        } else {
          status = (r.ended ? '<p class="detail">{{bring-forward-earlier:The period that started in ' + esc(r.ended.fy) + '}} has finished, so this year starts fresh.</p>' : '') +
            (r.tsbKnown ? row('Bring-forward from this balance', r.periodYears >= 2 ? r.periodYears + ' years, ' + money(r.available) : r.available ? 'none: ' + money(r.available) + ' this year' : 'nil cap')
              : '<p class="meta">Add the total super balance to see the bring-forward limit (the most is shown).</p>');
          if (r.triggers) status += '<p class="detail">Going over ' + money(r.general) + ' this year starts a ' + r.periodYears + '-year period: ' + money(r.leftAfter) + ' would be left for ' + r.laterYears.map(esc).join(' and ') + ', while the total super balance stays under the transfer balance cap (' + money(r.tbc) + ' now) each 30 June.</p>';
        }
        return '<div class="calc-block"><span class="label">Available ' + esc(r.fy) + '</span><div class="headline">' + tw('bfAvail', r.available) + '<span>' + money(r.now) + ' contributed this year</span></div>' +
          '<div class="ch-host" id="ch-bf"></div>' + status +
          (r.over ? '<p class="warn-line">' + money(r.over) + ' over the after-tax limit: the excess can be released with 85% of its earnings, or left in and taxed at 47%.</p>'
            : p && r.laterYears.length ? '<p class="meta">' + money(r.leftAfter) + ' would be left for ' + esc(r.laterYears[0]) + '.</p>' : '') +
          '</div><div class="calc-block"><span class="label">Earlier years</span><table class="mini wide"><thead><tr><th>Year</th><th class="num">Annual cap</th><th class="num">Contributed</th></tr></thead><tbody>' +
          r.history.map(function (h) { return '<tr' + (p && p.used.some(function (u) { return u.fy === h.fy; }) ? ' class="row-on"' : '') + '><td>' + esc(h.fy) + '</td><td class="num">' + money(h.cap) + '</td><td class="num">' + money(h.contributed) + (h.over ? '<br><span class="meta">' + money(h.over) + ' over, no bring-forward</span>' : '') + '</td></tr>'; }).join('') +
          '</tbody></table><p class="meta">Highlighted years are in the period. The member’s bring-forward status is in ATO online services; contributions to every fund count.</p></div>';
      },
      charts: function (v, r) {
        var p = r.running;
        if (p) {
          var before = p.used.reduce(function (t, u) { return t + u.amount; }, 0);
          CompanionCharts.meter($('ch-bf'), { fmt: money, label: 'After-tax contributions against the bring-forward period', max: p.cap,
            parts: [{ value: Math.min(before, p.cap), label: 'Earlier years of the period', cls: 'ch-muted' }, { value: r.now, label: 'This year', cls: 'ch-p1' }],
            marks: [{ value: p.cap, label: money(p.cap) + ' period' }] });
        } else {
          CompanionCharts.meter($('ch-bf'), { fmt: money, label: 'After-tax contributions against the limit', max: Math.max(r.available, r.general),
            parts: [{ value: r.now, label: 'This year', cls: 'ch-p1' }],
            marks: [{ value: r.general, label: money(r.general) + ' a year' }].concat(r.available > r.general ? [{ value: r.available, label: money(r.available) + ' with bring-forward' }] : []) });
        }
      },
      summary: function (v, r) {
        var p = r.running;
        return r.fy + ': ' + money(r.available) + ' of after-tax contributions available' +
          (p ? ' (' + p.years + '-year period from ' + p.fy + ': ' + money(p.cap) + ', ' + money(p.left) + ' left' + (p.nil ? ', nil this year: balance at or over the transfer balance cap' : '') + ')' : r.periodYears >= 2 ? ' (' + r.periodYears + '-year bring-forward)' : '') +
          '; ' + money(r.now) + ' contributed' + (r.over ? ', ' + money(r.over) + ' over' : '') + '.' + (r.triggers ? ' This starts a bring-forward period, ' + money(r.leftAfter) + ' left for ' + r.laterYears.join(' and ') + '.' : '') +
          ' Check the bring-forward status in ATO online services.';
      }
    },
    deathtax: {
      intro: 'How a death benefit is split into tax-free and taxable components, and the tax on it for each kind of beneficiary. Every beneficiary’s share has the same mix of components.',
      fields: [{ k: 'balance', label: 'Death benefit: balance plus any insurance', ph: 'e.g. 400000' }, { k: 'taxFree', label: 'Tax-free component', ph: 'from the account, e.g. 60000' },
        { k: 'untaxed', label: 'Untaxed element, if any', ph: 'usually nil' }, { k: 'age', label: 'Member’s age at death', kind: 'age' }, { k: 'benage', label: 'Beneficiary’s age (for a pension)', kind: 'number', ph: 'e.g. 58' }],
      compute: function (v) { return CompanionCalcs.deathTax(v, DATA.rates); },
      sources: ['components_proportion', 'death_lump_dependant', 'death_tax_taxed', 'death_tax_untaxed', 'death_via_lpr', 'tax_dependants', 'super_dependants', 'super_dependants_children',
        'death_pension_dependants', 'death_pension_age', 'death_pension_offset', 'reversionary_adult_child', 'reversionary_child_age'],
      out: function (v, r) {
        var pc = function (x) { return Math.round(x * 100) + '%'; };
        var pension = r.pensionFree === true ? 'Tax-free'
          : r.pensionFree === false ? 'The taxable part (' + pc(1 - r.freePct) + ' of each payment) is taxed at marginal rates, less a ' + pc(r.offset) + ' offset'
          : 'Tax-free if the member was ' + r.pensionAge + '+ at death or the beneficiary is ' + r.pensionAge + '+; otherwise the taxable part is taxed at marginal rates, less ' + pc(r.offset);
        var free = 'No tax';
        var who = [
          ['Spouse', 'Dependant', free, 'Yes'],
          ['Child under 18', 'Dependant', free, 'Yes, until ' + r.childAge + ', then a lump sum'],
          ['Child 18 or over, financially dependent', 'Dependant', free, 'Only if 18 to 24, or disabled'],
          ['Child 18 or over, not financially dependent', 'Not a dependant for tax', money(r.nonDep.tax) + ' tax, ' + money(r.nonDep.net) + ' paid', 'No: lump sum only'],
          ['Interdependent, or financially dependent', 'Dependant', free, 'Yes'],
          ['Former spouse', 'Dependant for tax; paid only through the estate', free, 'No'],
          ['Estate (legal personal representative)', 'Taxed by who benefits', 'As if paid to that person', 'No']
        ];
        return '<div class="calc-block"><span class="label">Components</span><div class="headline">' + tw('dtFree', r.taxFree) + '<span>tax-free (' + pc(r.freePct) + ') · ' + money(r.taxable) + ' taxable</span></div>' +
          '<div class="ch-host" id="ch-dtc"></div>' +
          (r.untaxed ? row('{{death-untaxed:Untaxed element}}', money(r.untaxed)) : '') +
          '<p class="meta">A 50% share gets 50% of each component. The tax-free component is never taxed.</p></div>' +
          '<div class="calc-block"><span class="label">Lump sum to a non-dependant</span><div class="headline">' + tw('dtNon', r.nonDep.tax) + '<span>tax withheld (' + pc(r.nonDep.rate) + ' of the benefit) · ' + money(r.nonDep.net) + ' paid</span></div>' +
          '<div class="ch-host" id="ch-dtn"></div>' +
          '<p class="meta">' + pc(r.taxedRate) + ' (including the 2% Medicare levy) on the taxed element' + (r.untaxed ? ' and ' + pc(r.untaxedRate) + ' on the untaxed element' : '') + '. A lump sum to a dependant for tax is tax-free.</p></div>' +
          '<div class="calc-block"><span class="label">By beneficiary</span><p class="detail">Pension to a dependant: ' + esc(pension) + '.</p>' +
          '<table class="mini wide"><thead><tr><th>Who</th><th>Lump sum</th><th>Pension?</th></tr></thead><tbody>' +
          who.map(function (w) { return '<tr><td>' + esc(w[0]) + '<br><span class="meta">' + esc(w[1]) + '</span></td><td>' + esc(w[2]) + '</td><td>' + esc(w[3]) + '</td></tr>'; }).join('') +
          '</tbody></table><p class="meta">Super law lets the fund pay a spouse, children of any age, an interdependent, a financial dependant or the estate. For tax, an adult child is a dependant only if financially dependent (or interdependent).</p></div>';
      },
      charts: function (v, r) {
        CompanionCharts.meter($('ch-dtc'), { fmt: money, label: 'Components of the death benefit', max: r.balance,
          parts: [{ value: r.taxFree, label: 'Tax-free', cls: 'ch-p1' }, { value: r.taxed, label: 'Taxable: taxed element', cls: 'ch-p2' }, { value: r.untaxed, label: 'Taxable: untaxed element', cls: 'ch-p3' }] });
        CompanionCharts.meter($('ch-dtn'), { fmt: money, label: 'Lump sum to a non-dependant', max: r.balance,
          parts: [{ value: r.taxFree, label: 'Tax-free, paid in full', cls: 'ch-p1' }, { value: r.taxable - r.nonDep.tax, label: 'Taxable, paid after tax', cls: 'ch-p2' }, { value: r.nonDep.tax, label: 'Tax withheld', cls: 'ch-p3' }] });
      },
      summary: function (v, r) {
        return 'Death benefit ' + money(r.balance) + ': tax-free ' + money(r.taxFree) + ', taxable ' + money(r.taxable) + (r.untaxed ? ' (' + money(r.untaxed) + ' untaxed element)' : '') + '. ' +
          'Lump sum to a dependant for tax (spouse, child under 18, financial dependant, interdependent): no tax. To a non-dependant (such as an adult child who wasn’t financially dependent): about ' + money(r.nonDep.tax) + ' withheld, ' + money(r.nonDep.net) + ' paid. ' +
          (r.pensionFree === true ? 'A pension to a dependant would be tax-free.' : r.pensionFree === false ? 'A pension to a dependant: the taxable part taxed at marginal rates less a 15% offset (both under 60).' : '');
      }
    },
    dbd: {
      intro: 'The DBD defined benefit if the member left now, the inbuilt benefits, and both by leaving age. The formula is written out above its assumptions: change any assumption, or select a term to go to it. The accumulation component is paid as well.',
      boxLabel: 'Assumptions behind each term',
      fields: [{ kind: 'head', term: 'salary', n: '1', label: 'Benefit Salary', note: 'Average full-time salary over the last five years. A member before 1 January 2015 has two parts: service from then on the five-year Benefit Salary, service before then on the three-year one.' },
        { k: 'salary', label: 'Five-year average salary', ph: 'e.g. 80000' }, { k: 'preYears', label: 'Years of service before 1 January 2015', kind: 'dec', ph: 'blank: joined since' }, { k: 'salary3', label: 'Three-year Benefit Salary', ph: 'only if they joined before 2015' },
        { kind: 'head', term: 'service', n: '2', label: 'Benefit Service', note: 'All years as a contributing DBD member, less any reduction factor. The years before 1 January 2015 go in 1.' },
        { k: 'service', label: 'Benefit Service (years)', kind: 'dec', ph: 'e.g. 11' },
        { kind: 'head', term: 'lsf', n: '3', label: 'Lump Sum Factor (LSF)', note: lsfNote() },
        { k: 'age', label: 'Age', kind: 'age' },
        { kind: 'head', term: 'asf', n: '4', label: 'Average Service Fraction (ASF)', note: 'Hours against full time, averaged over Benefit Service.' },
        { k: 'asf', label: 'Average Service Fraction (%)', kind: 'dec', dflt: '100', ph: '100 if always full time' },
        { kind: 'head', term: 'acf', n: '5', label: 'Average Contribution Factor (ACF)', note: 'Below 100% only for years of reduced member contributions.' },
        { k: 'employer', label: 'Employer contributions', kind: 'choice', options: [['17', '17%'], ['14', '14%']], dflt: '17' },
        { k: 'level', label: 'Reduced member contributions (% after tax)', kind: 'dec', ph: 'blank: full contributions' }, { k: 'reducedYears', label: 'Years at the reduced level', kind: 'dec', ph: 'e.g. 3' },
        { k: 'acf', label: 'Or the factor from their statement (%)', kind: 'dec', ph: 'blank: worked out' },
        { kind: 'head', term: 'pre2002', n: '+', label: 'Service before 2002', note: 'An extra amount for service before 1 January 2002.' },
        { k: 'pre2002', label: 'Years of service before 1 January 2002', kind: 'dec', ph: 'blank: joined since' }, { k: 'asf03', label: 'Average Service Fraction at 31 December 2003 (%)', kind: 'dec', ph: 'blank: the same' }],
      top: function (v, r) { return '<span class="label">Defined benefit if leaving now</span>' + dbFormula(r, true); },
      compute: function (v) {
        var pc = function (x) { return x === '' || x == null ? '' : x / 100; };
        return CompanionCalcs.dbd({ salary: v.salary, salary3: v.salary3, preYears: v.preYears, service: v.service, age: v.age, asf: pc(v.asf), employer: v.employer, level: pc(v.level), reducedYears: v.reducedYears, acf: pc(v.acf), pre2002: v.pre2002, asf03: pc(v.asf03) }, DATA.rates);
      },
      sources: ['dbd_lsf', 'dbd_cf', 'dbd_salary_years', 'dbd_income_pct', 'dbd_ti_years', 'dbd_disable_age', 'dbd_disable_lump', 'dbd_death_greater', 'dbd_death_pct', 'dbd_death_gf', 'dbd_death_age', 'dbd_death_a_17', 'dbd_death_a_14', 'dbd_waiting', 'dbd_sick_leave', 'dbd_pec_years', 'dbd_continued_days', 'dbd_continued_amount', 'dbd_reduce_income_pct', 'dbd_pre2015', 'dbd_sum_of_parts', 'dbd_salary3_years', 'dbd_salary5_max', 'dbd_apportioned', 'dbd_pre2002', 'dbd_improve_pct', 'dbd_supp_deed'],
      out: function (v, r) {
        var d = r.death, yrs = function (n) { n = Math.round(n * 100) / 100; return n + (n === 1 ? ' year' : ' years'); };
        var death = r.age >= r.deathAge
          ? row('From ' + r.deathAge, 'the defined benefit, ' + money(d.paid))
          : row('(a) ' + money(r.salary) + ' × (' + yrs(r.service) + ' + ' + yrs(d.to60) + ' to ' + r.deathAge + ') × ' + pct2(r.deathPct) + ' × ASF', r.aAllowed ? money(d.a) : 'Not available: member contributions under ' + pct2(r.aNeeds)) +
            row('(b) defined benefit ' + money(d.db) + ' + ' + money(r.salary) + ' × ' + yrs(d.to60) + ' × ' + pct2(r.deathPct) + ' × {{dbd-service-fraction:the greater of SF and ASF}}', money(d.b));
        return '<div class="calc-block"><span class="label">Defined benefit if leaving now</span><div class="headline">' + tw('dbdDb', r.db) + '<span>' + (!r.salary ? 'add the Benefit Salary' : r.pre ? 'the part from 2015 plus the part before' + (r.extras ? ', and the extras for before 2002' : '') : r.multiple.toFixed(2) + ' × Benefit Salary') + '</span></div>' +
          '<div class="ch-host" id="ch-dbd"></div>' +
          // Before 2015: the two parts the defined benefit is the sum of, as in the strip above.
          (r.pre ? row('Service from 2015: ' + money(r.salary5) + (r.capped ? ' (capped at the 3-year)' : '') + ' × ' + yrs(r.post) + ' × LSF × ASF × ACF', money(r.part5)) +
            row('{{dbd-three-year:Service before 2015}}: ' + money(r.salary3) + ' × ' + yrs(r.pre) + ' × LSF × ASF × ACF', money(r.part3)) : '') +
          row('{{dbd-whole-age:Lump Sum Factor at ' + r.age + '}}', pct2(r.lsf)) +
          row('Average Contribution Factor', pct2(r.acf) + (r.acfGiven ? ' (as entered)' : r.reducedYears ? ' (' + yrs(r.reducedYears) + ' at ' + pct2(r.cf) + ')' : '')) +
          (r.dbFull > r.db ? '<p class="meta">' + money(r.dbFull - r.db) + ' less than with full member contributions throughout.</p>' : '') +
          (r.pre2002 ? row('{{dbd-pre-2002:Extra for ' + yrs(r.pre2002) + ' before 2002}}: ' + money(r.salary3) + ' × 15% × LSF × ASF at 2003', money(r.improve)) + (r.supp ? row('Supplementary for ' + yrs(r.pre2000) + ' before December 2000: ' + money(r.salary3) + ' × 4% × ASF at 2003', money(r.supp)) : '') : '') +
          (r.pre > 13 && !r.pre2002 ? '<p class="warn-line">Joined before 2002? Add those years: there’s an extra amount for them.</p>' : '') +
          '<p class="meta">Plus the accumulation component. The member’s own figures are on their benefit statement and online account.</p></div>' +
          (r.pre ? '<div class="calc-block"><span class="label">Inbuilt benefits use one salary</span>' + row('{{dbd-three-year:Apportioned Benefit Salary}}: (' + money(r.salary3) + ' × ' + yrs(r.pre) + ' + ' + money(r.salary5) + ' × ' + yrs(r.post) + ') ÷ ' + yrs(r.service), money(r.salary)) + '</div>' : '') +
          '<div class="calc-block"><span class="label">Death or terminal medical condition</span><div class="headline">' + tw('dbdDeath', d.paid) + '<span>' + (r.age >= r.deathAge ? 'the defined benefit' : 'the greater of (a) and (b)') + '</span></div>' +
          death + (r.continued ? row('Event within 90 days of leaving (continued benefit)', money(r.continued)) : '') + '<p class="meta">Plus the accumulation component and any Death cover.</p></div>' +
          '<div class="calc-block"><span class="label">Temporary incapacity and disablement</span><div class="headline">' + tw('dbdMonthly', r.monthly) + '<span>a month: ' + money(r.salary) + ' × ' + pct2(r.asf) + ' × 60% ÷ 12</span></div>' +
          row('Temporary incapacity', 'up to ' + yrs(r.tiYears)) + row('Disablement', 'to ' + r.disableAge) + row('Or the lump sum, with a reduced income', money(r.lump)) +
          '<div class="actions"><button class="btn sm ghost" data-goto-calc="dbdreduce">Disablement lump sum and its reduction factor →</button></div>' +
          '<p class="meta">After 60 working days off within 12 consecutive months (pro-rated if part time) and all paid sick leave used. A 3-year pre-existing condition exclusion applies.</p></div>' +
          '<div class="calc-block"><span class="label">By leaving age, to ' + r.disableAge + '</span><div class="ch-host" id="ch-dbd-age"></div>' +
          '<p class="meta">{{dbd-projection:The same Benefit Salary, Average Service Fraction and contribution level carry on}}, in today’s dollars. Solid: leaving benefit. Dashed: death benefit.</p>' +
          '<div class="actions"><button class="btn sm ghost" data-goto-calc="dbdfuture">Future benefit with salary growth, part time or deferring →</button></div></div>';
      },
      charts: function (v, r) {
        CompanionCharts.meter($('ch-dbd'), { fmt: money, label: 'Defined benefit against full member contributions', max: r.dbFull,
          parts: [{ value: r.db, label: 'Defined benefit', cls: 'ch-p1' }, { value: r.dbFull - r.db, label: 'Less from reduced contributions', cls: 'ch-p3' }] });
        var host = $('ch-dbd-age'), pts = r.byAge;
        if (pts.length < 2) { host.innerHTML = ''; host._chart = null; return; }
        var first = pts[0].age, last = pts[pts.length - 1].age;
        CompanionCharts.line(host, { points: pts.map(function (p) { return [p.age, p.db]; }), points2: pts.map(function (p) { return [p.age, p.death]; }), names: ['Leaving', 'Death'],
          fx: function (x) { return 'Age ' + x; }, fy: money, label: 'Leaving and death benefit by age, to ' + last,
          xTicks: [first].concat([50, 60].filter(function (x) { return x > first + 2 && x < last - 2; }), [last]),
          marker: { x: pts[0].age, y: pts[0].db }, band: first < r.deathAge ? [r.deathAge, last, 'From ' + r.deathAge] : null });
      },
      summary: function (v, r) {
        return 'Defined benefit if leaving at ' + r.age + ': about ' + money(r.db) + ' (' + money(r.salary) + ' × ' + (Math.round(r.service * 100) / 100) + ' years × LSF ' + pct2(r.lsf) + ' × ASF ' + pct2(r.asf) + ' × ACF ' + pct2(r.acf) + (r.pre ? '; apportioned Benefit Salary, joined before 2015' : '') + (r.extras ? '; plus ' + money(r.extras) + ' for service before 2002' : '') + '), plus the accumulation component. ' +
          'Inbuilt death benefit about ' + money(r.death.paid) + '. Temporary incapacity or disablement about ' + money(r.monthly) + ' a month. Estimate only: the benefit statement and online account show the member’s figures.';
      }
    },
    dbdreduce: {
      intro: 'A payment from the defined benefit component puts a reduction factor on Benefit Service for every later calculation. The disablement lump sum takes off 5 years and cuts the disablement income from 60% to 55%. A family law split, hardship or compassionate payment takes off its share: amount paid ÷ defined benefit component × Benefit Service.',
      fields: [{ k: 'kind', label: 'Payment', kind: 'choice', options: [['disable', 'Disablement lump sum'], ['split', 'Split, hardship or compassionate']], dflt: 'disable' },
        { k: 'amount', label: 'Amount paid (split, hardship or compassionate)', ph: 'e.g. 75000' },
        { k: 'salary', label: 'Benefit Salary', ph: 'apportioned if joined before 2015' }, { k: 'service', label: 'Benefit Service (years)', kind: 'dec', ph: 'e.g. 10' }, { k: 'age', label: 'Age', kind: 'age' },
        { k: 'asf', label: 'Average Service Fraction (%)', kind: 'dec', dflt: '100' }, { k: 'acf', label: 'Average Contribution Factor (%)', kind: 'dec', dflt: '100' },
        { k: 'already', label: 'Reduction factor already on the statement (years)', kind: 'dec', ph: 'usually none' },
        { k: 'laterAge', label: 'Later age to compare', kind: 'number', ph: 'blank: 65' }, { k: 'laterSalary', label: 'Benefit Salary at that age', ph: 'blank: the same' }],
      compute: function (v) {
        var pc = function (x) { return x === '' || x == null ? '' : x / 100; };
        return CompanionCalcs.dbdReduce({ kind: v.kind, amount: v.amount, salary: v.salary, service: v.service, age: v.age, asf: pc(v.asf), acf: pc(v.acf), already: v.already, laterAge: v.laterAge, laterSalary: v.laterSalary }, DATA.rates);
      },
      sources: ['dbd_reduce_years', 'dbd_reduce_future', 'dbd_reduce_min_service', 'dbd_reduce_income_pct', 'dbd_reduce_regs', 'dbd_disable_lump', 'dbd_income_pct', 'dbd_disable_age', 'dbd_split_factor', 'dbd_split_inbuilt', 'dbd_reduce_adds', 'dbd_disable_tax', 'dbd_disable_offset', 'dbd_lsf'],
      out: function (v, r) {
        var y = function (n) { n = Math.round(n * 100) / 100; return n + (n === 1 ? ' year' : ' years'); }, dis = r.kind === 'disable';
        if (!r.ok) return '<div class="calc-block"><span class="label">Disablement lump sum</span><p class="warn-line">' + (r.why === 'age'
          ? 'From ' + r.endAge + ' the disablement entitlement is only the leaving service benefit: there’s no lump sum option.'
          : 'Needs at least ' + y(r.minService) + ' of Benefit Service when the disablement benefit starts.') + '</p>' + (r.why === 'age' ? '' : row('Monthly income without the lump sum', money(r.monthlyFull))) + '</div>';
        var f = function (sal, n, red, lsf) { return money(sal) + ' × (' + y(n) + ' − ' + y(red) + ') × ' + pct2(lsf) + ' × ASF × ACF'; };
        return '<div class="calc-block"><span class="label">Reduction factor</span><div class="headline"><b>' + y(r.factor) + '</b><span>' + (dis ? 'off Benefit Service, for a lump sum of ' + money(r.paid) : 'off Benefit Service: ' + money(r.paid) + ' ÷ ' + money(r.before) + ' × ' + y(r.service - r.already)) + '</span></div>' +
          (r.over ? '<p class="warn-line">More than the defined benefit component: worked out on ' + money(r.before) + '.</p>' : '') +
          (r.already ? row('With the ' + y(r.already) + ' already on the statement', y(r.total)) : '') +
          (dis ? row('Lump sum: Benefit Salary × ASF', money(r.paid)) : '') +
          '<p class="meta">' + (dis ? 'Needs at least ' + y(r.minService) + ' of Benefit Service when the benefit starts. Lump sum tax on the taxable component: under 60, the lower of the marginal rate and 22%; from 60, none.' : 'Temporary incapacity and disablement benefits don’t change. The death benefit is lower.') + '</p></div>' +
          '<div class="calc-block"><span class="label">Defined benefit now</span><div class="headline">' + tw('dbrAfter', r.after) + '<span>down from ' + money(r.before) + '</span></div><div class="ch-host" id="ch-dbr"></div>' +
          '<p class="detail">' + f(r.salary, r.service, r.total, r.lsf) + '</p>' + (dis ? '<p class="meta">The inbuilt death benefit is lower too.</p>' : '') + '</div>' +
          (dis ? '<div class="calc-block"><span class="label">Disablement income to ' + r.endAge + '</span><div class="headline">' + tw('dbrMonthly', r.monthly) + '<span>a month, down from ' + money(r.monthlyFull) + '</span></div>' +
            row('Without the lump sum', pct2(r.pctFull) + ' × Benefit Salary × ASF') + row('With the lump sum', pct2(r.pct) + ' × Benefit Salary × ASF') + row('Less each month', money(r.monthlyLess)) +
            '<p class="meta">Payments are indexed to CPI each 1 July. Under 60, taxed at the marginal rate less a 15% offset.</p></div>' : '') +
          '<div class="calc-block"><span class="label">Defined benefit at ' + r.laterAge + '</span><div class="headline">' + tw('dbrLater', r.laterWith) + '<span>' + money(r.laterWithout - r.laterWith) + ' less than ' + money(r.laterWithout) + '</span></div>' +
          '<p class="detail">' + f(r.laterSalary, r.laterService, r.total, r.laterLsf) + '</p><div class="ch-host" id="ch-dbr-age"></div>' +
          '<p class="meta">{{dbd-reduce-later:Service keeps counting at full contributions}}; the chart keeps today’s salary. Solid: with the payment. Dashed: without. {{dbd-reduce-pre2015:Joined before 2015}}: an approximation, so ask for a quote.</p></div>';
      },
      charts: function (v, r) {
        if (!r.ok) return;
        CompanionCharts.meter($('ch-dbr'), { fmt: money, label: 'Defined benefit after the reduction factor', max: r.before,
          parts: [{ value: r.after, label: 'Defined benefit left', cls: 'ch-p1' }, { value: r.before - r.after, label: 'Taken off by the reduction factor', cls: 'ch-p3' }] });
        var host = $('ch-dbr-age'), pts = r.byAge;
        if (pts.length < 2) { host.innerHTML = ''; host._chart = null; return; }
        var first = pts[0].age, last = pts[pts.length - 1].age;
        CompanionCharts.line(host, { points: pts.map(function (p) { return [p.age, p.with]; }), points2: pts.map(function (p) { return [p.age, p.without]; }), names: ['With', 'Without'],
          fx: function (x) { return 'Age ' + x; }, fy: money, label: 'Defined benefit by age with and without the payment, to ' + last,
          xTicks: [first].concat([50, 60].filter(function (x) { return x > first + 2 && x < last - 2; }), [last]), marker: { x: pts[0].age, y: pts[0].with } });
      },
      summary: function (v, r) {
        var y = Math.round(r.factor * 100) / 100;
        if (!r.ok) return r.why === 'age' ? 'Disablement lump sum: not available from ' + r.endAge + '.' : 'Disablement lump sum: needs at least ' + r.minService + ' years of Benefit Service.';
        return (r.kind === 'disable' ? 'Disablement lump sum about ' + money(r.paid) + ': ' + y + ' years off Benefit Service, and income of ' + money(r.monthly) + ' a month instead of ' + money(r.monthlyFull) + '. '
          : 'Payment of ' + money(r.paid) + ' from the defined benefit: reduction factor ' + y + ' years. ') +
          'Defined benefit ' + money(r.before) + ' → ' + money(r.after) + ' now; at ' + r.laterAge + ', ' + money(r.laterWith) + ' instead of ' + money(r.laterWithout) + '. The death benefit is lower too. Estimate only: the reduction factor is on the member’s statement.';
      }
    },
    ntc: {
      intro: 'For DBD members, a notional amount of the defined benefit contributions (notional taxed contributions, NTCs) counts towards the concessional cap, with before-tax contributions to the accumulation component. Enter the NTCs from the online account, or leave them blank to estimate them from salary.',
      fields: [{ k: 'ntc', label: 'Notional taxed contributions this year', ph: 'from the online account; blank: estimate' },
        { k: 'salary', label: 'Full-time super salary at 1 July', ph: 'for the estimate, e.g. 100000' }, { k: 'share', label: 'Full-time share this year (%)', kind: 'dec', dflt: '100' },
        { k: 'joined', label: 'Joined the DBD', kind: 'choice', options: [['a', 'Before 1990'], ['b', '1990 to June 1998'], ['c', 'July 1998 to 11 May 2009'], ['d', '12 May 2009 or later'], ['w', 'Transferred from WEHI (2003)']], dflt: 'd' },
        { k: 'employer', label: 'Employer contributions', kind: 'choice', options: [['17', '17%'], ['14', '14%']], dflt: '17' },
        { k: 'paid', label: 'Member contributions paid', kind: 'choice', options: [['before', 'Before tax'], ['after', 'After tax']], dflt: 'before' },
        { k: 'level', label: 'Member contributions (%)', kind: 'dec', ph: 'blank: full, 8.25% before or 7% after tax' },
        { k: 'accEmployer', label: 'Employer contributions to the accumulation component', ph: 'blank: 3% if 17% employer and full contributions' },
        { k: 'sacrifice', label: 'Salary sacrifice', ph: 'optional' }, { k: 'personal', label: 'Personal contributions to be claimed', ph: 'optional' }],
      compute: function (v) {
        var o = {}, pc = function (x) { return x === '' || x == null ? '' : x / 100; };
        Object.keys(v).forEach(function (k) { o[k] = v[k]; });
        o.share = pc(v.share); o.level = pc(v.level);
        return CompanionCalcs.ntc(o, DATA.rates);
      },
      sources: ['cc_cap', 'ntc', 'ntc_lower', 'ntc_multiplier', 'ntc_rates_17', 'ntc_rates_14', 'ntc_less_after_tax', 'ntc_grandfather', 'ntc_lost', 'dbd_employer_acc', 'ntc_rates_wehi', 'ntc_option_reduce', 'ntc_option_after', 'dbd_no_release', 'div293_db_deferred'],
      out: function (v, r) {
        return '<div class="calc-block"><span class="label">Concessional contributions</span><div class="headline">' + tw('ntcTotal', r.total) + '<span>of the ' + money(r.cap) + ' cap</span></div>' +
          '<div class="ch-host" id="ch-ntc"></div>' +
          row('Notional taxed contributions counted', money(r.ntc) + (r.capped ? ' ({{ntc-grandfathering:capped}}; ' + money(r.reported) + (r.estimated ? ' estimated)' : ' reported)') : '')) +
          (r.est ? row('{{ntc-estimate:Estimated NTCs}}: ' + r.est.multiplier + ' × ' + pct2(r.est.rate) + ' × ' + money(r.est.salary) + (r.est.share < 1 ? ' × ' + pct2(r.est.share) : '') + (r.est.less ? ' − 1.2 × ' + money(r.est.less / r.est.multiplier) + ' after tax' : ''), money(r.est.ntc) + (r.estimated ? '' : ' (not used)')) : '') +
          row('To the accumulation component', money(r.acc)) +
          (r.over ? '<p class="warn-line">' + money(r.over) + ' over the cap. Excess concessional contributions can be released only from the accumulation component, not the defined benefit interest.</p>'
            : '<p class="meta">' + money(r.left) + ' of room left: salary sacrifice or claimed personal contributions to the accumulation component can use it.</p>') +
          (r.options.length ? '<span class="label">What UniSuper’s options would do</span>' + r.options.map(function (x) {
            return row(x.id === 'reduce' ? 'Member contributions down to 5.25% before tax (the 3% goes to the defined benefit; can’t be undone)' : 'Member contributions at 7% after tax instead (through the employer)', money(x.total) + (x.over ? ', ' + money(x.over) + ' over' : ', within the cap'));
          }).join('') + '<p class="meta">Or less salary sacrifice, or do nothing and be assessed. Which suits the member is for financial advice.</p>' : '') +
          (r.grandfathered && !r.capped ? '<p class="meta">Grandfathered NTCs are capped at the concessional cap; these are under it.</p>' : '') +
          '<p class="meta">NTCs are generally lower than the actual contributions for the defined benefit. Division 293 tax on defined benefit contributions is deferred to a debt account until a benefit is paid. The fund decides which accounts are eligible for grandfathering; the ATO applies the cap. Grandfathering can be lost, for example by leaving and rejoining the DBD. The estimate isn’t for members making half contributions.</p>' +
          '<div class="actions"><button class="btn sm ghost" data-goto-calc="carry">Carry-forward →</button><button class="btn sm ghost" data-goto-calc="div293">Division 293 →</button></div></div>';
      },
      charts: function (v, r) {
        CompanionCharts.meter($('ch-ntc'), { fmt: money, label: 'Notional taxed and accumulation contributions against the concessional cap', max: r.cap,
          parts: [{ value: r.ntc, label: 'Notional taxed contributions', cls: 'ch-p1' }, { value: r.acc, label: 'Accumulation component', cls: 'ch-p2' }],
          marks: [{ value: r.cap, label: money(r.cap) + ' cap' }] });
      },
      summary: function (v, r) {
        return 'Concessional contributions ' + money(r.total) + ' of the ' + money(r.cap) + ' cap: ' + (r.estimated ? 'estimated ' : '') + 'notional taxed contributions ' + money(r.ntc) + (r.capped ? ' (grandfathered, capped from ' + money(r.reported) + ')' : '') + ' plus ' + money(r.acc) + ' to the accumulation component' +
          (r.over ? '; ' + money(r.over) + ' over, releasable only from the accumulation component.' : '; ' + money(r.left) + ' left.');
      }
    },
    tcover: {
      intro: 'Transitioned cover replaces DBD inbuilt benefits with Death, TPD and Income Protection insurance, with no health evidence. It’s automatic on moving to Accumulation 1 if eligible, and has to be applied for on moving to Accumulation 2. Death and TPD are based on the inbuilt death benefit; Income Protection on 85% of salary.',
      fields: [{ k: 'to', label: 'Moving to', kind: 'choice', options: [['1', 'Accumulation 1'], ['2', 'Accumulation 2']], dflt: '1' },
        { k: 'salary', label: 'Benefit Salary', ph: 'apportioned if joined before 2015' }, { k: 'pay', label: 'Salary last reported by the employer', ph: 'blank: the same' }, { k: 'age', label: 'Age', kind: 'age' },
        { k: 'asf', label: 'Service Fraction or ASF, the greater (%)', kind: 'dec', dflt: '100' }, { k: 'sex', label: 'Sex at birth', kind: 'choice', options: [['m', 'Male'], ['f', 'Female']], dflt: 'm' },
        { k: 'occ', label: 'Occupation classification', kind: 'choice', options: [['white', 'White Collar'], ['pro', 'Professional']], dflt: 'white' },
        { k: 'style', label: 'Death and TPD cover already held', kind: 'choice', options: [['unit', 'None or unitised'], ['fixed', 'Fixed']], dflt: 'unit' }, { k: 'tpd', label: 'TPD cover already held', ph: 'optional' }],
      compute: function (v) { var o = {}; Object.keys(v).forEach(function (k) { o[k] = v[k]; }); o.asf = v.asf === '' || v.asf == null ? '' : v.asf / 100; return CompanionCalcs.transitioned(o, DATA.rates); },
      sources: ['tc_amount', 'tc_round', 'dbd_transitioned_cap', 'dbd_transitioned_tpd', 'tc_over60', 'tc_defer', 'tc_acc2_apply', 'cover_start_age', 'dbd_death_pct', 'cover_per_1000', 'unit_cover', 'ip_units_transitioned', 'ip_salary_pct', 'dbd_transitioned_ip_age', 'ip_premiums', 'professional_factor'],
      out: function (v, r) {
        var occ = r.occ === 1 ? '' : ' × ' + r.occ;
        return '<div class="calc-block"><span class="label">Death and TPD</span>' + (r.death
          ? '<div class="headline">' + tw('tcDeath', r.death) + '<span>' + (r.fixed ? 'fixed cover, rounded up to the next $1,000' : r.units + ' units of Death and of TPD at ' + money(r.unitValue) + ' each') + '</span></div><div class="ch-host" id="ch-tc"></div>' +
            row('{{tc-amount:Inbuilt death amount}}: ' + money(r.salary) + ' × ' + (Math.round(r.to60 * 100) / 100) + ' years to ' + r.deathAge + ' × 21%' + (r.gf === 1 ? '' : ' × ' + pct2(r.gf)), money(r.inbuilt)) +
            (r.fixed ? '' : row(money(Math.min(r.inbuilt, r.cap)) + ' ÷ ' + money(r.unitValue) + ' = ' + r.exact.toFixed(2), r.units + ' units')) +
            (r.capped ? '<p class="warn-line">Limited to ' + money(r.cap) + ' of transitioned cover.</p>' : '') + (r.tpdLimited ? '<p class="warn-line">TPD is limited to ' + money(r.tpd) + ': total TPD cover can’t be more than ' + money(r.tpdCap) + '.</p>' : '')
          : '<p class="warn-line">' + (r.age >= r.deathAge ? 'None from ' + r.deathAge + ': there’s no inbuilt death benefit left to replace. They can apply for cover after the transfer, with health evidence.' : 'Add the Benefit Salary and age.') + '</p>') + '</div>' +
          '<div class="calc-block"><span class="label">Income Protection</span>' + (r.ipOk && r.ipUnits ? '<div class="headline">' + tw('tcIp', r.ipWeekly) + '<span>a week: ' + r.ipUnits + ' units, about ' + money(r.ipMonthly) + ' a month</span></div>' +
            row(money(r.pay) + ' × 85% ÷ 52 ÷ $100 = ' + r.ipExact.toFixed(2), r.ipUnits + ' units' + (r.ipUnits === r.ipMax ? ' (the most)' : '')) +
            '<p class="meta">90-day waiting period, two-year benefit period. Inbuilt benefit now: about ' + money(r.inbuiltMonthly) + ' a month, to 65 for disablement.</p>' + (r.ipNear ? '<p class="warn-line">Only if under 66 and 9 months.</p>' : '')
          : '<p class="warn-line">' + (r.ipOk ? 'Add the salary.' : 'Not available from 66 and 9 months.') + '</p>') + '</div>' +
          '<div class="calc-block"><span class="label">Cost</span><div class="headline"><b>' + cents(r.cost) + '</b><span>a month from the accumulation account</span></div>' +
          (r.death ? row('Death: ' + money(r.death) + ' ÷ $1,000 × ' + cents(r.deathRate) + occ + ' ÷ 12', cents(r.deathCost)) + row('TPD: ' + money(r.tpd) + ' ÷ $1,000 × ' + cents(r.tpdRate) + occ + ' ÷ 12', cents(r.tpdCost)) : '') +
          (r.ipUnits ? row('Income Protection: ' + r.ipUnits + ' × ' + cents(r.ipRate) + occ + ' ÷ 12', cents(r.ipCost)) : '') + '<p class="meta">Before the 15% tax adjustment credited back. Inbuilt benefits had no premium.</p></div>' +
          '<div class="calc-block"><span class="label">Eligibility for Accumulation ' + r.to + '</span><p class="detail">' + (r.to === '1'
            ? 'Automatic if they left DBD eligible employment for reasons other than injury or illness and haven’t asked to defer. Also needed: no transitioned cover before and no opting out of default Death or TPD cover in this membership; no DBD death, disablement or terminal medical condition benefit paid or payable; no income support for injury or illness; no TPD or terminal illness benefit under any policy (for Death and TPD).'
            : 'Only if they apply when electing the transfer: no election, no cover. They can choose Death and TPD, Death only or TPD only. Income Protection also needs no earlier transitioned Income Protection and no approved TPD or terminal medical condition claim.') + ' Income Protection isn’t available in an excluded occupation.</p>' +
          (r.to === '1' && r.young ? '<p class="warn-line">Under 25: only if they’ve elected cover.</p>' : '') + (r.to === '1' ? '<p class="meta">Also needs $6,000 in the account, unless they’ve elected cover.</p>' : '') + '</div>';
      },
      charts: function (v, r) {
        if (r.death) CompanionCharts.meter($('ch-tc'), { fmt: money, label: 'Transitioned Death cover against the inbuilt death amount', max: Math.max(r.death, r.inbuilt), parts: [{ value: Math.min(r.death, r.inbuilt), label: 'Matches the inbuilt amount', cls: 'ch-p1' }, { value: Math.max(0, r.death - r.inbuilt), label: 'From rounding up', cls: 'ch-p2' }, { value: Math.max(0, r.inbuilt - r.death), label: 'Not replaced', cls: 'ch-p3' }] });
      },
      summary: function (v, r) {
        return 'Transitioned cover on moving to Accumulation ' + r.to + ', if eligible: ' + (r.death ? 'Death ' + money(r.death) + ', TPD ' + money(r.tpd) : 'no Death or TPD') + (r.ipUnits ? ', Income Protection ' + r.ipUnits + ' units (' + money(r.ipWeekly) + ' a week, 90-day wait, two years)' : ', no Income Protection') + '. About ' + cents(r.cost) + ' a month. ' + (r.to === '1' ? 'Automatic on transfer; not if deferring.' : 'Must be applied for on the transfer form.') + ' Estimate only.';
      }
    },
    dbdfuture: {
      intro: 'An estimate of the defined benefit later on. Enter the member’s figures now, then pick what happens next: keep working as now, leave and defer, or work differently (part time, another salary or other contributions). Every path is worked out to the same age, so they can be compared. The member’s benefit statement and online account have UniSuper’s own figures.',
      fields: [{ kind: 'head', n: '1', label: 'Now', note: 'From the benefit statement or online account.' },
        { k: 'salary', label: 'Benefit Salary (five-year)', ph: 'e.g. 95000' }, { k: 'service', label: 'Benefit Service (years)', kind: 'dec', ph: 'e.g. 15' },
        { k: 'age', label: 'Age', kind: 'age' }, { k: 'asf', label: 'Average Service Fraction (%)', kind: 'dec', dflt: '100' }, { k: 'acf', label: 'Average Contribution Factor (%)', kind: 'dec', dflt: '100' },
        { k: 'sfNow', label: 'Service Fraction now (%)', kind: 'dec', dflt: '100', ph: '100 = full time' },
        { k: 'employer', label: 'Employer contributions', kind: 'choice', options: [['17', '17%'], ['14', '14%']], dflt: '17' },
        { k: 'level', label: 'Member contributions now (% after tax)', kind: 'dec', ph: 'blank: full contributions' },
        { k: 'preYears', label: 'Years of service before 1 January 2015', kind: 'dec', ph: 'blank: joined since' }, { k: 'salary3', label: 'Three-year Benefit Salary', ph: 'only if they joined before 2015' }, { k: 'pre2002', label: 'Years of service before 1 January 2002', kind: 'dec', ph: 'blank: joined since' },
        { kind: 'head', n: '2', label: 'What happens next' },
        { k: 'scenario', label: 'Path', kind: 'choice', options: [['continue', 'Keep working as now'], ['defer', 'Leave and defer'], ['change', 'Work differently']], dflt: 'continue' },
        { k: 'takeAge', label: 'Benefit taken at age', kind: 'number', dflt: '65', show: function (v) { return v.scenario !== 'defer'; } },
        { k: 'leaveAge', label: 'Leave at age', kind: 'number', ph: 'blank: now', show: function (v) { return v.scenario === 'defer'; } },
        { k: 'deferYears', label: 'Defer for (years)', kind: 'dec', dflt: '5', show: function (v) { return v.scenario === 'defer'; } },
        { k: 'fromAge', label: 'From age', kind: 'number', ph: 'blank: now', show: function (v) { return v.scenario === 'change'; } },
        { k: 'sf', label: 'Service Fraction from then (%)', kind: 'dec', ph: 'blank: as now; 60 = three days a week', show: function (v) { return v.scenario === 'change'; } },
        { k: 'newSalary', label: 'Full-time salary from then (today’s dollars)', ph: 'blank: the same', show: function (v) { return v.scenario === 'change'; } },
        { k: 'newLevel', label: 'Member contributions from then (% after tax)', kind: 'dec', ph: 'blank: as now', show: function (v) { return v.scenario === 'change'; } },
        { k: 'cutWay', label: 'A lower salary counts as', kind: 'choice', options: [['nothing', 'The lower salary'], ['keep', 'Contributions on the old salary'], ['fraction', 'A lower Service Fraction']], dflt: 'nothing', show: function (v) { return v.scenario === 'change'; } },
        { kind: 'head', n: '3', label: 'Assumptions' },
        { k: 'growth', label: 'Salary growth while working (% a year)', kind: 'dec', dflt: '3.5' }, { k: 'cpi', label: 'CPI (% a year)', kind: 'dec', dflt: '2.5' }],
      compute: function (v) {
        var o = {}, pc = function (x) { return x === '' || x == null ? '' : x / 100; };
        Object.keys(v).forEach(function (k) { o[k] = v[k]; });
        ['asf', 'acf', 'sfNow', 'sf', 'level', 'newLevel', 'growth', 'cpi'].forEach(function (k) { o[k] = pc(v[k]); });
        return CompanionCalcs.dbdFuture(o, DATA.rates);
      },
      sources: ['dbd_lsf', 'dbd_cf', 'dbd_salary_years', 'dbd_salary3_years', 'dbd_salary5_max', 'dbd_pre2015', 'actu_salary', 'actu_cpi', 'dbd_cut_keep', 'dbd_cut_fraction', 'dbd_defer_grows', 'dbd_defer_cpi', 'dbd_defer_zero', 'dbd_defer_75', 'dbd_improve_pct', 'dbd_supp_deed'],
      out: function (v, r) {
        var yrs = function (n) { n = Math.round(n * 100) / 100; return n + (n === 1 ? ' year' : ' years'); }, T = r.takeAge, P = r.paths;
        var name = fbeNames(r), html = '<div class="calc-block"><span class="label">' + esc(name[r.scenario]) + ': taken at ' + T + '</span><div class="headline">' + tw('fuDb', r.db) + '<span>about ' + money(r.real) + ' in today’s dollars</span></div>' +
          dbFormula(r.x, false) + '<p class="meta">' + fbeHow(r) + '</p><div class="ch-host" id="ch-fu"></div>' +
          '<p class="meta">Solid: the benefit if taken at each age on this path. Dashed: in today’s dollars. Plus the accumulation component.</p></div>';
        // Every path at the same age; picking one shows it.
        var cmp = function (key) {
          var p = P[key], diff = key === r.scenario ? '' : (p.db >= r.db ? '+' : '−') + money(Math.abs(p.db - r.db));
          return '<tr' + (key === r.scenario ? ' class="on"' : '') + '><th scope="row"><button type="button" class="link" data-seg="cf-scenario" data-val="' + key + '">' + esc(name[key]) + '</button></th><td>' + money(p.db) + '</td><td>' + money(p.real) + '</td><td>' + diff + '</td></tr>';
        };
        html += '<div class="calc-block"><span class="label">Each path, taken at ' + T + '</span><table class="fx-table"><thead><tr><th>Path</th><th>Benefit</th><th>Today’s $</th><th>Against this</th></tr></thead><tbody>' +
          '<tr><th scope="row">Leaving now, at ' + r.age + '</th><td>' + money(r.now) + '</td><td>' + money(r.now) + '</td><td>' + (r.now >= r.db ? '+' : '−') + money(Math.abs(r.now - r.db)) + '</td></tr>' +
          ['continue', 'defer'].concat(r.changed || r.scenario === 'change' ? ['change'] : []).map(cmp).join('') + '</tbody></table>' +
          '<p class="meta">Leave and defer: ' + (r.leaveAge > r.age ? 'working as now to ' + r.leaveAge : 'leaving now') + ', then deferred to ' + T + '.' + (r.changed && r.scenario !== 'change' ? ' Work differently: as set under that path.' : '') + '</p></div>';
        if (r.cut && r.scenario === 'change') {
          var o = r.options, opt = function (k, label, why) { return row(label + (r.cutWay === k ? ' (used above)' : ''), money(o[k].take)) + '<p class="meta">' + why + '</p>'; };
          html += '<div class="calc-block"><span class="label">Salary cut to ' + money(r.newSalary) + ' from ' + r.fromAge + '</span>' +
            opt('keep', 'Contributions on the old salary', 'The employer keeps contributing on the old salary, or the member pays the difference. Arranged when the salary changes.') +
            opt('fraction', 'A lower Service Fraction', 'Average Service Fraction at ' + T + ': ' + pct2(o.fraction.asf) + '. The member asks when the benefit becomes payable.') +
            opt('nothing', 'The lower salary', 'It comes into the five-year (and three-year) Benefit Salary. Only the last ' + r.window + ' years count.') +
            '<p class="meta">{{dbd-cut:The lower salary runs from ' + r.fromAge + ' until the benefit is taken}}. UniSuper suggests financial advice before choosing.</p></div>';
        }
        if (r.scenario === 'defer' && r.deferred > 0) html += '<div class="calc-block"><span class="label">Deferring also means</span><p class="detail">No inbuilt benefits and no transitioned cover later. Death and TPD cover already held can continue. The member stays in the DBD, keeps any NTC grandfathering and (joined before July 1998) the Defined Benefit Indexed Pension. They can move to Accumulation 1 at any time until they start another DBD eligible role. At ' + r.deferAt + ' the defined benefit is deferred if it hasn’t been already.</p></div>';
        if (T > r.deferAt) html += '<p class="warn-line">At ' + r.deferAt + ' the defined benefit is deferred: this estimate keeps it building to ' + T + '.</p>';
        return html + '<div class="actions"><button class="btn sm ghost" data-goto-calc="dbd">The formula and inbuilt benefits now →</button><button class="btn sm ghost" data-goto-calc="dbip">As an indexed pension →</button></div>';
      },
      charts: function (v, r) {
        var host = $('ch-fu'), pts = r.byAge;
        if (pts.length < 2) { host.innerHTML = ''; host._chart = null; return; }
        var first = pts[0].age, last = pts[pts.length - 1].age, mid = r.scenario === 'defer' ? r.leaveAge : r.scenario === 'change' ? r.fromAge : null;
        CompanionCharts.line(host, { points: pts.map(function (p) { return [p.age, p.db]; }), points2: pts.map(function (p) { return [p.age, p.real]; }), names: ['Benefit', 'Today’s $'],
          fx: function (x) { return 'Age ' + x; }, fy: money, label: 'Defined benefit by age, to ' + last,
          xTicks: [first].concat(mid != null && mid > first + 1 && mid < last - 1 ? [mid] : [], [last]),
          marker: { x: last, y: pts[pts.length - 1].db },
          band: r.scenario === 'defer' && r.deferred > 0 ? [r.leaveAge, last, 'Deferred'] : r.scenario === 'change' && r.changed ? [r.fromAge, last, 'Working differently'] : null });
      },
      summary: function (v, r) {
        var name = fbeNames(r), P = r.paths;
        return name[r.scenario] + ', taken at ' + r.takeAge + ': about ' + money(r.db) + ' (' + money(r.real) + ' in today’s dollars), against ' + money(r.now) + ' if leaving now. ' + plain(fbeHow(r)) + '. ' +
          'At ' + r.takeAge + ': ' + ['continue', 'defer'].concat(r.changed ? ['change'] : []).filter(function (k) { return k !== r.scenario; }).map(function (k) { return name[k].toLowerCase() + ' ' + money(P[k].db); }).join('; ') + '. ' +
          'Plus the accumulation component. Estimate only: the benefit statement and online account show UniSuper’s figures.';
      }
    },
    dbdvs: {
      intro: 'The return after fees and tax that the same contributions would need in Accumulation 2 to match the defined benefit, from joining the DBD to leaving. It’s arithmetic on the figures entered, not a recommendation: which account suits a member is for financial advice.',
      fields: [{ k: 'salary', label: 'Full-time salary now', ph: 'e.g. 100000' }, { k: 'joinAge', label: 'Age at joining the DBD', kind: 'number', dflt: '35' }, { k: 'years', label: 'Years until leaving', kind: 'number', dflt: '20' },
        { k: 'growth', label: 'Salary growth (% a year)', kind: 'dec', dflt: '3.5' }, { k: 'ret', label: 'Accumulation return after fees and tax (% a year)', kind: 'dec', ph: 'blank: break-even only' }, { k: 'asf', label: 'Average Service Fraction (%)', kind: 'dec', dflt: '100' }],
      compute: function (v) {
        var pc = function (x) { return x === '' || x == null ? '' : x / 100; };
        return CompanionCalcs.dbdVs({ salary: v.salary, age: v.joinAge, years: v.years, growth: pc(v.growth), ret: pc(v.ret), asf: pc(v.asf) }, DATA.rates);
      },
      sources: ['dbd_employer_db', 'dbd_member_full', 'contributions_tax', 'dbd_lsf', 'dbd_salary_years', 'actu_salary'],
      out: function (v, r) {
        if (!r.salary) return '<p class="meta">Add the salary.</p>';
        return '<div class="calc-block"><span class="label">Break-even return</span><div class="headline"><b>' + (r.breakEven * 100).toFixed(1) + '%</b><span>a year after fees and tax, over ' + r.years + (r.years === 1 ? ' year' : ' years') + '</span></div>' +
          row('Defined benefit at ' + (r.age + r.years), money(r.db)) + row('Contributions behind it (14% less tax, plus 7%)', money(r.paidIn)) + (r.acc == null ? '' : row('Accumulation 2 at ' + pct2(r.ret) + ' a year', money(r.acc))) + '<div class="ch-host" id="ch-vs"></div>' +
          '<p class="meta">{{dbd-vs:Full contributions and steady figures throughout}}. Solid: defined benefit.' + (r.acc == null ? '' : ' Dashed: Accumulation 2.') + '</p></div>' +
          '<div class="calc-block"><span class="label">Not in the figures</span><p class="detail">The DBD also has inbuilt benefits with no premium, and Clause 34 risk. Accumulation 2 has investment choice and market risk, and cover is paid for. The extra 3% from 17% employers goes to accumulation either way. The switch to Accumulation 2 is open for two years from joining and can’t be undone.</p></div>';
      },
      charts: function (v, r) {
        var host = $('ch-vs'), pts = r.byYear; if (!host) return;
        if (pts.length < 2) { host.innerHTML = ''; host._chart = null; return; }
        var o = { points: pts.map(function (p) { return [p.year, p.db]; }), fx: function (x) { return 'Year ' + x; }, fy: money, label: 'Defined benefit by years in the DBD', xTicks: [1, r.years], marker: { x: r.years, y: r.db } };
        if (r.acc != null) { o.points2 = pts.map(function (p) { return [p.year, p.acc]; }); o.names = ['DBD', 'Acc 2']; }
        CompanionCharts.line(host, o);
      },
      summary: function (v, r) { return 'Over ' + r.years + ' years from ' + r.age + ', the same contributions in Accumulation 2 would need about ' + (r.breakEven * 100).toFixed(1) + '% a year after fees and tax to match a defined benefit of about ' + money(r.db) + ' (salary growth ' + pct2(r.growth) + '). Arithmetic only, not a recommendation.'; }
    },
    dbdadded: {
      intro: 'Until 1 July 1998, DBD members could buy additional service. It’s worth the greater of the purchase amount with DBD investment returns and its value under the DBD formula. UniSuper quotes the greater value in the online account and benefit statement.',
      fields: [{ k: 'account', label: 'Purchase amount with investment returns', ph: 'from UniSuper' }, { k: 'years', label: 'Additional service (years)', kind: 'dec', ph: 'e.g. 2' },
        { k: 'salary', label: 'Benefit Salary', ph: 'three-year, e.g. 100000' }, { k: 'age', label: 'Age', kind: 'age' }, { k: 'asf', label: 'Average Service Fraction (%)', kind: 'dec', dflt: '100' }],
      compute: function (v) { return CompanionCalcs.dbdAdded({ account: v.account, years: v.years, salary: v.salary, age: v.age, asf: v.asf === '' || v.asf == null ? '' : v.asf / 100 }, DATA.rates); },
      sources: ['dbd_added_greater', 'dbd_lsf', 'dbip_pf'],
      out: function (v, r) {
        return '<div class="calc-block"><span class="label">Value of the additional service</span><div class="headline">' + tw('addV', r.value) + '<span>' + (r.uses === 'account' ? 'the purchase amount with returns' : 'the DBD formula (the safety net)') + '</span></div><div class="ch-host" id="ch-add"></div>' +
          row('Purchase amount with returns', money(r.account)) + row('{{dbd-added:Formula}}: ' + money(r.salary) + ' × ' + r.years + ' years × ' + pct2(r.lsf) + ' × ' + pct2(r.asf), money(r.formula)) +
          (r.canPension ? row('As an indexed pension, a year', money(r.pension)) : '') + '<p class="meta">Can go down when DBD investment returns are negative, but never below the formula value.</p></div>';
      },
      charts: function (v, r) { CompanionCharts.meter($('ch-add'), { fmt: money, label: 'Formula value and the extra from investment returns', max: r.value, parts: [{ value: Math.min(r.formula, r.value), label: 'Formula value', cls: 'ch-p1' }, { value: r.value - Math.min(r.formula, r.value), label: 'Extra from investment returns', cls: 'ch-p2' }] }); },
      summary: function (v, r) { return 'Additional service: about ' + money(r.value) + ', the greater of ' + money(r.account) + ' (purchase amount with returns) and ' + money(r.formula) + ' (DBD formula). Estimate only: the benefit statement shows UniSuper’s figure.'; }
    },
    dbip: {
      intro: 'The Defined Benefit Indexed Pension a year by start age, for members who joined the DBD before 1 July 1998 and have stayed in it. Division B for all of them; those who joined before 1990 choose Division A or B. It’s paid for life and indexed to CPI. All or part can be taken. UniSuper gives a personalised quote.',
      fields: [{ k: 'joined', label: 'Joined the DBD', kind: 'choice', options: [['b', '1990 to June 1998'], ['a', 'Before 1990']], dflt: 'b' },
        { k: 'start', label: 'Age the pension starts', kind: 'number', dflt: '65', ph: '55 to 75' }, { k: 'take', label: 'Share taken as a pension (%)', kind: 'dec', dflt: '100' },
        { k: 'salary3', label: 'Three-year Benefit Salary at the start', ph: 'e.g. 75000' }, { k: 'salary5', label: 'Five-year Benefit Salary at the start', ph: 'e.g. 72000' },
        { k: 'pre', label: 'Years in the DBD before 1 January 2015', kind: 'dec', ph: 'e.g. 20' }, { k: 'post', label: 'Years from 1 January 2015 to 65', kind: 'dec', ph: 'moved to the start age' },
        { k: 'pre2000', label: 'Years in the DBD before 1 December 2000', kind: 'dec', ph: 'e.g. 5' },
        { k: 'asf', label: 'Average Service Fraction (%)', kind: 'dec', dflt: '100' }, { k: 'asf03', label: 'Average Service Fraction at 31 December 2003 (%)', kind: 'dec', ph: 'blank: the same' },
        { k: 'acf', label: 'Average Contribution Factor (%)', kind: 'dec', dflt: '100' }],
      compute: function (v) {
        var pc = function (x) { return x === '' || x == null ? '' : x / 100; };
        return CompanionCalcs.dbIndexed({ joined: v.joined, start: v.start, take: pc(v.take), salary3: v.salary3, salary5: v.salary5, pre: v.pre, post: v.post, pre2000: v.pre2000, asf: pc(v.asf), asf03: pc(v.asf03), acf: pc(v.acf) }, DATA.rates);
      },
      sources: ['dbip_who', 'dbip_div_a', 'dbip_factor', 'dbip_pf', 'dbip_accrual', 'dbip_accrual_years', 'dbip_accrual_after', 'dbip_early_months', 'dbip_early_pct', 'dbip_pf_after', 'dbip_supp_pct', 'dbip_part_lump', 'dbip_commute', 'dbd_improve_pct', 'dbd_salary5_max', 'dbip_other_ages', 'special_value_factor'],
      out: function (v, r) {
        if (!r.ok) return '<p class="warn-line">' + (r.start < r.minAge ? 'The earliest pension factor is for ' + r.minAge + '.' : 'Over ' + r.maxAge + ', the Trustee sets the factor with the Actuary’s advice: ask for a quote.') + '</p>';
        var y = function (n) { n = Math.round(n * 100) / 100; return n + (n === 1 ? ' year' : ' years'); }, part = r.take < 1;
        var block = function (name, x, l1, l2) {
          return '<div class="calc-block"><span class="label">Division ' + name + '</span><div class="headline">' + tw('dbip' + name, x.taken) + '<span>a year from ' + r.start + ', about ' + money(x.taken / 12) + ' a month</span></div><div class="ch-host" id="ch-dbip-' + name + '"></div>' +
            (part ? row('{{dbip-lump:Lump sum for the other ' + pct2(1 - r.take) + '}}', money(x.lump)) + row('Full pension, a year', money(x.total)) : '') +
            row('Service before 2015: ' + l1, money(x.pre)) + row('Service from 2015: ' + l2, money(x.post)) +
            row('Supplementary: ' + money(r.salary3) + ' × ' + y(r.pre2000) + ' × ' + pct2(r.suppPct) + ' × {{dbip-service:ASF at 2003}} × ' + pct2(r.factor) + ' ÷ ' + pct2(r.lsf), money(r.supp)) +
            row('All as a lump sum instead', money(x.lumpFull)) + '</div>';
        };
        var adj = r.a && r.a.method !== 'at65' ? ' × ' + pct2(r.a.adjust) + (r.a.method === 'simple' ? ' (4% a year before 65)' : r.a.method === 'months' ? ' (' + r.a.months + ' months before 65)' : ' (after 65)') : '', flat = r.a && r.a.method === 'simple';
        return (r.a ? block('A', r.a, flat ? 'the lesser formula' + adj : money(r.salary3) + ' × ' + pct2(r.a.pctPre) + ' × ACF' + adj, flat ? 'the same' : money(r.salary5) + ' × ' + pct2(r.a.pctPost) + ' × ACF' + adj) : '') +
          block('B', r.b, money(r.salary3) + ' × ' + y(r.pre) + ' × ' + pct2(r.factor) + ' × ASF × ACF', money(r.salary5) + ' × ' + y(r.post) + ' × ' + pct2(r.factor) + ' × ASF × ACF') +
          '<div class="calc-block"><span class="label">Full pension a year by start age</span><div class="ch-host" id="ch-dbip-age"></div><p class="meta">Same salaries, with service up to each age.' + (r.a ? ' Solid: Division B. Dashed: Division A.' : '') + ' The member must also meet a condition: permanently retired after preservation age, left employment after 60, or 65.</p></div>' +
          '<div class="calc-block"><span class="label">For the transfer balance cap</span>' + row('Special value (' + (r.a ? 'the higher pension' : 'the pension') + ' × 16)', money(r.special)) +
          '<p class="meta">Divisions A and B pay different reversionary benefits. Amounts transferred into the defined benefit before 1 July 1998 need extra calculations.</p>' +
          '<div class="actions"><button class="btn sm ghost" data-goto-calc="dbsurvive">After death: spouse and children →</button><button class="btn sm ghost" data-goto-calc="dbpension">Lifetime pension and the transfer balance cap →</button></div></div>';
      },
      charts: function (v, r) {
        if (!r.ok) return;
        var top = Math.max(r.b.total, r.a ? r.a.total : 0);
        [['A', r.a], ['B', r.b]].forEach(function (d) {
          if (!d[1]) return;
          CompanionCharts.meter($('ch-dbip-' + d[0]), { fmt: money, label: 'Full Division ' + d[0] + ' pension a year', max: top,
            parts: [{ value: d[1].pre, label: 'Service before 2015', cls: 'ch-p1' }, { value: d[1].post, label: 'Service from 2015', cls: 'ch-p2' }, { value: r.supp, label: 'Supplementary benefit', cls: 'ch-p3' }] });
        });
        var o = { points: r.byAge.map(function (p) { return [p.age, p.b]; }), fx: function (x) { return 'Age ' + x; }, fy: money, label: 'Full indexed pension a year by start age', xTicks: [r.minAge, r.endAge, r.maxAge], marker: { x: r.start, y: r.b.total } };
        if (r.a) { o.points2 = r.byAge.map(function (p) { return [p.age, p.a]; }); o.names = ['Division B', 'Division A']; }
        CompanionCharts.line($('ch-dbip-age'), o);
      },
      summary: function (v, r) {
        if (!r.ok) return 'Defined Benefit Indexed Pension: ask UniSuper for a quote at that age.';
        var one = function (x, n) { return money(x.taken) + ' a year under Division ' + n + (r.take < 1 ? ' plus a lump sum of ' + money(x.lump) : ''); };
        return 'Defined Benefit Indexed Pension from ' + r.start + ': about ' + (r.a ? one(r.a, 'A') + ', ' : '') + one(r.b, 'B') + ', for life and indexed to CPI. Estimate only: UniSuper gives a personalised quote.';
      }
    },
    dbsurvive: {
      intro: 'What a Defined Benefit Indexed Pension pays a surviving spouse and dependent children each year. Division A works from the original entitlement, whatever was taken as a lump sum. Division B works from the pension being paid at death.',
      fields: [{ k: 'division', label: 'Division', kind: 'choice', options: [['b', 'Division B'], ['a', 'Division A']], dflt: 'b' }, { k: 'full', label: 'Full pension entitlement a year, with indexation', ph: 'e.g. 25000' }, { k: 'paid', label: 'Pension being paid a year', ph: 'blank: all of it' },
        { k: 'spouse', label: 'Surviving spouse', kind: 'choice', options: [['yes', 'Yes'], ['no', 'No']], dflt: 'yes' }, { k: 'kids', label: 'Dependent children', kind: 'number', dflt: '0' }, { k: 'disabled', label: 'Disabled children', kind: 'number', dflt: '0' }],
      compute: function (v) { return CompanionCalcs.dbSurvivor(v, DATA.rates); },
      sources: ['dbip_spouse_pct', 'dbip_spouse_a', 'dbip_child', 'dbip_disabled_pct'],
      out: function (v, r) {
        return '<div class="calc-block"><span class="label">Paid each year after death</span><div class="headline">' + tw('svTotal', r.total) + '<span>Division ' + r.division + '</span></div><div class="ch-host" id="ch-sv"></div>' +
          (r.hasSpouse ? row('Spouse, for life: ' + pct2(r.spousePct) + ' × ' + money(r.base), money(r.spouse)) : '') +
          (r.kids ? row(r.kids + (r.kids === 1 ? ' dependent child: ' : ' dependent children together: ') + pct2(r.childPct) + ' × ' + money(r.base), money(r.child)) : '') +
          (r.disabled ? row('Disabled child: ' + pct2(r.disabledPct) + ' × ' + money(r.paid) + (r.disabled > 1 ? ' × ' + r.disabled : ''), money(r.disabledPaid)) : '') +
          (r.hasSpouse && r.paid < r.full ? row('Spouse’s pension under Division ' + (r.division === 'A' ? 'B' : 'A') + ', for comparison', money(r.otherSpouse)) : '') +
          (!r.total ? '<p class="meta">Add the pension, and who survives.</p>' : '') +
          '<p class="meta">A child’s pension ends at 18 unless in approved full-time study, and at 25 unless disabled. If the spouse dies later, children move to the higher no-spouse rate. The surviving spouse may be able to commute the pension to a lump sum where the law allows.</p></div>';
      },
      charts: function (v, r) { CompanionCharts.meter($('ch-sv'), { fmt: money, label: 'Pensions after death against the pension being paid', max: Math.max(r.total, r.paid), parts: [{ value: r.spouse, label: 'Spouse', cls: 'ch-p1' }, { value: r.child, label: 'Dependent children', cls: 'ch-p2' }, { value: r.disabledPaid, label: 'Disabled child', cls: 'ch-p3' }], marks: r.paid ? [{ value: r.paid, label: money(r.paid) + ' paid before' }] : [] }); },
      summary: function (v, r) { return 'After death, a Division ' + r.division + ' indexed pension of ' + money(r.paid) + ' a year would pay about ' + money(r.total) + ' a year' + (r.hasSpouse ? ': spouse ' + money(r.spouse) : '') + (r.child ? ', children ' + money(r.child) : '') + (r.disabledPaid ? ', disabled child ' + money(r.disabledPaid) : '') + '. Estimate only.'; }
    },
    dbpension: {
      intro: 'A lifetime pension is a capped defined benefit income stream. Its special value (the annual entitlement × 16) counts towards the transfer balance cap, and income over the defined benefit income cap is half assessable from 60. UniSuper’s is the Defined Benefit Indexed Pension, for members who joined the DBD before 1 July 1998 and have stayed in it.',
      fields: [{ k: 'payment', label: 'First lifetime pension payment', ph: 'e.g. 5753.42' }, { k: 'days', label: 'Days the first payment covers', kind: 'number', dflt: '14', ph: 'e.g. 14' },
        { k: 'abp', label: 'Account-based pension credits', ph: 'optional, e.g. 300000' }],
      compute: function (v) { return CompanionCalcs.dbPension(v, DATA.rates); },
      sources: ['dbip_who', 'special_value_factor', 'tbc_general', 'cdbis_excess', 'db_income_cap', 'db_income_over_pct'],
      out: function (v, r) {
        return '<div class="calc-block"><span class="label">Annual entitlement</span><div class="headline">' + tw('dbpAnnual', r.annual) + '<span>' + cents(r.payment) + ' ÷ ' + r.days + ' days × 365</span></div>' +
          '<div class="ch-host" id="ch-dbp-inc"></div>' +
          (r.overIncomeCap ? '<p class="warn-line">' + money(r.overIncomeCap) + ' a year over the ' + money(r.incomeCap) + ' defined benefit income cap. From 60, half of that (' + money(r.assessable) + ') is assessable income, taxed at the marginal rate.</p>' : '<p class="meta">Under the ' + money(r.incomeCap) + ' defined benefit income cap.</p>') +
          '</div><div class="calc-block"><span class="label">Transfer balance cap</span><div class="headline">' + tw('dbpSpecial', r.special) + '<span>special value: ' + money(r.annual) + ' × ' + r.factor + '</span></div>' +
          '<div class="ch-host" id="ch-dbp-tbc"></div>' +
          (r.abp ? row('Account-based pension credits', money(r.abp)) + row('Total credits', money(r.credits)) : '') +
          (r.excess ? '<p class="warn-line">' + money(r.excess) + ' over the {{tbc-general:general transfer balance cap}}. The excess can’t be commuted from the lifetime pension: the account-based pension may need commuting' + ' (up to ' + money(r.commute) + ')' + ', and excess transfer balance tax may apply.</p>'
            : r.special > r.tbc && !r.abp ? '<p class="meta">Over the cap on its own, but credits only from capped defined benefit income streams don’t make an excess transfer balance.</p>'
            : '<p class="meta">' + money(Math.max(0, r.tbc - r.credits)) + ' under the {{tbc-general:general transfer balance cap}}.</p>') +
          '<p class="meta">The ATO worked example: $5,753.42 for 14 days is $150,000 a year, a special value of $2,400,000.</p><div class="actions"><button class="btn sm ghost" data-goto-calc="dbip">Estimate the pension at 65 →</button></div></div>';
      },
      charts: function (v, r) {
        CompanionCharts.meter($('ch-dbp-inc'), { fmt: money, label: 'Annual entitlement against the defined benefit income cap', max: r.incomeCap,
          parts: [{ value: Math.min(r.annual, r.incomeCap), label: 'Up to the cap', cls: 'ch-p1' }, { value: r.overIncomeCap, label: 'Over the cap', cls: 'ch-p3' }],
          marks: [{ value: r.incomeCap, label: money(r.incomeCap) }] });
        CompanionCharts.meter($('ch-dbp-tbc'), { fmt: money, label: 'Transfer balance credits against the cap', max: r.tbc,
          parts: [{ value: r.special, label: 'Lifetime pension (special value)', cls: 'ch-p1' }, { value: r.abp, label: 'Account-based pension', cls: 'ch-p2' }],
          marks: [{ value: r.tbc, label: money(r.tbc) + ' cap' }] });
      },
      summary: function (v, r) {
        return 'Lifetime pension: annual entitlement ' + money(r.annual) + ' (' + cents(r.payment) + ' ÷ ' + r.days + ' × 365); special value ' + money(r.special) + ' against the ' + money(r.tbc) + ' transfer balance cap' +
          (r.excess ? ', ' + money(r.excess) + ' over with the account-based pension: that pension may need commuting.' : '.') +
          (r.overIncomeCap ? ' ' + money(r.overIncomeCap) + ' a year over the defined benefit income cap (' + money(r.incomeCap) + '): from 60, half of that (' + money(r.assessable) + ') is assessable.' : '');
      }
    }
  };
  // The indexed pension is only for members who joined before 1 July 1998: say so when the join date is later.
  (function (o) {
    SIMPLE.dbip.out = function (v, r) {
      var late = state.joined && state.joined >= '1998-07-01';
      return (late ? '<p class="warn-line">Joined the DBD on ' + P.fmt(CompanionDates.parse(state.joined)) + ': the indexed pension is only for members who joined before 1 July 1998 and have stayed in the DBD.</p>' : '') + o(v, r);
    };
  })(SIMPLE.dbip.out);
  // Years between two dates (to today with no second date), never below 0.
  function yearsFrom(from, to) { return Math.max(0, ((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / (365.25 * 864e5)); }
  // A percentage to two decimal places at most (the DBD factors are quoted that way).
  function pct2(x) { return Math.round(x * 10000) / 100 + '%'; }
  // A payment with its cents (the lifetime pension's first payment), whole dollars when there are none.
  function cents(x) { return x % 1 ? '$' + x.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : money(x); }

  function simpleValues(id) {
    var def = SIMPLE[id], v = state.cf[id] = state.cf[id] || {};
    // Fill blanks from the age box and the DBD join date, without overwriting anything typed.
    def.fields.forEach(function (f) { if (f.kind === 'age' && (v[f.k] == null || v[f.k] === '') && currentAge() != null) v[f.k] = String(currentAge()); });
    var got = state.joinFill[id] = state.joinFill[id] || {}, jf = state.joined && JOIN_FILL[id] ? JOIN_FILL[id](state.joined) : {};
    if (state.joined && JOIN_FILL[id]) {
      Object.keys(jf).forEach(function (k) {
        var f = def.fields.filter(function (x) { return x.k === k; })[0];
        if (!f || jf[k] == null || jf[k] === '' || (v[k] != null && v[k] !== '')) return;
        v[k] = got[k] = typeof jf[k] === 'string' ? jf[k] : f.kind === 'dec' ? String(Math.round(jf[k] * 100) / 100) : String(Math.round(jf[k]));
      });
    }
    if (id === 'caps' && !v.employerRate) v.employerRate = String(DATA.rates.tables.employer_rates.rows[0]);
    def.fields.forEach(function (f) { if (f.dflt != null && (v[f.k] == null || v[f.k] === '')) { v[f.k] = f.dflt; if (f.k in jf) got[f.k] = f.dflt; } });
    return v;
  }
  function parsedValues(id) {
    var v = simpleValues(id), out = {};
    SIMPLE[id].fields.forEach(function (f) {
      if (f.kind === 'head') return;
      var raw = v[f.k];
      out[f.k] = f.kind === 'choice' ? raw : f.kind === 'rate' ? +raw : f.kind === 'age' || f.kind === 'number' ? (raw === '' || raw == null ? '' : parseInt(raw, 10))
        : f.kind === 'dec' ? (raw === '' || raw == null ? '' : parseFloat(raw)) : moneyOrNull(raw);
      if (f.kind !== 'choice' && out[f.k] != null && out[f.k] !== '' && isNaN(out[f.k])) out[f.k] = null;
    });
    // Keep the typed text for the summaries and charts.
    Object.keys(v).forEach(function (k) { out['_' + k] = v[k]; });
    return out;
  }

  // ----- sliders -----
  // Every number box has a slider under it. A slider moves in round steps and latches onto the figures
  // that matter (caps, thresholds, peaks) when it comes within 1.5% of the range (or 1.5 steps).
  function rv(id) { var x = DATA.rates.rates.filter(function (e) { return e.id === id; })[0]; return x ? x.value : null; }
  function bfLimits() { return DATA.rates.tables.bring_forward.rows.map(function (x) { return x.tsb_below; }).filter(Boolean); }
  function bfCaps() { return DATA.rates.tables.bring_forward.rows.map(function (x) { return x.cap; }).filter(Boolean); }
  var SLIDE = {
    'caps.salary': function () { return { min: 0, max: 3000000, knots: INCOME_KNOTS, snaps: [] }; },
    'caps.salarySacrifice': function () { return { min: 0, max: 40000, step: 500, snaps: [rv('cc_cap')] }; },
    'caps.personal': function () { return { min: 0, max: 40000, step: 500, snaps: [rv('cc_cap')] }; },
    'caps.tsb': function () { return { min: 0, max: 3000000, step: 10000, snaps: [rv('carry_forward_tsb')].concat(bfLimits()) }; },
    'caps.carryForward': function () { return { min: 0, max: rv('cc_cap') * rv('carry_forward_years'), step: 500, snaps: [rv('cc_cap')] }; },
    'caps.age': function () { return { min: 14, max: 100, step: 1, snaps: [60, 65, 75], ticksOnly: true }; },
    'caps.ncc': function () { return { min: 0, max: 400000, step: 1000, snaps: bfCaps() }; },
    'topups.income': function () { return { min: 0, max: 100000, step: 500, snaps: [rv('listo_income'), rv('cocontrib_lower'), rv('cocontrib_upper')] }; },
    'topups.ncc': function () { return { min: 0, max: 5000, step: 50, snaps: [rv('cocontrib_max') / rv('cocontrib_rate')] }; },
    'topups.cc': function () { return { min: 0, max: 15000, step: 100, snaps: [Math.round(rv('listo_max') / 0.15 / 100) * 100] }; },
    'spouse.spouseIncome': function () { return { min: 0, max: 60000, step: 100, snaps: [rv('spouse_offset_income'), rv('spouse_offset_cutout')] }; },
    'spouse.contribution': function () { return { min: 0, max: 10000, step: 100, snaps: [rv('spouse_offset_max') / 0.18] }; },
    'div293.income': function () { return { min: 0, max: 3000000, knots: INCOME_KNOTS, snaps: [rv('div293_threshold')] }; },
    'div293.cc': function () { return { min: 0, max: 100000, step: 500, snaps: [rv('cc_cap')] }; },
    'cover.age': function () { var rows = DATA.rates.tables.unit_cover.rows; return { min: rows[0].age, max: rows[rows.length - 1].age, step: 1, snaps: [25, 38, 60, 70], ticksOnly: true }; },
    'cover.units': function () { return { min: 1, max: 40, step: 1, snaps: [10], ticksOnly: true }; },
    'dd.chosen': function () {
      var r = state.ddLast, top = r ? (r.max != null ? r.max : Math.max(r.fullMin * 4, 20000)) : 100000;
      return { min: 0, max: Math.round(top / 10) * 10, step: 10, snaps: r ? [r.proMin, r.fullMin, r.max] : [] };
    },
    // Latches at the lowest salaries that reach 23 units (no health evidence) and 69 units (the most).
    'ip.salary': function () { var at = function (u) { return Math.ceil((u - 1) * rv('ip_unit_value') * 52 / rv('ip_salary_pct') / 1000) * 1000; }; return { min: 0, max: 500000, step: 1000, snaps: [at(rv('ip_units_no_evidence')), at(rv('ip_units_max'))] }; },
    'ip.age': function () { var rows = DATA.rates.tables.ip_premiums.periods['2y']; return { min: rows[0][0], max: rows[rows.length - 1][0], step: 1, snaps: [39, 44, 54, rv('ip_to65_switch')], ticksOnly: true }; },
    'ip.units': function () { return { min: 1, max: rv('ip_units_max'), step: 1, snaps: [rv('ip_units_no_evidence'), rv('ip_units_transitioned')], ticksOnly: true }; },
    'dd.bal': function () { return { min: 0, max: 3000000, step: 5000, snaps: [rv('pension_min_start'), 250000, 500000, 1000000, rv('tbc_general')] }; },
    'carry.tsb': function () { return { min: 0, max: 1000000, step: 5000, snaps: [rv('carry_forward_tsb')] }; },
    'carry.now': function () { return { min: 0, max: 200000, step: 500, snaps: [rv('cc_cap')] }; },
    'bringfwd.tsb': function () { return { min: 0, max: 3000000, step: 10000, snaps: bfLimits() }; },
    'bringfwd.age': function () { return { min: 14, max: 100, step: 1, snaps: [67, 75], ticksOnly: true }; },
    'bringfwd.tsbBefore': function () { return { min: 0, max: 3000000, step: 10000, snaps: [] }; },
    'bringfwd.now': function () { return { min: 0, max: 400000, step: 1000, snaps: bfCaps() }; },
    'deathtax.balance': function () { return { min: 0, max: 3000000, step: 5000, snaps: [] }; },
    // The tax-free component can't be more than the benefit: its slider runs to the benefit entered.
    'deathtax.taxFree': function () { var b = P.parseMoney((state.cf.deathtax || {}).balance); return { min: 0, max: b > 0 ? b : 1000000, step: 1000, snaps: [] }; },
    'deathtax.untaxed': function () { return { min: 0, max: 1000000, step: 1000, snaps: [] }; },
    'deathtax.age': function () { return { min: 14, max: 100, step: 1, snaps: [rv('death_pension_age')], ticksOnly: true }; },
    'deathtax.benage': function () { return { min: 0, max: 100, step: 1, snaps: [18, rv('reversionary_child_age'), rv('death_pension_age')], ticksOnly: true }; },
    'dbd.salary': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'dbd.service': function () { return { min: 0, max: 50, step: 0.5, snaps: [], ticksOnly: true }; },
    'dbd.age': function () { return { min: 18, max: 75, step: 1, snaps: [40, rv('dbd_death_age'), rv('dbd_disable_age')], ticksOnly: true }; },
    'dbd.asf': function () { return { min: 10, max: 100, step: 1, snaps: [50, 100] }; },
    'dbd.acf': function () { return { min: 74.5, max: 100, step: 0.1, snaps: [100] }; },
    // Latches onto the member contribution levels in the PDS table for the chosen employer rate.
    'dbd.level': function () { var t = DATA.rates.tables.dbd_cf[(state.cf.dbd || {}).employer === '14' ? 'e14' : 'e17']; return { min: 0, max: 7, step: 0.05, snaps: t.map(function (x) { return Math.round(x[0] * 10000) / 100; }) }; },
    'dbd.reducedYears': function () { var n = parseFloat((state.cf.dbd || {}).service); return { min: 0, max: n > 0 ? n : 40, step: 0.5, snaps: [], ticksOnly: true }; },
    'dbd.salary3': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'dbd.preYears': function () { var n = parseFloat((state.cf.dbd || {}).service); return { min: 0, max: n > 0 ? n : 40, step: 0.5, snaps: [], ticksOnly: true }; },
    'dbdreduce.amount': function () { return { min: 0, max: 500000, step: 1000, snaps: [] }; },
    'dbdreduce.salary': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'dbdreduce.service': function () { return { min: 0, max: 50, step: 0.5, snaps: [rv('dbd_reduce_min_service')], ticksOnly: true }; },
    'dbdreduce.age': function () { return { min: 18, max: 75, step: 1, snaps: [40, rv('dbd_disable_age')], ticksOnly: true }; },
    'dbdreduce.asf': function () { return { min: 10, max: 100, step: 1, snaps: [50, 100] }; },
    'dbdreduce.acf': function () { return { min: 74.5, max: 100, step: 0.1, snaps: [100] }; },
    'dbdreduce.already': function () { return { min: 0, max: 20, step: 0.5, snaps: [], ticksOnly: true }; },
    'dbdreduce.laterAge': function () { return { min: 18, max: 75, step: 1, snaps: [60, rv('dbd_disable_age')], ticksOnly: true }; },
    'dbdreduce.laterSalary': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'ntc.salary': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'ntc.share': function () { return { min: 10, max: 100, step: 1, snaps: [50, 100] }; },
    'ntc.level': function () { var c = state.cf.ntc || {}, i = c.paid === 'after' ? 0 : 1; return { min: 0, max: i ? 8.25 : 7, step: 0.05, snaps: DATA.rates.tables[c.employer === '14' ? 'ntc_rates_14' : 'ntc_rates_17'].rows.map(function (x) { return Math.round(x[i] * 10000) / 100; }) }; },
    'dbip.salary3': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'dbip.salary5': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'dbip.pre': function () { return { min: 0, max: 45, step: 0.5, snaps: [], ticksOnly: true }; },
    'dbip.post': function () { return { min: 0, max: 40, step: 0.5, snaps: [], ticksOnly: true }; },
    'dbip.pre2000': function () { return { min: 0, max: 35, step: 0.5, snaps: [], ticksOnly: true }; },
    'dbip.asf': function () { return { min: 10, max: 100, step: 1, snaps: [50, 100] }; },
    'dbip.asf03': function () { return { min: 10, max: 100, step: 1, snaps: [50, 100] }; },
    'dbip.acf': function () { return { min: 74.5, max: 100, step: 0.1, snaps: [100] }; },
    'ntc.ntc': function () { return { min: 0, max: 60000, step: 500, snaps: [rv('cc_cap')] }; },
    'ntc.accEmployer': function () { return { min: 0, max: 20000, step: 100, snaps: [] }; },
    'ntc.sacrifice': function () { return { min: 0, max: 40000, step: 500, snaps: [rv('cc_cap')] }; },
    'ntc.personal': function () { return { min: 0, max: 40000, step: 500, snaps: [rv('cc_cap')] }; },
    'tcover.salary': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'dbdfuture.growth': function () { return { min: 0, max: 8, step: 0.1, snaps: [rv('actu_salary') * 100] }; },
    'dbdfuture.cpi': function () { return { min: 0, max: 8, step: 0.1, snaps: [rv('actu_cpi') * 100] }; },
    'dbdfuture.salary': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'dbdfuture.service': function () { return { min: 0, max: 50, step: 0.5, snaps: [], ticksOnly: true }; },
    'dbdfuture.age': function () { return { min: 18, max: 75, step: 1, snaps: [55, 60, 65], ticksOnly: true }; },
    'dbdfuture.asf': function () { return { min: 10, max: 100, step: 1, snaps: [50, 100] }; },
    'dbdfuture.acf': function () { return { min: 74.5, max: 100, step: 0.1, snaps: [100] }; },
    'dbdfuture.sfNow': function () { return { min: 10, max: 100, step: 5, snaps: [50, 60, 80, 100] }; },
    'dbdfuture.sf': function () { return { min: 0, max: 100, step: 5, snaps: [50, 60, 80, 100] }; },
    'dbdfuture.takeAge': function () { return { min: 40, max: 75, step: 1, snaps: [55, 60, 65], ticksOnly: true }; },
    'dbdfuture.leaveAge': function () { return { min: 18, max: 75, step: 1, snaps: [55, 60, 65], ticksOnly: true }; },
    'dbdfuture.deferYears': function () { return { min: 0, max: 20, step: 1, snaps: [5, 10], ticksOnly: true }; },
    'dbdfuture.fromAge': function () { return { min: 18, max: 75, step: 1, snaps: [55, 60, 65], ticksOnly: true }; },
    'dbdfuture.level': function () { var t = DATA.rates.tables.dbd_cf[(state.cf.dbdfuture || {}).employer === '14' ? 'e14' : 'e17']; return { min: 0, max: 7, step: 0.05, snaps: t.map(function (x) { return Math.round(x[0] * 10000) / 100; }) }; },
    'dbdfuture.newLevel': function () { var t = DATA.rates.tables.dbd_cf[(state.cf.dbdfuture || {}).employer === '14' ? 'e14' : 'e17']; return { min: 0, max: 7, step: 0.05, snaps: t.map(function (x) { return Math.round(x[0] * 10000) / 100; }) }; },
    'dbdfuture.newSalary': function () { return { min: 0, max: 400000, step: 1000, snaps: [] }; },
    'dbdvs.years': function () { return { min: 1, max: 40, step: 1, snaps: [10, 20, 30], ticksOnly: true }; },
    'dbdvs.growth': function () { return { min: 0, max: 8, step: 0.1, snaps: [3.5] }; },
    'dbip.start': function () { return { min: 55, max: 75, step: 1, snaps: [60, 65, 70], ticksOnly: true }; },
    'dbip.take': function () { return { min: 0, max: 100, step: 5, snaps: [50] }; },
    'dbsurvive.paid': function () { return { min: 0, max: 200000, step: 500, snaps: [] }; },
    'dbpension.payment': function () { return { min: 0, max: 20000, step: 10, snaps: [] }; },
    'dbpension.days': function () { return { min: 1, max: 31, step: 1, snaps: [7, 14, 28, 30, 31], ticksOnly: true }; },
    'dbpension.abp': function () { return { min: 0, max: 3000000, step: 5000, snaps: [rv('tbc_general')] }; }
  };
  // One slider per past year, latching onto that year's cap (and two and three times it, for bring-forward).
  CC_HIST.rows.forEach(function (row, i) { SLIDE['carry.cy' + i] = function () { return { min: 0, max: 60000, step: 500, snaps: [row.cap] }; }; });
  NCC_HIST.years.forEach(function (h, i) { SLIDE['bringfwd.n' + i] = function () { return { min: 0, max: 400000, step: 1000, snaps: [h.cap, h.cap * 2, h.cap * 3] }; }; });
  // Incomes up to $3 million on a stretched scale: the first 60% of the slider covers $0 to $300,000 in
  // $1,000 steps, so everyday figures stay precise; then $5,000 steps to $1 million, $10,000 steps above.
  var INCOME_KNOTS = [[0, 0, 1000], [0.6, 300000, 5000], [0.85, 1000000, 10000], [1, 3000000, 10000]];
  // Slider position (0 to 1) <-> value, for a stretched scale; a plain scale is a straight line.
  function toValue(cfg, pos) {
    if (!cfg.knots) return cfg.min + pos * (cfg.max - cfg.min);
    for (var i = 1; i < cfg.knots.length; i++) {
      var a = cfg.knots[i - 1], b = cfg.knots[i];
      if (pos <= b[0]) return a[1] + (pos - a[0]) / (b[0] - a[0]) * (b[1] - a[1]);
    }
    return cfg.max;
  }
  function toPos(cfg, v) {
    if (!cfg.knots) return (v - cfg.min) / (cfg.max - cfg.min);
    for (var i = 1; i < cfg.knots.length; i++) {
      var a = cfg.knots[i - 1], b = cfg.knots[i];
      if (v <= b[1]) return a[0] + (v - a[1]) / (b[1] - a[1]) * (b[0] - a[0]);
    }
    return 1;
  }
  function stepAt(cfg, v) {
    if (!cfg.knots) return cfg.step;
    for (var i = cfg.knots.length - 1; i >= 0; i--) if (v >= cfg.knots[i][1]) return cfg.knots[i][2];
    return cfg.knots[0][2];
  }
  // Rounds a value to the slider's step and latches onto a key figure within 1.5% of the slider's
  // length (or 1.5 steps), measured along the slider so a stretched scale behaves the same.
  function latch(cfg, v) {
    var step = stepAt(cfg, v), x = Math.round((v - cfg.min) / step) * step + cfg.min;
    var tolPos = Math.max(0.015, cfg.knots ? 0 : 1.5 * cfg.step / (cfg.max - cfg.min)), at = toPos(cfg, v);
    // Whole years and units are already exact: their key figures are tick marks, not latches.
    if (!cfg.ticksOnly) (cfg.snaps || []).forEach(function (s) { if (s != null && Math.abs(at - toPos(cfg, s)) <= tolPos) x = s; });
    return Math.max(cfg.min, Math.min(cfg.max, x));
  }
  function sliderHtml(key, inputId, value, isMoney) {
    var mk = SLIDE[key];
    if (!mk) return '';
    var cfg = mk(), n = isMoney ? P.parseMoney(value) : parseFloat(value);
    var v = n == null || isNaN(n) ? cfg.min : Math.max(cfg.min, Math.min(cfg.max, n));
    // The slider itself runs 0 to 1000 along its length; values are mapped (stretched where needed).
    return '<input type="range" class="slider" id="sl-' + inputId + '" data-slide="' + key + '" data-for="' + inputId + '" min="0" max="1000" step="any" value="' + Math.round(toPos(cfg, v) * 1000) + '" list="dl-' + inputId + '" aria-label="Slide to set" aria-valuetext="' + (isMoney ? money(v) : v) + '">' +
      '<datalist id="dl-' + inputId + '">' + ticks(cfg) + '</datalist>';
  }
  function ticks(cfg) { return (cfg.snaps || []).filter(function (x) { return x != null; }).map(function (x) { return '<option value="' + Math.round(toPos(cfg, x) * 1000) + '"></option>'; }).join(''); }
  // Keeps a slider and its box together: sliding writes a rounded value into the box (and fires its
  // input handler); typing moves the slider.
  function bindSlider(inputId, isMoney) {
    var sl = $('sl-' + inputId), box = $(inputId);
    if (!sl || !box) return;
    // The settings are read each time: the chosen-amount slider's range follows the calculation.
    var cfg = function () { return SLIDE[sl.getAttribute('data-slide')](); };
    sl.addEventListener('input', function () {
      var c = cfg(), v = latch(c, toValue(c, +sl.value / 1000));
      sl.value = Math.round(toPos(c, v) * 1000);
      sl.setAttribute('aria-valuetext', isMoney ? money(v) : String(Math.round(v * 100) / 100));
      box.value = isMoney ? Math.round(v).toLocaleString('en-AU') : String(Math.round(v * 100) / 100);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    box.addEventListener('input', function () {
      if (document.activeElement === sl) return;
      var n = isMoney ? P.parseMoney(box.value) : parseFloat(box.value);
      var c = cfg();
      if (n != null && !isNaN(n)) sl.value = Math.round(toPos(c, Math.max(c.min, Math.min(c.max, n))) * 1000);
    });
  }

  // Field kinds typed as plain numbers: whole years, counts, and decimals (DBD service and percentages).
  var NOT_MONEY = { age: true, number: true, dec: true };
  // A field shows unless its show(values) says not (fields for one option of a choice).
  function fieldShown(f, v) { return !f.show || f.show(v); }
  function renderSimple(body, id) {
    var def = SIMPLE[id], v = simpleValues(id), shown = def.fields.filter(function (f) { return fieldShown(f, v); });
    var grid = '<div class="form-grid">' +
      shown.map(function (f) {
        // A heading across the form; with a term, pointing at that term in the formula above.
        if (f.kind === 'head') return '<div class="fg-head"' + (f.term ? ' id="cf-h-' + f.term + '"' : '') + '>' + (f.n ? '<span class="fg-n">' + esc(f.n) + '</span>' : '') + '<b>' + esc(f.label) + '</b>' + (f.note ? '<span>' + esc(f.note) + '</span>' : '') + '</div>';
        if (f.kind === 'rate') return '<span class="label">' + esc(f.label) + '</span><div class="cell">' + seg('cf-' + f.k, DATA.rates.tables.employer_rates.rows.map(function (x) { return [String(x), Math.round(x * 100) + '%']; }), v[f.k]) + '</div>';
        if (f.kind === 'choice') return '<span class="label">' + esc(f.label) + '</span><div class="cell">' + seg('cf-' + f.k, f.options, v[f.k]) + '</div>';
        var isMoney = !NOT_MONEY[f.kind];
        return field('cf-' + f.k, esc(f.label), textInput('cf-' + f.k, v[f.k] || '', f.ph || (f.kind === 'age' ? 'e.g. 45' : ''), isMoney || f.kind === 'dec' ? 'decimal' : 'numeric') + sliderHtml(id + '.' + f.k, 'cf-' + f.k, v[f.k] || '', isMoney));
      }).join('') + '</div>';
    // A calculator with a top strip (the DBD formula) has its fields in a box under it.
    body.innerHTML = '<div class="calc-layout"><section class="card"><span class="label">' + esc(CALC_BY_ID[id].group) + '</span><h3>' + esc(CALC_BY_ID[id].title) + '</h3>' +
      '<p class="detail">' + esc(def.intro) + '</p>' +
      (def.top ? '<div id="cf-top" class="cf-top"></div><div class="assume-box"><span class="label">' + esc(def.boxLabel || 'Assumptions') + '</span>' + grid + '</div>' : grid) +
      '<div class="actions"><button type="button" class="btn ghost" data-clear-simple="' + id + '">Clear</button></div>' + calcSources(def.sources) + '</section>' +
      '<section class="card results-card"><span class="label">Result</span><div class="results" id="cf-out"></div></section></div>';
    shown.forEach(function (f) {
      if (f.kind === 'rate' || f.kind === 'choice' || f.kind === 'head') return;
      $('cf-' + f.k).addEventListener('input', function () {
        state.cf[id][f.k] = this.value;
        if (!NOT_MONEY[f.kind]) echoMoney('cf-' + f.k, this.value);
        scheduleRun(function () { runSimple(id); });
      });
      if (!NOT_MONEY[f.kind]) echoMoney('cf-' + f.k, v[f.k] || '');
      bindSlider('cf-' + f.k, !NOT_MONEY[f.kind]);
    });
    runSimple(id);
  }
  // Re-renders a results area but keeps its chart elements, so each chart animates to its new values.
  function keepCharts(area, write) {
    var kept = {};
    area.querySelectorAll('.ch-host').forEach(function (h) { kept[h.id] = h; });
    write();
    area.querySelectorAll('.ch-host').forEach(function (h) { if (kept[h.id]) h.parentNode.replaceChild(kept[h.id], h); });
  }
  // A headline figure that counts towards its new value instead of jumping.
  function tw(key, v) { return '<b class="tw" data-tw="' + key + '" data-v="' + v + '">' + money(v) + '</b>'; }
  var twShown = {}, twRaf = 0, twArea = null;
  function countFigures(area) {
    var els = Array.prototype.slice.call(area.querySelectorAll('[data-tw]'));
    els.forEach(function (e) { var k = e.getAttribute('data-tw'); if (twShown[k] == null) twShown[k] = +e.getAttribute('data-v'); e.textContent = money(twShown[k]); });
    // A redrawn calculator has a new results area: the count already running was for the old one.
    if (twRaf && twArea !== area) { cancelAnimationFrame(twRaf); twRaf = 0; }
    twArea = area;
    if (twRaf || typeof requestAnimationFrame === 'undefined') return;
    var last = null, reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var tick = function (now) {
      var dt = last == null ? 16 : Math.min(64, now - last), k = reducedMotion ? 1 : 1 - Math.exp(-dt / 85), moving = false; last = now;
      area.querySelectorAll('[data-tw]').forEach(function (e) {
        var key = e.getAttribute('data-tw'), to = +e.getAttribute('data-v'), at = twShown[key] == null ? to : twShown[key];
        at += (to - at) * k;
        if (Math.abs(to - at) < 0.5) at = to; else moving = true;
        twShown[key] = at; e.textContent = money(at);
      });
      twRaf = moving ? requestAnimationFrame(tick) : 0;
    };
    twRaf = requestAnimationFrame(tick);
    // Background tab: land on the figures.
    setTimeout(function () { if (twRaf) { cancelAnimationFrame(twRaf); twRaf = 0; twArea.querySelectorAll('[data-tw]').forEach(function (e) { twShown[e.getAttribute('data-tw')] = +e.getAttribute('data-v'); e.textContent = money(+e.getAttribute('data-v')); }); } }, 600);
  }
  // Slider moves arrive faster than the screen redraws: run the calculator at most once a frame.
  var runPending = null;
  function scheduleRun(fn) {
    if (runPending) { runPending.fn = fn; return; }
    var job = runPending = { fn: fn };
    var go = function () { if (runPending !== job) return; runPending = null; job.fn(); };
    if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(go);
    setTimeout(go, 50);
  }
  function runSimple(id) {
    var def = SIMPLE[id], pv = parsedValues(id), raw = state.cf[id];
    var vals = {};
    def.fields.forEach(function (f) { vals[f.k] = pv[f.k]; });
    var r = def.compute(vals);
    keepCharts($('cf-out'), function () {
      $('cf-out').innerHTML = marks(def.out(raw, r)) + '<div class="actions"><button class="btn" data-main-copy data-copy="' + esc(CALC_BY_ID[id].title + ': ' + plain(def.summary(raw, r))) + '">Copy summary</button></div>';
    });
    if (def.top && $('cf-top')) $('cf-top').innerHTML = marks(def.top(raw, r));
    def.charts(raw, r);
    countFigures($('cf-out'));
  }

  function renderCalculators() {
    unmountFigures(); hidePop(true);
    var id = CALC_BY_ID[state.calc] ? state.calc : 'drawdown';
    var groups = [];
    CALCS.forEach(function (c) { if (groups.indexOf(c.group) < 0) groups.push(c.group); });
    main.innerHTML = '<div class="calc-page"><nav class="calc-picker" aria-label="Calculators">' + groups.map(function (g) {
      return '<div class="calc-group"><span class="label">' + esc(g) + '</span>' + CALCS.filter(function (c) { return c.group === g; }).map(function (c) {
        return '<button class="calc-tile" data-calc="' + c.id + '" aria-pressed="' + (c.id === id) + '">' + esc(c.title) + '</button>';
      }).join('') + '</div>';
    }).join('') + '</nav><div id="calc-body"></div></div>';
    var body = $('calc-body');
    if (id === 'drawdown') renderDrawdown(body);
    else if (id === 'dates') { body.innerHTML = datesToolHtml(); bindDates(); }
    else renderSimple(body, id);
  }

  // Date calculator: opens from the start screen, and under any timeframe that has a fixed length.
  function datesToolHtml() {
    var dt = state.dt, presets = DATA.timeframes.filter(function (t) { return t.calc; });
    if (!dt.from) dt.from = dmy(P.today());
    return '<section class="card dates-tool" id="calc-dates"><span class="label">Date calculator</span><h3>When is it due?</h3>' +
      '<p class="detail">Pick a timeframe or enter your own. ' + assumeSpan('business-days', 'Business days') + ' skip weekends and ' + assumeSpan('vic-holidays', 'Victorian public holidays') + '; counts in days are ' + assumeSpan('calendar-days', 'calendar days') + '.</p>' +
      '<div class="dates-grid"><div class="form-grid">' +
      field('dt-from', 'From', textInput('dt-from', dt.from, 'today, 23/12/2026 or 23 Dec') +
        '<div class="presets"><button type="button" class="btn sm" data-from="today">Today</button></div>') +
      '<label for="dt-find">Situation</label><div class="cell"><div class="dt-find"><input id="dt-find" type="search" autocomplete="off" placeholder="What’s it for? e.g. hardship, roll in, cooling off" aria-controls="dt-matches">' +
        '<div class="dt-matches" id="dt-matches" role="listbox" aria-label="Timeframes">' + dtMatchesHtml('') + '</div></div>' +
        // The scrolling list above does the picking; this keeps the chosen timeframe for the rest of the calculator.
        '<select id="dt-preset" hidden aria-hidden="true"><option value="">Custom</option>' + presets.map(function (t) {
          return '<option value="' + esc(t.id) + '"' + (state.calcPreset === t.id ? ' selected' : '') + '>' + esc(t.task) + '</option>';
        }).join('') + '</select></div>' +
      field('dt-n', 'Amount', textInput('dt-n', dt.n, '5', 'numeric')) +
      '<span class="label">Unit</span><div class="cell">' + seg('unit', UNITS, dt.unit) + '</div>' +
      '</div><div class="results" id="dt-out"></div></div></section>';
  }
  // Every timeframe the calculator can count, in a scrolling list. Nothing typed: all of them, by topic.
  // Typed: the main search's matches first, then any whose wording has words starting with what's typed
  // (so a part-word like "withdr" still finds them).
  function dtMatchesHtml(text) {
    var all = DATA.timeframes.filter(function (t) { return t.calc; }), q = String(text || '').trim();
    var row = function (t) {
      var on = state.calcPreset === t.id;
      return '<button type="button" class="dt-match' + (on ? ' is-on' : '') + '" role="option" aria-selected="' + on + '" data-dt-pick="' + esc(t.id) + '"><b>' + esc(t.task) + '</b><span>' + esc(t.timeframe) + '</span></button>';
    };
    if (!q) {
      return groupBy(all, 'topic').map(function (g) { return '<span class="label dt-group">' + esc(g[0]) + '</span>' + g[1].map(row).join(''); }).join('');
    }
    var ids = engine.search(q, { types: ['timeframe'], limit: 60 }).results.filter(function (r) { return r.item.calc; }).map(function (r) { return r.id; });
    var parts = fold(q).split(/[^a-z0-9]+/).filter(Boolean);
    all.forEach(function (t) {
      if (ids.indexOf(t.id) >= 0) return;
      var words = fold([t.task, t.timeframe, t.say, t.topic, t.starts, (t.aliases || []).join(' ')].join(' ')).split(/[^a-z0-9]+/);
      if (parts.every(function (p) { return words.some(function (w) { return w.indexOf(p) === 0; }); })) ids.push(t.id);
    });
    if (!ids.length) return '<p class="meta">Nothing with a set length matches “' + esc(q) + '”. Clear the search to see them all, or enter your own amount below.</p>';
    return '<span class="label dt-group">' + ids.length + ' match' + (ids.length === 1 ? '' : 'es') + '</span>' + ids.map(function (id) { return row(TIMEFRAMES[id]); }).join('');
  }
  function fold(s) { return String(s || '').toLowerCase().replace(/[’‘]/g, "'"); }
  function refreshDtList(scroll) {
    var list = $('dt-matches');
    if (!list) return;
    list.innerHTML = dtMatchesHtml($('dt-find').value);
    var on = list.querySelector('.is-on');
    if (scroll && on) list.scrollTop = on.offsetTop - list.offsetTop - 8;
  }
  function moveDtActive(step) {
    var opts = Array.prototype.slice.call($('dt-matches').querySelectorAll('[data-dt-pick]'));
    if (!opts.length) return;
    var i = opts.findIndex(function (o) { return o.classList.contains('is-active'); });
    opts.forEach(function (o) { o.classList.remove('is-active'); });
    var next = opts[Math.max(0, Math.min(opts.length - 1, i + step))];
    next.classList.add('is-active'); next.scrollIntoView({ block: 'nearest' });
  }
  function bindDates() {
    if (!$('dt-from')) return;
    $('dt-from').addEventListener('input', function () { state.dt.from = this.value; echoDate('dt-from', this.value); runDates(); });
    $('dt-n').addEventListener('input', function () { state.dt.n = this.value; state.calcPreset = null; $('dt-preset').value = ''; refreshDtList(); runDates(); });
    // Situation search: narrows the scrolling list; ↑ ↓ move through it, Enter picks.
    $('dt-find').addEventListener('input', function () { refreshDtList(); });
    $('dt-find').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveDtActive(e.key === 'ArrowDown' ? 1 : -1); return; }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      var pick = $('dt-matches').querySelector('.is-active') || $('dt-matches').querySelector('[data-dt-pick]');
      if (pick) pick.click();
    });
    if (state.calcPreset) applyPreset();
    refreshDtList(true);
    echoDate('dt-from', state.dt.from);
    runDates();
  }

  function echoDrawdown() {
    echoDate('dd-start', state.dd.start);
    echoMoney('dd-bal', state.dd.bal);
    echoDate('dd-anchor', state.dd.anchor);
    var a = P.parseDate(state.dd.anchor, 'any');
    if (a && a.getDay() !== 5) setEcho('dd-anchor', fmtDate(a) + ' is not a Friday', true);
    echoMoney('dd-chosen', state.dd.chosen);
  }

  // Fills the drawdown fields from one typed or pasted line.
  function quickEntry() {
    var q = P.parseQuick(this.value), got = [];
    if (q.dob) { setMember(dmy(q.dob), 'quick'); got.push('born ' + P.fmt(q.dob)); }
    else if (q.age != null) { setMember(String(q.age), 'quick'); got.push('age ' + q.age); }
    if (q.start) { state.dd.touched.start = true; state.dd.start = dmy(q.start); $('dd-start').value = state.dd.start; got.push('starts ' + P.fmt(q.start)); }
    if (q.balance != null) { state.dd.touched.bal = true; state.dd.bal = q.balance.toLocaleString('en-AU'); $('dd-bal').value = state.dd.bal; got.push(money(q.balance)); }
    if (q.type) { state.dd.touched.type = true; setSeg('type', q.type); got.push(q.type); }
    if (q.freq) { state.dd.touched.freq = true; setSeg('freq', q.freq); got.push(q.freq.toLowerCase()); }
    setEcho('dd-quick', this.value.trim() ? (got.length ? 'Understood: ' + got.join(', ') : 'Nothing recognised yet') : '', this.value.trim() && !got.length);
    echoDrawdown();
    runDrawdown();
  }

  function setSeg(name, value) {
    if (name === 'type') state.dd.type = value;
    if (name === 'freq') {
      state.dd.freq = value;
      document.querySelectorAll('.anchor-row').forEach(function (el) { el.hidden = value !== 'Fortnightly'; });
    }
    if (name === 'unit') { state.dt.unit = value; state.calcPreset = null; if ($('dt-preset')) $('dt-preset').value = ''; }
    document.querySelectorAll('[data-seg="' + name + '"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-val') === value)); });
  }

  function applyPreset() {
    var t = TIMEFRAMES[state.calcPreset];
    if (!t || !t.calc) return;
    state.dt.n = String(t.calc.n);
    $('dt-n').value = state.dt.n;
    var keep = state.calcPreset;
    setSeg('unit', t.calc.type);
    state.calcPreset = keep;
    $('dt-preset').value = keep;
  }

  function row(label, value) { return '<div class="row"><span>' + rich(label) + '</span><b>' + value + '</b></div>'; }
  // The DBD formula written across, from a CompanionCalcs.dbd() result: each term with its value, name and how
  // it was found. With focus, a term is a button that goes to the box that sets it.
  function dbFormula(x, focus) {
    var yrs = function (n) { n = Math.round(n * 100) / 100; return n + (n === 1 ? ' year' : ' years'); };
    // name: [short label, full name]; the full name shows on pointing.
    var term = function (val, name, sub, k) {
      var tag = focus && k ? 'button' : 'span';
      return '<' + tag + (tag === 'button' ? ' type="button" data-focus="cf-' + k + '" title="Change the ' + esc(name[1]) + '"' : ' title="' + esc(name[1]) + '"') + ' class="fx-term"><b>' + val + '</b><span>' + esc(name[0]) + '</span>' + (sub ? '<i>' + rich(sub) + '</i>' : '') + '</' + tag + '>';
    };
    var op = function (o) { return '<span class="fx-op" aria-hidden="true">' + o + '</span>'; };
    var age = Math.round(x.age * 10) / 10;
    var lsf = term(pct2(x.lsf), ['LSF', 'Lump Sum Factor'], 'at age ' + age, 'age'), asfT = term(pct2(x.asf), ['ASF', 'Average Service Fraction'], '', 'asf'),
      acfT = term(pct2(x.acf), ['ACF', 'Average Contribution Factor'], focus && x.acfGiven ? 'as entered' : x.reducedYears ? yrs(x.reducedYears) + ' at ' + pct2(x.cf) : '', focus && x.acfGiven ? 'acf' : 'level');
    var factors = op('×') + lsf + op('×') + asfT + op('×') + acfT;
    // Service before 1 January 2015: two calculations added together, as the adviser fact sheet draws it (Diagram 2),
    // with the extras for service before 2002 under them (Diagram 3).
    if (x.pre > 0) {
      var lead = function (o) { return '<span class="fx-op fx-lead" aria-hidden="true">' + o + '</span>'; };
      var part = function (v) { return op('=') + '<span class="fx-term fx-part"><b>' + money(v) + '</b><span>This part</span></span>'; };
      return '<div class="fx-stack" role="group" aria-label="Defined benefit formula, in two parts">' +
        '<div class="fx">' + lead('') + term(money(x.salary5), ['5-year Benefit Salary', 'Five-year Benefit Salary'], x.capped ? 'capped at the 3-year' : '', 'salary') + op('×') +
          term(yrs(x.post), ['Service from 2015', 'Benefit Service from 1 January 2015'], yrs(x.service) + ' less ' + yrs(x.pre), 'service') + factors + part(x.part5) + '</div>' +
        '<div class="fx">' + lead('+') + term(money(x.salary3), ['3-year Benefit Salary', 'Three-year Benefit Salary'], '', 'salary3') + op('×') +
          term(yrs(x.pre), ['Service before 2015', 'Benefit Service before 1 January 2015'], '', 'preYears') + factors + part(x.part3) + '</div>' +
        (x.extras ? '<div class="fx">' + lead('+') +
          (x.improve ? term(money(x.improve), ['Benefit improvement', 'Benefit improvement: 15% × 3-year Benefit Salary × service before 2002 × LSF × ASF at 31 Dec 2003'], '15% × 3-year salary × ' + yrs(x.pre2002) + ' × LSF × ' + pct2(x.asf03), 'pre2002') : '') +
          (x.improve && x.supp ? op('+') : '') +
          (x.supp ? term(money(x.supp), ['Supplementary benefit', 'Supplementary benefit: 3-year Benefit Salary × service before 1 Dec 2000 × 4% × ASF at 31 Dec 2003'], '3-year salary × ' + yrs(x.pre2000) + ' × 4% × ' + pct2(x.asf03), 'pre2002') : '') + '</div>' : '') +
        '<div class="fx fx-sum">' + lead('=') + '<span class="fx-term fx-total"><b>' + money(x.db) + '</b><span>Defined benefit</span></span></div></div>';
    }
    return '<div class="fx" role="group" aria-label="Defined benefit formula">' +
      term(money(x.salary), ['Benefit Salary', 'Benefit Salary'], 'five-year average', 'salary') + op('×') +
      term(yrs(x.service), ['Benefit Service', 'Benefit Service'], '', 'service') + op('×') +
      lsf + op('×') + asfT + op('×') + acfT +
      (x.extras ? op('+') + term(money(x.extras), ['Before 2002', 'Extra for service before 2002'], '', 'pre2002') : '') +
      op('=') + '<span class="fx-term fx-total"><b>' + money(x.db) + '</b><span>Defined benefit</span></span></div>';
  }

  function runDrawdown() {
    var out = $('dd-out'), dd = state.dd;
    var start = P.parseDate(dd.start, 'any'), bal = P.parseMoney(dd.bal);
    var missing = [];
    if (!state.dob && state.age == null) missing.push('age or date of birth');
    if (!start) missing.push('start date');
    if (!(bal > 0)) missing.push('balance');
    if (missing.length) { out.innerHTML = '<p class="meta">Still needed: ' + missing.join(', ') + '.</p>'; return; }
    var r = CompanionDrawdown.calculate({
      dob: state.dob ? CompanionDates.parse(state.dob) : null, age: state.age, start: start, balance: bal,
      type: dd.type === 'TTR' ? 'TTR' : dd.type, freq: dd.freq, anchor: P.parseDate(dd.anchor, 'any'),
      chosen: P.parseMoney(dd.chosen), paymentsOverride: dd.n.trim() ? parseInt(dd.n, 10) : null
    }, DATA.rates);
    var range = money(r.proMin) + (r.max != null ? ' to ' + money(r.max) : ' or more');
    state.ddLast = r;
    // The inputs go into the copied note too, so it stands on its own in the call notes.
    var anchor = P.parseDate(dd.anchor, 'any'), chosen = P.parseMoney(dd.chosen);
    var inputs = (state.dob ? 'Born ' + P.fmt(CompanionDates.parse(state.dob)) : 'Age ' + state.age) + '. ' + dd.type + ' Flexi Pension starting ' + P.fmt(start) +
      ', opening balance ' + money(bal) + ', ' + dd.freq.toLowerCase() + ' payments' + (anchor ? ' (a pay date: ' + P.fmt(anchor) + ')' : '') +
      (chosen ? ', chosen amount ' + money(chosen) + ' a year' : '') + (dd.n.trim() ? ', ' + parseInt(dd.n, 10) + ' payments left (entered)' : '') + '.\n';
    var summary = inputs + 'Age ' + r.age + ', ' + pct(r.pct) + ' minimum. Pro-rata minimum to 30 June: ' + money(r.proMin) +
      (r.max != null ? '; TTR maximum ' + money(r.max) : '') + ' (' + r.daysLeft + ' of ' + r.daysYear + ' days, rounded to the nearest $10).' +
      (r.perMin != null ? ' ' + r.payments + ' ' + dd.freq.toLowerCase() + ' payments of at least ' + money(r.perMin) + '.' : '');
    // The calculator's caveats travel with the copied note, so an estimate isn't pasted as fact.
    if (r.warnings.length) summary += '\nNotes: ' + r.warnings.map(plain).join(' ');
    keepCharts(out, function () { out.innerHTML = '<div class="headline">' + esc(range) + '<span>allowed this financial year</span></div>' + '<div class="ch-host" id="ch-dd"></div>' +
      row(state.dob ? 'Age at start' : '{{age-only:Age at start}}', r.age) + row('Minimum percentage', pct(r.pct) + ' (' + esc(r.band) + ')') +
      row('Preservation age', r.preservationAge != null ? r.preservationAge + (r.preservationReached ? ' (reached)' : ' (not reached yet)') : 'Reached (60 or over)') +
      row('{{day-count:Days left / days in year}}', r.daysLeft + ' / ' + r.daysYear) + row('Full-year minimum', money(r.fullMin)) +
      row('Pro-rata minimum to 30 June', money(r.proMin)) + row('Maximum', r.max != null ? money(r.max) : 'No maximum') +
      row(dd.freq === 'Fortnightly' && !dd.anchor.trim() ? '{{fortnightly:Payments left}}' : '{{payments-left:Payments left}}', r.payments == null ? '–' : r.payments) +
      (r.perMin != null ? row('{{payment-rounding:Each payment at the minimum}}', money(r.perMin)) : '') +
      (r.perMax != null ? row('{{payment-rounding:Each payment at the maximum}}', money(r.perMax)) : '') +
      (r.perChosen != null ? row('{{payment-rounding:Each payment at the chosen amount}}', money(r.perChosen)) : '') +
      (r.pctNext != null ? row('Minimum from next 1 July (age ' + r.ageNext + ')', pct(r.pctNext)) : '') +
      (r.warnings.length ? '<ul class="warns">' + r.warnings.map(function (w) { return '<li>' + rich(w) + '</li>'; }).join('') + '</ul>' : '') +
      '<div class="actions"><button class="btn" data-copy="' + esc(summary) + '">Copy summary</button></div>'; });
    // The year's range: the pro-rata minimum, then up to the TTR maximum (if any), with the chosen amount marked.
    var chosenAmt = P.parseMoney(dd.chosen) || 0, top = r.max != null ? r.max : Math.max(r.proMin * 2.5, chosenAmt * 1.1);
    CompanionCharts.meter($('ch-dd'), { fmt: money, label: 'This year\'s range of payments', max: top,
      parts: [{ value: r.proMin, label: 'Pro-rata minimum', cls: 'ch-p1' }, { value: r.max != null ? Math.max(0, r.max - r.proMin) : 0, label: 'Up to the TTR maximum', cls: 'ch-p3' }],
      marks: chosenAmt ? [{ value: chosenAmt, label: 'Chosen ' + money(chosenAmt) }] : [] });
    // The chosen-amount slider follows this year's range.
    var sl = $('sl-dd-chosen');
    if (sl) {
      var cfg = SLIDE['dd.chosen']();
      var chosenNow = P.parseMoney(dd.chosen);
      if (document.activeElement !== sl) sl.value = Math.round(toPos(cfg, Math.max(cfg.min, Math.min(cfg.max, chosenNow || 0))) * 1000);
      $('dl-dd-chosen').innerHTML = ticks(cfg);
    }
  }

  // The Friday before the AFL Grand Final is set each year by the Victorian Government, so it's only
  // counted once it's in holidays.json. Flag a business-day count that runs through late September of
  // a year that has no entry yet.
  function grandFinalNote(from, to, unit) {
    if (unit !== 'business_days') return '';
    var missing = [];
    for (var y = from.getFullYear(); y <= to.getFullYear(); y++) {
      var lo = new Date(y, 8, 18), hi = new Date(y, 9, 2);
      var known = (DATA.holidays || []).some(function (h) { return h.date.slice(0, 4) === String(y) && /grand final/i.test(h.name); });
      if (!known && from <= hi && to >= lo) missing.push(y);
    }
    return missing.length ? '<ul class="warns"><li>' + rich('{{vic-holidays:The Friday before the AFL Grand Final}} for ' + missing.join(' and ') +
      ' isn\'t loaded. If it falls in this range, the due date is one business day later.') + '</li></ul>' : '';
  }

  function runDates() {
    var out = $('dt-out');
    var d0 = P.parseDate(state.dt.from, 'any'), n = parseInt(state.dt.n, 10), unit = state.dt.unit;
    if (!d0 || !(n >= 0)) { out.innerHTML = '<p class="meta">Enter a start date and an amount.</p>'; return; }
    // Counted one day at a time, so a huge number would freeze the page. Ten years is plenty.
    var LIMIT = { business_days: 2600, days: 3660, months: 120, years: 10 }[unit];
    if (n > LIMIT) { out.innerHTML = '<p class="meta bad">Up to ' + LIMIT.toLocaleString('en-AU') + ' ' + unit.replace('_', ' ') + ' (about ten years).</p>'; return; }
    var res = CompanionDates.apply({ type: unit, n: n }, d0, cal);
    var fyEnd = CompanionDates.financialYearEnd(d0);
    var t = TIMEFRAMES[state.calcPreset];
    var unitLabel = { business_days: 'business days', days: 'days', months: 'months', years: 'years' }[unit];
    var unitMark = { business_days: '{{business-days:business days}}', days: '{{calendar-days:days}}', months: 'months', years: 'years' }[unit];
    var text = n + ' ' + unitLabel + ' from ' + fmtDate(d0) + ' is ' + fmtDate(res.date) + '.';
    out.innerHTML = '<div class="headline">' + esc(fmtDate(res.date)) + '<span>' + rich(n + ' ' + unitMark + ' from ' + fmtDate(d0)) + '</span></div>' +
      (t ? '<div class="say">' + esc(t.say) + '</div>' : '') +
      (res.skipped.length ? row('Public holidays skipped', esc(res.skipped.map(function (s) {
        return CompanionDates.parse(s.slice(0, 10)).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) + ' (' + s.slice(11) + ')';
      }).join(', '))) : '') +
      (cal.holidayName(d0) ? row('Note', esc(cal.holidayName(d0)) + ' on the start date') : '') +
      grandFinalNote(d0, res.date, unit) +
      row('Days from this date to 30 June ' + fyEnd.getFullYear() + ', both counted', CompanionDates.daysBetweenInclusive(d0, fyEnd)) +
      '<div class="actions"><button class="btn" data-copy="' + esc(text) + '">Copy</button></div>';
  }

  function render() {
    renderTabs();
    if (state.tab === 'calc') { ws = null; return renderCalculators(); }
    if (!state.q.trim() && state.tab === 'all') return renderBrowse();
    renderWorkspace(true);
  }

  function renderTabs() {
    $('tabs').innerHTML = TABS.map(function (t) {
      return '<button class="tab" role="tab" data-tab="' + t.id + '" aria-selected="' + (state.tab === t.id) + '">' + t.label + '</button>';
    }).join('');
  }

  function renderProducts() {
    $('product').innerHTML = PRODUCTS.map(function (p) {
      return '<option value="' + p.id + '"' + (state.product === p.id ? ' selected' : '') + ' title="' + esc(p.label) + '">' + esc(p.short || p.label) + '</option>';
    }).join('');
    $('product').classList.toggle('set', !!state.product);
  }
  $('product').addEventListener('change', function () {
    state.product = this.value; if (!state.pinned) state.sel = null; renderProducts(); showJoined(); render();
  });

  // ----- events -----
  var timer = null;
  qEl.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      state.q = qEl.value; state.showHidden = false; state.sel = null; state.pinned = false; state.missOpen = false;
      if (state.tab === 'calc') state.tab = 'all';
      render();
    }, 60);
  });
  // ↑ ↓ move through the results without leaving the search box; Enter keeps the selected one for this call.
  qEl.addEventListener('keydown', function (e) {
    if (!ws || !main.contains(ws.root)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveSel(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter' && e.shiftKey && state.sel) {
      // Shift+Enter: into the answer, so Tab reaches its buttons without passing every result.
      e.preventDefault(); rememberInCall(state.sel); scrollToDetail(); ws.detail.focus({ preventScroll: true });
    }
    else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && state.sel) { e.preventDefault(); rememberInCall(state.sel); renderDetail(); scrollToDetail(); }
  });
  // New call: clears the search, member, product filter, ticks and the "earlier in this call" list.
  $('new-call').addEventListener('click', function () {
    state.q = ''; qEl.value = ''; state.tab = 'all'; state.sel = null; state.pinned = false; state.recent = []; state.ticks = {}; state.showHidden = false; state.callTicks = {}; state.callStartHidden = false; state.missOpen = false; state.calc = 'drawdown'; state.cf = {};
    state.product = '';
    resetCalc(); state.dt = { from: '', n: '5', unit: 'business_days' }; state.calcPreset = null; state.memberError = null;
    state.joinFill = {}; state.ga = {}; setMember('', 'clear'); setJoined('', 'clear');
    renderProducts(); render(); window.scrollTo(0, 0); qEl.focus();
    toast('Ready for the next call');
  });
  // Keeps the sticky side columns just under the header, whatever its height.
  var topEl = document.querySelector('.top');
  function syncTop() { document.documentElement.style.setProperty('--top-h', topEl.offsetHeight + 'px'); }
  if (window.ResizeObserver) new ResizeObserver(syncTop).observe(topEl);
  syncTop();
  $('member').addEventListener('input', function () {
    setMember(this.value, 'member');
    // The results re-rank for the new member: show the new top answer unless one was opened on purpose.
    if (!state.pinned) state.sel = null;
    if (state.tab !== 'calc') render();
    else if (state.calc === 'drawdown') runDrawdown();
    else if (SIMPLE[state.calc]) renderCalculators();
  });
  $('clear-context').addEventListener('click', function () { setMember('', 'clear'); setJoined('', 'clear'); state.product = ''; renderProducts(); showJoined(); render(); });
  $('joined').addEventListener('input', function () {
    setJoined(this.value, 'joined');
    if (state.tab === 'calc') { if (SIMPLE[state.calc]) renderCalculators(); }
    else if (state.sel && state.sel.type === 'guide' && ws) renderWorkspace(true);
    else if (state.sel && TIMELINE_FOR[state.sel.id]) renderDetail();
  });
  main.addEventListener('input', function (e) { if (e.target.hasAttribute && e.target.hasAttribute('data-guide-input')) guideInput(e.target); });

  // Enter moves to the next field in a calculator, like Tab.
  main.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    if (e.target.id === 'miss-wanted') { e.preventDefault(); main.querySelector('[data-miss-save]').click(); return; }
    var fields = Array.prototype.slice.call(e.target.closest('section').querySelectorAll('input:not([hidden])')).filter(function (el) { return el.offsetParent; });
    var next = fields[fields.indexOf(e.target) + 1];
    if (next) { e.preventDefault(); next.focus(); next.select(); }
  });

  document.addEventListener('click', function (e) {
    var t = e.target.closest('button, a, .term, .acr, .assume');
    if (!t) { if (pop && !pop.hidden && !pop.contains(e.target)) hidePop(true); return; }
    if (t.hasAttribute('data-open-explainer')) { openItem('explainer', t.getAttribute('data-open-explainer')); return; }
    if (t.hasAttribute('data-sel')) {
      var sp = t.getAttribute('data-sel').split(':');
      if (t.classList.contains('hit')) {
        state.sel = { type: sp[0], id: sp[1] }; state.pinned = false;
        rememberInCall(state.sel); renderDetail(); scrollToDetail();
      } else openItem(sp[0], sp[1]);
      return;
    }
    if (t.hasAttribute('data-open-dates')) {
      state.tab = 'timeframe'; state.q = ''; qEl.value = ''; state.sel = { type: 'tool', id: 'dates' }; state.pinned = true; state.calcPreset = null;
      renderTabs(); renderWorkspace(); scrollToDetail(); return;
    }
    if (t.matches('.term, .acr, .assume')) { showPop(t); return; }
    if (t.hasAttribute('data-show-assumptions')) { showAssumptions(); return; } // tap on touch screens
    if (t.hasAttribute('data-cs-tick')) { var ci = +t.getAttribute('data-cs-tick'); state.callTicks[ci] = !state.callTicks[ci]; rerenderCallStart(); return; }
    if (t.hasAttribute('data-cs-hide')) { state.callStartHidden = true; rerenderCallStart(); return; }
    if (t.hasAttribute('data-miss')) {
      state.missOpen = !state.missOpen; renderWorkspace(true);
      if (state.missOpen && $('miss-wanted')) $('miss-wanted').focus();
      return;
    }
    if (t.hasAttribute('data-miss-save')) {
      var list = missedList();
      list.push({ q: scrub(state.q), wanted: scrub($('miss-wanted') ? $('miss-wanted').value : ''), at: new Date().toISOString(),
        top: (state.railList || []).slice(0, 3).map(function (r) { return r.type + ':' + r.id; }) });
      saveMissed(list); state.missOpen = false; renderWorkspace(true); qEl.focus();
      toast('Saved to missed searches (this browser only)');
      return;
    }
    if (t.hasAttribute('data-show-missed')) { showMissed(); return; }
    if (t.hasAttribute('data-missed-del')) { var ml = missedList(); ml.splice(+t.getAttribute('data-missed-del'), 1); saveMissed(ml); showMissed(); return; }
    if (t.hasAttribute('data-missed-copy')) { copy(missedText(missedList())); return; }
    if (t.hasAttribute('data-missed-download')) {
      var blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), missed: missedList() }, null, 2)], { type: 'application/json' });
      var dl = document.createElement('a'); dl.href = URL.createObjectURL(blob); dl.download = 'missed-searches-' + new Date().toISOString().slice(0, 10) + '.json'; dl.click();
      setTimeout(function () { URL.revokeObjectURL(dl.href); }, 1000);
      return;
    }
    if (t.hasAttribute('data-missed-clear')) {
      // Two clicks, no confirm dialog: the first arms it.
      if (t.getAttribute('data-armed')) { saveMissed([]); showMissed(); toast('Missed searches cleared'); }
      else { t.setAttribute('data-armed', '1'); t.textContent = 'Click again to clear all'; }
      return;
    }
    if (t.hasAttribute('data-q')) { qEl.value = t.getAttribute('data-q'); state.q = qEl.value; render(); qEl.focus(); return; }
    if (t.hasAttribute('data-pop-version')) {
      var pv = t.getAttribute('data-pop-version');
      pop.querySelectorAll('[data-pop-version]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); });
      pop.querySelectorAll('.script').forEach(function (s) { s.hidden = s.getAttribute('data-script') !== pv; });
      return;
    }
    if (t.hasAttribute('data-tab')) {
      var nt = t.getAttribute('data-tab');
      if (nt !== state.tab) { state.sel = null; state.pinned = false; }
      state.tab = nt; render(); if (!t.classList.contains('tchip')) window.scrollTo(0, 0); return;
    }
    if (t.hasAttribute('data-copy')) { copy(t.getAttribute('data-copy')); return; }
    if (t.hasAttribute('data-copy-script')) {
      var card = t.closest('.card, .pop'), shown = card.querySelector('.script:not([hidden])');
      copy(shown.hasAttribute('data-explainer-id') ? chainText(shown) : shown.textContent); return;
    }
    if (t.hasAttribute('data-version')) {
      var c = t.closest('.card'), v = t.getAttribute('data-version');
      c.querySelectorAll('[data-version]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); });
      c.querySelectorAll('.script').forEach(function (s) { s.hidden = s.getAttribute('data-script') !== v; });
      return;
    }
    if (t.hasAttribute('data-open-proc')) { openProcedure(t.getAttribute('data-open-proc')); return; }
    if (t.hasAttribute('data-tick')) {
      var pid = t.closest('[data-proc]').getAttribute('data-proc'), i = +t.getAttribute('data-tick');
      var tk = state.ticks[pid] = state.ticks[pid] || {};
      if (tk[i]) delete tk[i]; else tk[i] = true;
      t.setAttribute('aria-pressed', String(!!tk[i]));
      t.closest('.step').classList.toggle('done', !!tk[i]);
      $('proc-progress').textContent = Object.keys(tk).length + ' of ' + PROCS[pid].steps.length + ' done';
      return;
    }
    if (t.hasAttribute('data-copy-proc')) { copy(procNote(PROCS[t.closest('[data-proc]').getAttribute('data-proc')])); return; }
    if (t.hasAttribute('data-reset-proc')) { var rp = t.closest('[data-proc]').getAttribute('data-proc'); state.ticks[rp] = {}; renderDetail(); return; }
    if (t.hasAttribute('data-guide-pick')) {
      var gid = t.closest('[data-guide]').getAttribute('data-guide');
      (state.ga[gid] = state.ga[gid] || {})[t.getAttribute('data-guide-pick')] = t.getAttribute('data-v');
      renderWorkspace(true);
      // Straight on to the next question when it needs typing.
      var nextIn = ws && ws.detail.querySelector('.g-step.now .g-input');
      if (nextIn) nextIn.focus();
      return;
    }
    if (t.hasAttribute('data-guide-reset')) { delete state.ga[t.closest('[data-guide]').getAttribute('data-guide')]; renderWorkspace(true); return; }
    if (t.hasAttribute('data-guide-copy')) { copy(guideText(GUIDES.byId[t.closest('[data-guide]').getAttribute('data-guide')])); return; }
    if (t.hasAttribute('data-open-form')) { openItem('form', t.getAttribute('data-open-form')); return; }
    if (t.hasAttribute('data-open-timeframe')) { openItem('timeframe', t.getAttribute('data-open-timeframe')); return; }
    if (t.hasAttribute('data-open-rule')) { openItem('rule', t.getAttribute('data-open-rule')); return; }
    if (t.hasAttribute('data-seg') && /^cf-/.test(t.getAttribute('data-seg'))) {
      var sk = t.getAttribute('data-seg').slice(3);
      state.cf[state.calc][sk] = t.getAttribute('data-val');
      document.querySelectorAll('[data-seg="' + t.getAttribute('data-seg') + '"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-val') === t.getAttribute('data-val'))); });
      // A choice that shows or hides fields redraws the form.
      if (SIMPLE[state.calc].fields.some(function (f) { return f.show; })) renderSimple($('calc-body'), state.calc); else runSimple(state.calc);
      return;
    }
    // A formula term: to the box that sets it.
    if (t.hasAttribute('data-focus')) {
      var fx = $(t.getAttribute('data-focus'));
      if (fx) { fx.scrollIntoView({ block: 'center', behavior: 'smooth' }); fx.focus({ preventScroll: true }); }
      return;
    }
    if (t.hasAttribute('data-seg')) {
      setSeg(t.getAttribute('data-seg'), t.getAttribute('data-val'));
      if (t.getAttribute('data-seg') !== 'unit') state.dd.touched[t.getAttribute('data-seg')] = true;
      if (t.getAttribute('data-seg') === 'unit') { refreshDtList(); runDates(); } else runDrawdown();
      return;
    }
    if (t.hasAttribute('data-start')) {
      var now = CompanionParse.today(), which = t.getAttribute('data-start'), d = now;
      if (which === 'next-month') d = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      if (which === 'july') d = new Date(now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear(), 6, 1);
      state.dd.start = dmy(d); state.dd.touched.start = true; $('dd-start').value = state.dd.start; echoDrawdown(); runDrawdown(); return;
    }
    if (t.hasAttribute('data-dt-pick')) {
      state.calcPreset = t.getAttribute('data-dt-pick'); applyPreset(); runDates();
      $('dt-find').value = ''; refreshDtList(true);
      toast('Set to: ' + TIMEFRAMES[state.calcPreset].task);
      return;
    }
    if (t.hasAttribute('data-from')) { state.dt.from = dmy(CompanionParse.today()); $('dt-from').value = state.dt.from; echoDate('dt-from', state.dt.from); runDates(); return; }
    if (t.hasAttribute('data-clear-calc')) {
      resetCalc();
      setMember('', 'clear'); renderCalculators(); $('dd-quick').focus(); return;
    }
    if (t.hasAttribute('data-show-hidden')) { state.showHidden = true; render(); return; }
    if (t.hasAttribute('data-calc-preset')) {
      // The date calculator sits under the timeframe in the middle column, already set to it.
      var tfId = t.getAttribute('data-calc-preset');
      if (!state.sel || state.sel.type !== 'timeframe' || state.sel.id !== tfId) openItem('timeframe', tfId, { stay: true });
      var dtFrom = $('dt-from'); if (dtFrom) { dtFrom.scrollIntoView({ block: 'center', behavior: 'smooth' }); dtFrom.focus({ preventScroll: true }); }
      return;
    }
    if (t.hasAttribute('data-goto-calc')) {
      // Opened from a TTR, BIS or Retirement Phase card: start on that type, with the cursor in the first empty box.
      state.calc = CALC_BY_ID[t.getAttribute('data-goto-calc')] ? t.getAttribute('data-goto-calc') : 'drawdown';
      if (t.getAttribute('data-calc-type')) state.dd.type = t.getAttribute('data-calc-type');
      state.tab = 'calc'; render(); window.scrollTo(0, 0);
      var empty = Array.prototype.slice.call(document.querySelectorAll('#calc-body input')).filter(function (el) { return !el.value.trim() && el.id !== 'dd-quick'; })[0];
      if (empty) empty.focus();
      return;
    }
    if (t.hasAttribute('data-calc')) { state.calc = t.getAttribute('data-calc'); renderCalculators(); return; }
    if (t.hasAttribute('data-clear-simple')) { state.cf[t.getAttribute('data-clear-simple')] = {}; renderCalculators(); return; }
  });

  document.addEventListener('keydown', function (e) {
    // Ctrl+Enter: copy the open answer (the card's main copy button), from the search box or anywhere.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ws && main.contains(ws.root)) {
      var mainCopy = ws.detail.querySelector('[data-main-copy]');
      if (mainCopy) { e.preventDefault(); if (state.sel) rememberInCall(state.sel); mainCopy.click(); }
      return;
    }
    if (e.key === '/' && document.activeElement !== qEl && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault(); qEl.focus(); qEl.select();
    } else if (e.key === 'Escape' && pop && !pop.hidden) {
      var back = popTarget; hidePop(true); if (back) back.focus();
    } else if (e.key === 'Escape' && document.activeElement === qEl) {
      qEl.value = ''; state.q = ''; state.sel = null; state.pinned = false; render();
    } else if (e.altKey && /^[1-7]$/.test(e.key)) {
      state.tab = TABS[+e.key - 1].id; state.sel = null; state.pinned = false; render();
    }
  });

  function copy(text) {
    function done() { toast('Copied'); }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (err) { toast('Copy failed: select the text instead'); }
      document.body.removeChild(ta);
    }
  }
  var toastTimer;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1400);
  }

  function rerenderCallStart() {
    if (ws && main.contains(ws.root)) ws.side.innerHTML = sideHtml();
    else if (!state.q.trim() && state.tab === 'all') renderBrowse();
  }
  function updateFoot() {
    var n = missedList().length;
    $('foot').innerHTML = 'General information from the public UniSuper PDS documents issued ' + esc(issued('flexi')) + ': ' +
      DATA.sources.filter(function (s) { return s.kind === 'pds'; }).map(function (s) { return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.title) + '</a>'; }).join(', ') +
      '. ATO pages, UniSuper forms and the UniSuper website are linked as supplementary sources only. Words with a red dotted underline are <button class="link" data-show-assumptions>assumptions (' + DATA.assumptions.length + ')</button>. Built ' + esc(DATA.built) + '. Not personal advice. ' +
      (DATA.local && DATA.local.internal ? '<b>Internal notes from this PC are shown (this copy is not published).</b> ' : '') +
      'Nothing typed here is sent anywhere; searches marked "Didn\'t find it" are kept in this browser only: <button class="link" data-show-missed>missed searches (' + n + ')</button>.';
  }
  updateFoot();

  // The tests render every card through these (see test/companion.test.mjs); unused in the page.
  if (window.__companionTest) window.__companionTest.api = { RENDER: RENDER, railModel: railModel, subOf: subOf, itemOf: itemOf, guideRun: guideRun, procedureView: procedureView, datesToolHtml: datesToolHtml, startHtml: startHtml, sideHtml: sideHtml, state: state, setMember: setMember, setJoined: setJoined, simpleValues: simpleValues, timelineSlot: timelineSlot, joinTimelineSvg: joinTimelineSvg, scrub: scrub, internalHtml: internalHtml, SIMPLE: SIMPLE, marks: marks, latch: latch, SLIDE: SLIDE, toPos: toPos, toValue: toValue, sliderHtml: sliderHtml, dtMatchesHtml: dtMatchesHtml, calcHits: calcHits };

  if (!TABS.some(function (t) { return t.id === state.tab; })) state.tab = 'all';
  renderProducts();
  render();
  qEl.focus();
})();
