// Guided answers: when a search reads like a question with a figure for an answer ("what's their minimum
// payment?"), one search result asks the few things the answer turns on (which account, how old), one at a time,
// then answers. What the Member, Joined DBD and Product boxes already know is used instead of asking.
// Plain script; exposes `CompanionGuides.create(rates, calcs)` -> { list, byId, match, run }.
// Every figure comes from data/rates.json (each with its PDS quote) or a calculator in calcs.js, and every
// answer names the rule cards it rests on, so the card shows their sources.
var CompanionGuides = (function () {
  'use strict';

  function create(rates, calcs) {
    var R = {};
    rates.rates.forEach(function (x) { R[x.id] = x.value; });
    var T = rates.tables;
    function money(n) { return '$' + Math.round(n).toLocaleString('en-AU'); }
    function pct(x) { return Math.round(x * 1000) / 10 + '%'; }
    function num(v) { return v == null || v === '' ? null : +v; }
    function minRow(age) { var r = null; T.minimum_drawdown.rows.forEach(function (x) { if (age >= x.from_age) r = x; }); return r; }
    function round10(n) { return Math.round(n / 10) * 10; }
    function addMonths(iso, m) { var d = new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1 + m, +iso.slice(8, 10)); return d; }
    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function fmt(d) { return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
    function fmtIso(iso) { return fmt(new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))); }

    var ACCOUNT = [{ v: 'rp', label: 'Retirement Phase', say: /\bretirement phase\b|\baccount[- ]based\b/ }, { v: 'ttr', label: 'TTR', say: /\bttr\b|\btransition to retirement\b/ }, { v: 'bis', label: 'BIS', say: /\bbis\b|\bbeneficiary income\b/ }];
    var YES_NO = [{ v: 'yes', label: 'Yes' }, { v: 'no', label: 'No' }];
    var WORK = [{ v: 'retired', label: 'Retired for good', say: /\bretired\b/ }, { v: 'left', label: 'Left a job since turning 60', say: /\b(left|quit|resigned|finished) (a |my |their |his |her )?(job|work|employer)\b/ }, { v: 'working', label: 'Still working', say: /\bstill working\b/ }];
    var AGE_Q = { key: 'age', kind: 'age', q: 'How old are they?', ctx: 'age' };

    // Each guide: what it answers (title), which searches offer it (match; 'not' rules it out), what it asks
    // (ask: in order; 'when' skips a question; 'optional' ones refine an answer that's already there), and
    // answer(values, context) -> { head, lines, cards, calc, tone }.
    var GUIDES = [
      {
        id: 'g-pension-min', title: 'What’s the minimum pension payment?',
        match: [/\bmin(imum|s)?\b.*\b(pension|payments?|drawdowns?|draw|income|withdraw\w*|amount|annual|yearly|pay)\b/, /\b(pension|payments?|drawdown|income stream)\b.*\bmin(imum)?\b/, /\bhow much (do|does|must|should|has) (i|they|he|she|the member|we) (have to |need to )?(take|draw|withdraw)\b/],
        not: [/\bmin(imum)? (to start|balance|amount to (open|start))\b/, /\bstart(ing)? (a )?pension\b.*\bmin/, /\bmin\w* to (open|start)\b/],
        ask: [
          { key: 'account', kind: 'choice', q: 'Which pension?', options: ACCOUNT, ctx: 'product' },
          { key: 'age', kind: 'age', q: 'How old are they (at the start, or on 1 July)?', ctx: 'age' },
          { key: 'balance', kind: 'money', q: 'Balance at the start, or on 1 July?', optional: true }
        ],
        answer: function (v) {
          var row = minRow(+v.age), b = num(v.balance), out = { cards: ['min-pct', 'min-first-year'], calc: 'drawdown', lines: [] };
          out.head = 'Minimum ' + pct(row.pct) + ' of the balance a year' + (b ? ': about ' + money(round10(b * row.pct)) : '');
          out.lines.push('Age band ' + row.label.toLowerCase() + ', by age at the start and then each 1 July.');
          out.lines.push('In the first year it’s pro-rated from the start date to 30 June and rounded to the nearest $10. A pension started in June can skip that year’s payment.');
          if (v.account === 'ttr' && +v.age >= 65) {
            out.lines.push('At 65 a TTR moves to retirement phase automatically: the ' + pct(R.ttr_max_pct) + ' maximum no longer applies and full withdrawals are allowed.');
            out.cards.push('ttr-convert');
          } else if (v.account === 'ttr') {
            out.lines.push('TTR maximum: ' + pct(R.ttr_max_pct) + ' of the balance at 1 July (or at the start)' + (b ? ', ' + money(b * R.ttr_max_pct) : '') + ', not pro-rated.');
            out.cards.push('ttr-max');
          }
          return out;
        }
      },
      {
        id: 'g-pension-max', title: 'What’s the most a pension can pay?',
        match: [/\bmax(imum)?\b.*\b(ttr|transition|pension|payments?|drawdowns?|draw|withdraw\w*|take|income)\b/, /\b(ttr|pension|payments?|drawdown)\b.*\bmax(imum)?\b/, /\b(ttr|transition to retirement)\b.*\b(limit|most|cap)\b/],
        not: [/\bmax\w* (to start|to open|amount to start)\b/, /\bstart\w* .*\bmax/, /\bcontribut/],
        ask: [
          { key: 'account', kind: 'choice', q: 'Which pension?', options: ACCOUNT, ctx: 'product' },
          { key: 'balance', kind: 'money', q: 'Balance on 1 July, or at the start?', optional: true, when: function (v) { return v.account === 'ttr'; } }
        ],
        answer: function (v, c) {
          var b = num(v.balance);
          if (v.account === 'ttr' && c.age != null && c.age >= 65) return { head: 'No maximum from 65', tone: 'positive', lines: ['At 65 a TTR moves to retirement phase automatically (or earlier once a condition of release is reported): full withdrawals are allowed.'], cards: ['ttr-convert', 'ttr-max'] };
          if (v.account === 'ttr') return { head: pct(R.ttr_max_pct) + ' of the balance a year' + (b ? ': ' + money(b * R.ttr_max_pct) : ''),
            lines: ['Worked out on the balance at 1 July, or the opening balance in the first year, and not pro-rated.', 'Lump sums only in very limited cases (unrestricted non-preserved money, a family law split, an ATO release authority).'],
            cards: ['ttr-max', 'ttr-max-not-prorated', 'ttr-lump-sum'], calc: 'drawdown' };
          return { head: 'No maximum', lines: ['Lump sums of at least ' + money(R.pension_lump_min) + ' any time, if there’s enough in the account, usually paid within ' + R.pension_lump_days + ' business days.'],
            cards: ['pension-lump-sum'], calc: 'drawdown' };
        }
      },
      {
        id: 'g-access', title: 'Can they get their super now?',
        match: [/\b(access|withdraw\w*|get|take|cash|release|touch|use)\b.*\b(super|money|savings|balance|funds?)\b/, /\bcondition(s)? of release\b/, /\bwhen can (i|they|he|she|the member)\b.*\b(retire|access|withdraw|get)\b/, /\bearly (access|release)\b/],
        not: [/\bdeath\b|\bdied\b|\bdeceased\b|\btemporary resident|\bdasp\b|\bhardship\b|\bcompassionate\b|\bterminal\b|\bform\b|\bhow long\b|\btax/],
        ask: [AGE_Q, { key: 'work', kind: 'choice', q: 'Have they retired or left a job since turning 60?', options: WORK, when: function (v) { return +v.age >= 60 && +v.age < 65; } }],
        answer: function (v, c) {
          var age = +v.age, dbd = c.product === 'dbd' ? ['dbd-access'] : [], dbdLine = c.product === 'dbd' ? ['DBD: the defined benefit component can be taken only once it’s unrestricted non-preserved, and withdrawing ends DBD membership.'] : [];
          if (age >= 65) return { head: 'Yes: turning 65 releases it, even if still working', tone: 'positive', lines: ['As a lump sum or a Retirement Phase pension.'].concat(dbdLine), cards: ['conditions-of-release'].concat(dbd) };
          if (age < 60) return { head: 'Not yet, in most cases', tone: 'caution', lines: ['Preservation age is 60 for anyone under 60 now.', 'Early access only in limited cases: compassionate grounds (ATO), severe financial hardship, a terminal medical condition, permanent incapacity, or a balance under $200 when leaving a contributing employer.'].concat(dbdLine), cards: ['conditions-of-release', 'preservation-age', 'compassionate', 'terminal'].concat(dbd) };
          if (v.work === 'working') return { head: 'Not as a lump sum yet: a TTR pension is open to them', tone: 'caution', lines: ['A TTR Flexi Pension: preservation age reached and still working, any hours. ' + pct(T.minimum_drawdown.rows[0].pct) + ' to ' + pct(R.ttr_max_pct) + ' a year.', 'Retiring, leaving a job, or turning 65 releases it.'].concat(dbdLine), cards: ['ttr-eligibility', 'conditions-of-release', 'ttr-max'].concat(dbd) };
          return { head: v.work === 'left' ? 'Yes: leaving a job on or after 60 is a condition of release' : 'Yes: retiring at or after preservation age releases it', tone: 'positive', lines: ['As a lump sum or a Retirement Phase pension.'].concat(dbdLine), cards: ['conditions-of-release', 'rp-eligibility'].concat(dbd) };
        }
      },
      {
        id: 'g-start-pension', title: 'Which pension can they start?',
        match: [/\b(start|open|begin|set up|commence)\w*\b.*\b(pension|ttr|retirement phase|income stream|flexi)\b/, /\b(eligib\w*|qualify|can (i|they|he|she) (get|have))\b.*\b(pension|ttr|retirement phase)\b/, /\b(pension|ttr|retirement phase)\b.*\beligib/],
        not: [/\bindexed\b|\bdbip\b|\bage pension\b|\bcentrelink\b|\bform\b|\bhow long\b|\bmin(imum)? (pension )?payment/],
        ask: [AGE_Q, { key: 'work', kind: 'choice', q: 'Have they retired or left a job since turning 60?', options: WORK, when: function (v) { return +v.age >= 60 && +v.age < 65; } }],
        answer: function (v) {
          var age = +v.age, more = ['At least ' + money(R.pension_min_start) + ' to start. Starting from part of the balance leaves at least ' + money(R.pension_residual) + ' in accumulation.', 'Claiming a deduction for personal contributions? The notice of intent must be acknowledged first.', 'BIS is only for the spouse of a member who died, from a death benefit.'];
          var cards = ['pension-min-start', 'pension-residual', 'pension-noi-first'];
          if (age < 60) return { head: 'None yet: a TTR needs preservation age (60)', tone: 'caution', lines: ['A BIS is the exception: for the spouse of a member who died.'], cards: ['ttr-eligibility', 'preservation-age', 'bis-eligibility'] };
          if (age < 65 && v.work === 'working') return { head: 'A TTR Flexi Pension', lines: ['Retirement Phase once they retire, leave a job, or turn 65.'].concat(more), cards: ['ttr-eligibility', 'rp-eligibility'].concat(cards) };
          return { head: 'A Retirement Phase Flexi Pension' + (age < 65 ? ' (or a TTR)' : ''), tone: 'positive', lines: more, cards: ['rp-eligibility'].concat(cards) };
        }
      },
      {
        id: 'g-withdrawal-tax', title: 'Is tax taken from a withdrawal or pension?',
        match: [/\btax\w*\b.*\b(withdraw\w*|lump sums?|pension payments?|payments?|pension|cash out)\b/, /\b(withdraw\w*|lump sums?|pension|payments?)\b.*\btax\w*\b/],
        not: [/\bdeath\b|\bdied\b|\bdeceased\b|\bbeneficiar|\bdeduct|\bcontribut|\boffset\b|\bdasp\b|\btemporary resident|\bdivision\b|\bdiv ?29[36]\b|\btransfer balance\b|\bfile number\b/],
        ask: [{ key: 'form', kind: 'choice', q: 'A lump sum or pension payments?', options: [{ v: 'lump', label: 'Lump sum', say: /\blump\b|\bwithdraw/ }, { v: 'pension', label: 'Pension payments', say: /\bpension\b|\bpayments?\b/ }] }, AGE_Q],
        answer: function (v) {
          var tfn = 'Under 60 with no TFN: ' + pct(R.no_tfn_withdrawal) + ' of the taxable component.';
          if (+v.age >= 60) return { head: 'Generally tax-free from 60', tone: 'positive', lines: [], cards: [v.form === 'lump' ? 'lump-tax-60' : 'pension-tax-60'] };
          if (v.form === 'lump') return { head: 'Taxable component: ' + R.lump_tax_under_pres, lines: ['Drawn proportionally from the taxable and tax-free components.', tfn], cards: ['lump-tax-60', 'pension-lump-tax-under-60', 'no-tfn-withdrawal'] };
          return { head: 'Taxable component at marginal rates', lines: ['A 15% offset may apply for a disability super benefit.', tfn], cards: ['pension-tax-60', 'no-tfn-withdrawal'] };
        }
      },
      {
        id: 'g-death-tax', title: 'How is a death benefit taxed?',
        match: [/\b(death|died|deceased|passed away|estate)\b.*\btax/, /\btax\w*\b.*\b(death|died|deceased|beneficiar\w*|estate)\b/],
        ask: [
          { key: 'form', kind: 'choice', q: 'Paid as a lump sum or a pension?', options: [{ v: 'lump', label: 'Lump sum', say: /\blump\b/ }, { v: 'pension', label: 'Pension', say: /\bpension\b|\breversionary\b/ }] },
          { key: 'who', kind: 'choice', q: 'Who receives it?', when: function (v) { return v.form === 'lump'; }, options: [{ v: 'spouse', label: 'Spouse or former spouse', say: /\b(spouse|wife|husband|partner|widow\w*)\b/ }, { v: 'child', label: 'Child under 18', say: /\bminor\b|\b(child|son|daughter|kid)\w* under 18\b/ }, { v: 'dependant', label: 'Financial dependant or interdependent', say: /\bfinancial(ly)? dependa|\binterdependen/ }, { v: 'adult', label: 'Adult child, not dependent', say: /\badult (child|son|daughter|kid)|\bnon[- ]?dependant/ }, { v: 'estate', label: 'The estate', say: /\bestate\b|\bexecutor\b/ }] },
          { key: 'over60', kind: 'choice', q: 'Was the member 60 or over at death?', when: function (v) { return v.form === 'pension'; }, options: [{ v: 'yes', label: '60 or over' }, { v: 'no', label: 'Under 60' }] },
          { key: 'benAge', kind: 'number', q: 'How old is the beneficiary?', when: function (v) { return v.form === 'pension' && v.over60 === 'no'; }, min: 0, max: 120 }
        ],
        answer: function (v) {
          if (v.form === 'lump') {
            if (v.who === 'adult') return { head: 'Up to ' + pct(R.death_tax_taxed) + ' on the taxed element', lines: ['And ' + pct(R.death_tax_untaxed) + ' on any untaxed element. The tax-free component isn’t taxed.', 'Adult children count as tax dependants only if they were financially dependent on the member.'], cards: ['death-tax-lump', 'dependant-tax'], calc: 'deathtax' };
            if (v.who === 'estate') return { head: 'Taxed as if paid to whoever benefits from the estate', lines: ['Tax-free for tax dependants; up to ' + pct(R.death_tax_taxed) + ' on the taxed element for others.'], cards: ['death-tax-lump', 'dependant-tax'], calc: 'deathtax' };
            return { head: 'Tax-free: they’re a tax dependant', tone: 'positive', lines: [], cards: ['death-tax-lump', 'dependant-tax'], calc: 'deathtax' };
          }
          var only = 'Only dependants can take a death benefit as a pension. A child’s pension stops at ' + R.reversionary_child_age + '; one 18 or over needs to be ' + R.reversionary_adult_child + '.';
          if (v.over60 === 'yes' || +v.benAge >= R.death_pension_age) return { head: 'Tax-free', tone: 'positive', lines: [v.over60 === 'yes' ? 'The member was 60 or over at death.' : 'The beneficiary is 60 or over.', only], cards: ['death-tax-pension', 'dependant-tax'] };
          return { head: 'Taxable component at marginal rates, with a ' + pct(R.death_pension_offset) + ' offset', lines: ['Both were under 60. Tax-free once the beneficiary turns 60.', only], cards: ['death-tax-pension', 'dependant-tax'] };
        }
      },
      {
        id: 'g-cc-cap', title: 'How much can they contribute before tax?',
        match: [/\bconcessional\b/, /\b(before[- ]tax|salary sacrific\w*|pre[- ]tax|deductible)\b.*\b(cap|limit|max\w*|how much|most)\b/, /\b(cap|limit|max\w*|how much|most)\b.*\b(before[- ]tax|salary sacrific\w*|pre[- ]tax)\b/, /\bcarry[- ]?forward\b/],
        not: [/\bnon[- ]?concessional\b|\bexcess\b|\bover the cap\b|\bnotice of intent\b|\bnoi\b|\bhow long\b/],
        ask: [{ key: 'tsb', kind: 'choice', q: 'Total super balance on the previous 30 June?', options: [{ v: 'under', label: 'Under $500,000' }, { v: 'over', label: '$500,000 or more' }, { v: 'unsure', label: 'Not sure' }] }],
        answer: function (v, c) {
          var out = { head: money(R.cc_cap) + ' this year (2026-27), across all funds', lines: ['Includes SG, salary sacrifice and personal contributions claimed as a deduction.'], cards: ['cc-cap'] };
          if (v.tsb === 'under') { out.lines.push('Unused cap from up to five earlier years can be added (carry-forward), oldest first.'); out.cards.push('carry-forward'); out.calc = 'carry'; }
          else if (v.tsb === 'over') out.lines.push('No carry-forward at $500,000 or more: the general cap is the limit.');
          else { out.lines.push('Under $500,000 on the previous 30 June? Then unused cap from up to five earlier years can be added (carry-forward).'); out.cards.push('carry-forward'); out.calc = 'carry'; }
          if (c.product === 'dbd') { out.lines.push('DBD: the defined benefit counts through notional taxed contributions (NTCs), generally lower than the actual contributions.'); out.cards.push('dbd-ntc'); }
          if (c.age != null && c.age >= 67 && c.age < 75) { out.lines.push('Aged ' + c.age + ': a deduction for personal contributions needs the work test (' + R.work_test + ').'); out.cards.push('work-test'); }
          if (c.age != null && c.age >= 75) { out.lines.push('Aged ' + c.age + ': voluntary contributions only until 28 days after the end of the month they turned 75.'); out.cards.push('contrib-age'); }
          return out;
        }
      },
      {
        id: 'g-ncc-cap', title: 'How much can they contribute after tax?',
        match: [/\bnon[- ]?concessional\b/, /\bbring[- ]?forward\b/, /\b(after[- ]tax|personal|voluntary|lump sum)\b.*\bcontribut\w*\b.*\b(cap|limit|max\w*|how much|most)\b/, /\b(cap|limit|max\w*|how much|most)\b.*\b(after[- ]tax|non[- ]?concessional)\b/],
        not: [/\bexcess\b|\bover the cap\b|\bco[- ]?contribution\b|\bspouse\b|\bdownsizer\b/],
        ask: [AGE_Q, { key: 'tsb', kind: 'money', q: 'Total super balance on the previous 30 June?', when: function (v) { return +v.age < R.bring_forward_age; } }],
        answer: function (v) {
          if (+v.age >= R.bring_forward_age) return { head: 'Generally no more voluntary contributions', tone: 'caution', lines: ['From 75: only mandated employer contributions and downsizer. Voluntary ones until 28 days after the end of the month they turn 75.'], cards: ['contrib-age', 'ncc-cap'] };
          var tsb = +v.tsb, row = T.bring_forward.rows.filter(function (r) { return r.tsb_below == null || tsb < r.tsb_below; })[0];
          if (!row.cap) return { head: 'Nil: total super balance is ' + money(R.tbc_general) + ' or more', tone: 'caution', lines: [], cards: ['ncc-cap', 'bring-forward'] };
          return { head: money(row.cap) + (row.cap > R.ncc_cap ? ' over ' + row.period.toLowerCase() + ' (bring-forward)' : ' this year'), tone: 'positive',
            lines: ['The general cap is ' + money(R.ncc_cap) + ' a year.' + (row.cap > R.ncc_cap ? ' Bring-forward needs them to be under ' + R.bring_forward_age + ' at some time in the year.' : ' No bring-forward at this balance.')],
            cards: ['ncc-cap', 'bring-forward'], calc: 'bringfwd' };
        }
      },
      {
        id: 'g-cocontrib', title: 'How much government co-contribution?',
        match: [/\bco[- ]?contrib\w*\b/, /\bgovernment\b.*\b(contribut\w*|top[- ]?up|match\w*|add)\b/],
        ask: [{ key: 'income', kind: 'money', q: 'Total income this year?' }, { key: 'ncc', kind: 'money', q: 'After-tax contributions this year?', optional: true }],
        answer: function (v) {
          var ncc = num(v.ncc), r = calcs.topups({ income: v.income, ncc: ncc != null ? ncc : R.cocontrib_max / R.cocontrib_rate }, rates);
          return { head: r.co > 0 ? (ncc != null ? money(r.co) : 'Up to ' + money(r.co)) : 'None at this income', tone: r.co > 0 ? 'positive' : 'caution',
            lines: ['50c per $1 of after-tax contributions, up to ' + money(R.cocontrib_max) + ', for income up to ' + money(R.cocontrib_lower) + '; nothing from ' + money(R.cocontrib_upper) + '.', ncc == null && r.co > 0 ? 'Needs ' + money(r.co / R.cocontrib_rate) + ' of after-tax contributions for that.' : '', 'Paid automatically the next year; needs a TFN.'].filter(Boolean),
            cards: ['co-contribution'], calc: 'topups' };
        }
      },
      {
        id: 'g-listo', title: 'Will they get LISTO?',
        match: [/\blisto\b/, /\blow income (super )?tax offset\b/],
        ask: [{ key: 'income', kind: 'money', q: 'Adjusted taxable income this year?' }, { key: 'cc', kind: 'money', q: 'Concessional contributions this year?', optional: true }],
        answer: function (v) {
          var cc = num(v.cc), r = calcs.topups({ income: v.income, cc: cc != null ? cc : R.listo_max / 0.15 }, rates);
          return { head: r.listo > 0 ? (cc != null ? money(r.listo) : 'Up to ' + money(R.listo_max)) : 'No: income is over ' + money(R.listo_income), tone: r.listo > 0 ? 'positive' : 'caution',
            lines: ['15% of concessional contributions, up to ' + money(R.listo_max) + ', for adjusted taxable income up to ' + money(R.listo_income) + '. The ATO pays it into super.'], cards: ['listo'], calc: 'topups' };
        }
      },
      {
        id: 'g-spouse', title: 'How much is the spouse contribution tax offset?',
        match: [/\bspouse\b.*\b(offset|contribut\w*|tax)\b/, /\bcontribut\w*\b.*\b(for|to) (my|their|his|her) (wife|husband|partner|spouse)\b/],
        not: [/\bsplit/, /\bdeath\b|\bdied\b|\bbis\b|\breversionary\b/],
        ask: [{ key: 'spouseIncome', kind: 'money', q: 'The spouse’s income?' }, { key: 'contribution', kind: 'money', q: 'How much are they contributing for the spouse?', optional: true }],
        answer: function (v) {
          var c = num(v.contribution), r = calcs.spouseOffset({ spouseIncome: v.spouseIncome, contribution: c != null ? c : 3000 }, rates);
          return { head: r.offset > 0 ? (c != null ? money(r.offset) : 'Up to ' + money(r.offset)) + ' tax offset' : 'No offset at this spouse income', tone: r.offset > 0 ? 'positive' : 'caution',
            lines: ['18% of up to $3,000 contributed: ' + money(R.spouse_offset_max) + ' at most if the spouse earns ' + money(R.spouse_offset_income) + ' or less, nothing from ' + money(R.spouse_offset_cutout) + '.', 'Not if the spouse’s total super balance is ' + money(R.tbc_general) + '+ or they’re over their non-concessional cap.'],
            cards: ['spouse-offset'], calc: 'spouse' };
        }
      },
      {
        id: 'g-div293', title: 'Will Division 293 tax apply?',
        match: [/\bdiv(ision)? ?293\b/, /\bextra (15% )?tax\b.*\b(high income|contribut\w*|250)/],
        ask: [{ key: 'income', kind: 'money', q: 'Income for Division 293 (taxable income, fringe benefits, net investment losses)?' }, { key: 'cc', kind: 'money', q: 'Concessional contributions this year?' }],
        answer: function (v, c) {
          var r = calcs.div293({ income: v.income, cc: v.cc }, rates), out = { cards: ['div293'], calc: 'div293', lines: [] };
          if (r.taxed > 0) { out.head = 'Likely: 15% on ' + money(r.taxed) + ' = ' + money(r.tax); out.tone = 'caution'; out.lines.push('Income plus concessional contributions: ' + money(r.total) + ', over ' + money(r.threshold) + ' by ' + money(r.over) + '. Taxed on the lower of that and the contributions.'); }
          else { out.head = 'Not likely'; out.tone = 'positive'; out.lines.push('Income plus concessional contributions: ' + money(r.total) + ', under ' + money(r.threshold) + '.'); }
          if (c.product === 'dbd') { out.lines.push('DBD: tax on defined benefit contributions is deferred to a debt account until a benefit is paid.'); out.cards.push('dbd-div293'); }
          return out;
        }
      },
      {
        id: 'g-default-cover', title: 'Do they have default insurance yet?',
        match: [/\b(default|automatic)\b.*\b(cover|insurance)\b/, /\b(why|when)\b.*\b(no|start|get|have)\b.*\b(cover|insurance)\b/, /\b(cover|insurance)\b.*\b(start|begin|kick in)\b/],
        not: [/\b(stop|cease|end|cancel|opt out|restart)\w*\b/, /\bdbd\b|\btransitioned\b/],
        ask: [AGE_Q, { key: 'bal', kind: 'choice', q: 'Is the balance $6,000 or more?', options: YES_NO, when: function (v) { return +v.age >= R.cover_start_age; } }],
        answer: function (v, c) {
          var dbd = c.product === 'dbd' ? ['DBD members: inbuilt benefits, plus default Death and TPD from the Insurer if eligible.'] : [];
          if (+v.age < R.cover_start_age || v.bal === 'no') return { head: 'Not yet: default cover starts at ' + R.cover_start_age + ' with a $6,000 balance', tone: 'caution',
            lines: ['Accumulation 1: 10 units of Death and TPD, from the next employer contribution (which must arrive within ' + R.cover_needs_contribution + ' days).', 'They can apply for up to 20 units earlier, within 180 days of starting with an eligible employer, without health evidence.'].concat(dbd), cards: ['default-cover', 'cover-early'].concat(c.product === 'dbd' ? ['dbd-insurance'] : []) };
          return { head: 'Yes, in Accumulation 1: 10 units of Death and TPD', tone: 'positive', lines: ['It starts with the next employer contribution, which must arrive within ' + R.cover_needs_contribution + ' days. Unless they opted out.', 'Up to 10 units of top-up within 180 days without health evidence.'].concat(dbd), cards: ['default-cover', 'topup-cover'].concat(c.product === 'dbd' ? ['dbd-insurance'] : []) };
        }
      },
      {
        id: 'g-cover-ends', title: 'When does their insurance stop?',
        match: [/\b(cover|insurance|tpd|income protection|death cover)\b.*\b(stop|cease|end|finish|until|age limit|run out)\w*\b/, /\b(stop|cease|end)\w*\b.*\b(cover|insurance)\b/, /\bwhat age\b.*\b(cover|insurance|tpd)\b/],
        not: [/\bopt out\b|\bcancel\b/],
        ask: [{ key: 'type', kind: 'choice', q: 'Which cover?', options: [{ v: 'death', label: 'Death', say: /\bdeath cover\b|\blife cover\b/ }, { v: 'tpd', label: 'TPD', say: /\btpd\b/ }, { v: 'ip', label: 'Income Protection', say: /\bincome protection\b|\bip\b/ }, { v: 'all', label: 'All of them' }] }, { key: 'age', kind: 'age', q: 'How old are they?', ctx: 'age', optional: true }],
        answer: function (v) {
          var AGES = { death: R.death_ceases, tpd: R.tpd_ceases, ip: R.ip_ceases }, NAMES = { death: 'Death', tpd: 'TPD', ip: 'Income Protection' }, age = num(v.age);
          var which = v.type === 'all' ? ['death', 'tpd', 'ip'] : [v.type];
          var head = which.map(function (k) { return NAMES[k] + ' at ' + AGES[k] + (age != null ? (age >= AGES[k] ? ' (already stopped)' : ' (' + (AGES[k] - age) + (AGES[k] - age === 1 ? ' year' : ' years') + ' away)') : ''); }).join(' · ');
          return { head: head, lines: ['It also stops after ' + R.cover_inactive + ' months in a row with no contribution or rollover (unless they elected to keep it), if premiums can’t be paid, on request, or on leaving UniSuper. Stopped for low funds or inactivity: apply within ' + R.cover_restart + ' days to restart.'], cards: ['cover-types', 'cover-stops', 'cover-restart'] };
        }
      },
      {
        id: 'g-tbc', title: 'What’s their transfer balance cap?',
        match: [/\btransfer balance\b/, /\btbc\b/, /\b(most|max\w*|limit|how much)\b.*\b(into|move to|put in)\b.*\bpension\b/],
        ask: [{ key: 'had', kind: 'choice', q: 'Have they had a retirement-phase pension (in any fund) before 1 July 2026?', options: [{ v: 'no', label: 'No, this is the first' }, { v: 'yes', label: 'Yes' }] }],
        answer: function (v) {
          var lines = ['A TTR counts only once it’s in retirement phase (at 65, or once a condition of release is reported).', 'A lifetime pension counts at its special value (' + R.special_value_factor + ' × the yearly amount).'];
          if (v.had === 'no') return { head: money(R.tbc_general), lines: ['The general cap for a first pension from 1 July 2026.'].concat(lines), cards: ['tbc-what', 'tbc-ttr'] };
          return { head: 'Their personal cap: ' + R.tbc_range, lines: ['It depends on their history: they can see it in ATO online services.'].concat(lines), cards: ['tbc-what', 'tbc-ttr', 'tbc-indexation'] };
        }
      },
      {
        id: 'g-downsizer', title: 'Can they make a downsizer contribution?',
        match: [/\bdownsiz\w*\b/, /\b(sell|sold|sale)\w*\b.*\b(home|house)\b.*\bsuper\b/],
        ask: [AGE_Q, { key: 'owned', kind: 'choice', q: 'Owned the home for 10 years or more?', options: YES_NO, when: function (v) { return +v.age >= 55; } }],
        answer: function (v) {
          if (+v.age < 55) return { head: 'Not yet: from age 55', tone: 'caution', lines: [], cards: ['downsizer'] };
          if (v.owned === 'no') return { head: 'No: the home must have been owned 10+ years', tone: 'caution', lines: [], cards: ['downsizer'] };
          return { head: 'Yes: up to ' + R.downsizer_amount, tone: 'positive', lines: ['From the sale proceeds. Doesn’t count to the contribution caps or need a total super balance test, but counts to the transfer balance cap.', 'ATO form plus the payment, generally within ' + R.downsizer_days + ' days of settlement.'], cards: ['downsizer', 'contrib-age'] };
        }
      },
      {
        id: 'g-contrib-age', title: 'Can they still contribute at their age?',
        match: [/\b(too old|age limit|still|after|over|at)\b.*\bcontribut\w*\b/, /\bcontribut\w*\b.*\b(age|too old|[4-9]\d)\b/, /\bwork test\b/],
        not: [/\bdownsiz|\bspouse\b|\bco[- ]?contrib|\bcap\b|\bconcessional\b/],
        ask: [AGE_Q],
        answer: function (v) {
          var age = +v.age;
          if (age >= 75) return { head: 'Only mandated employer contributions and downsizer', tone: 'caution', lines: ['Voluntary contributions until 28 days after the end of the month they turn 75.'], cards: ['contrib-age'] };
          if (age >= 67) return { head: 'Yes, all types', tone: 'positive', lines: ['To claim a deduction for personal contributions they need the work test: ' + R.work_test + ' in the year. The ATO checks it at tax time.'], cards: ['contrib-age', 'work-test'] };
          return { head: 'Yes, all types', tone: 'positive', lines: ['No work test under 67.' + (age >= 55 ? ' Downsizer contributions are open from 55.' : '')], cards: ['contrib-age'] };
        }
      },
      {
        id: 'g-preservation', title: 'What’s their preservation age?',
        match: [/\bpres[ea]rvation\b/, /\bpreserv\w* age\b/],
        ask: [{ key: 'dob', kind: 'dob', q: 'Date of birth?', ctx: 'dob', when: function (v, c) { return c.age == null || c.age >= 60; } }],
        answer: function (v, c) {
          var pa = 60;
          if (v.dob) T.preservation_age.rows.some(function (r) { if (v.dob < r.born_before) { pa = r.age; return true; } return false; });
          var reached = c.age != null ? c.age >= pa : null;
          return { head: String(pa) + (reached == null ? '' : reached ? ': reached' : ': not reached yet'), tone: reached ? 'positive' : undefined,
            lines: [v.dob ? 'Born ' + fmtIso(v.dob) + '.' : 'Anyone under 60 now was born after 1 July 1964, so theirs is 60.', 'Reaching it alone doesn’t release super: they also need a condition of release (or a TTR while working).'], cards: ['preservation-age', 'conditions-of-release'] };
        }
      },
      {
        id: 'g-inactive', title: 'Will their account go to the ATO?',
        match: [/\b(inactive|lost|dormant|unclaimed)\b.*\b(account|super|ato)\b/, /\b(sent|transfer\w*|go(es)?|moved?)\b.*\bto the ato\b/, /\bilba\b/],
        not: [/\btemporary resident|\bdasp\b|\bdeparting\b/],
        ask: [{ key: 'bal', kind: 'choice', q: 'Is the balance under $6,000?', options: YES_NO }, { key: 'months', kind: 'choice', q: 'No contributions or rollovers for 16 months?', options: YES_NO, when: function (v) { return v.bal === 'yes'; } }],
        answer: function (v, c) {
          var dbd = c.product === 'dbd' ? ['DBD accounts are excluded.'] : [];
          if (v.bal === 'yes' && v.months === 'yes') return { head: 'Yes: inactive low-balance accounts go to the ATO', tone: 'caution', lines: ['The ATO tries to combine it with another active account. Insurance also stops after ' + R.cover_inactive + ' months without contributions, unless they elected to keep it.'].concat(dbd), cards: ['ilba', 'cover-stops'] };
          return { head: 'No: it needs both under $6,000 and 16 months inactive', tone: 'positive', lines: dbd, cards: ['ilba'] };
        }
      },
      {
        id: 'g-dbd-switch', title: 'Can they still switch from the DBD to Accumulation 2?',
        match: [/\b(dbd|defined benefit)\b.*\b(switch|move|change|transfer|convert)\w*\b.*\b(acc\w*|accumulation)\b/, /\b(switch|move|transfer)\w*\b.*\b(out of|from) (the )?(dbd|defined benefit)\b/, /\baccumulation 2\b|\bacc ?2\b/],
        not: [/\bleav\w* (the|their|an?) (employer|job)\b|\btransitioned\b/],
        ask: [{ key: 'joined', kind: 'date', q: 'When did they join the DBD?', ctx: 'joined' }],
        answer: function (v, c) {
          var w = addMonths(v.joined, 12 * R.dbd_switch_years), open = w > c.today;
          return { head: open ? 'Yes, until ' + fmt(w) : 'No: the two years ended ' + fmt(w), tone: open ? 'positive' : 'caution',
            lines: open ? ['Within two years of joining (leave counts towards them). The defined benefit is worked out at the transfer date; inbuilt benefits stop and they can’t return to the DBD.', 'Transitioned cover is applied for on the same form: without an election there’s none.'] : ['They stay in the DBD unless they leave their employer or take another option.'],
            cards: ['dbd-switch-acc2'], calc: open ? 'dbdvs' : undefined };
        }
      },
      {
        id: 'g-dbip', title: 'Can they have the Defined Benefit Indexed Pension?',
        match: [/\bindexed pension\b/, /\bdbip\b/, /\b(dbd|defined benefit)\b.*\b(pension|income for life|lifetime)\b/],
        not: [/\bspouse\b|\bchild\w*\b|\bdied\b|\bdeath\b|\btax\w*\b|\bfamily law\b|\bcancel\b|\bcooling\b/],
        ask: [{ key: 'joined', kind: 'date', q: 'When did they join the DBD?', ctx: 'joined' }, { key: 'age', kind: 'age', q: 'How old are they?', ctx: 'age', optional: true, when: function (v) { return v.joined < '1998-07-01'; } }],
        answer: function (v) {
          if (v.joined >= '1998-07-01') return { head: 'No: only for members who joined before 1 July 1998', tone: 'caution', lines: ['A lifetime pension from the defined benefit isn’t open to them; an account-based Flexi Pension is.'], cards: ['dbip-what'] };
          var age = num(v.age), lines = [v.joined < '1990-01-01' ? 'Joined before 1990: they choose Division A or B.' : 'Joined from 1990: Division B.', 'They must have stayed in the DBD, and permanently retired after preservation age, ceased employment after 60, or reached 65. Not as a TTR; only the defined benefit component.'];
          if (age != null) lines.push(age >= 65 ? 'At ' + age + ' they’ve reached 65.' : age >= 60 ? 'At ' + age + ': once they retire or leave a job.' : 'At ' + age + ': not until preservation age (60).');
          return { head: 'Yes, if they’ve stayed in the DBD' + (v.joined < '1990-01-01' ? ': Division A or B' : ': Division B'), tone: 'positive', lines: lines, cards: ['dbip-what', 'dbip-division'], calc: 'dbip' };
        }
      },
      {
        id: 'g-ntc-grandfather', title: 'Are their NTCs grandfathered?',
        match: [/\bgrandfath\w*\b/, /\b(ntcs?|notional taxed)\b/],
        ask: [{ key: 'joined', kind: 'date', q: 'When did they join the DBD (open the DB account)?', ctx: 'joined' }],
        answer: function (v) {
          if (v.joined < '2009-05-12') return { head: 'Possibly: the DB account was opened before 12 May 2009', tone: 'positive', lines: ['If grandfathered, NTCs over the cap count as the cap (the ATO applies it).', 'It can be lost by leaving and rejoining, or a non-standard salary increase.'], cards: ['dbd-ntc'], calc: 'ntc' };
          return { head: 'No: grandfathering is for DB accounts opened before 12 May 2009', tone: 'caution', lines: ['NTCs count in full towards the concessional cap; there may still be room to salary sacrifice.'], cards: ['dbd-ntc', 'dbd-cap-options'], calc: 'ntc' };
        }
      }
    ];
    var byId = {};
    GUIDES.forEach(function (g) { byId[g.id] = g; });

    // The first guide whose wording the search matches (and none of its 'not' rules), or null.
    function match(q) {
      var t = ' ' + String(q || '').toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ') + ' ';
      for (var i = 0; i < GUIDES.length; i++) {
        var g = GUIDES[i];
        if ((g.not || []).some(function (re) { return re.test(t); })) continue;
        if (g.match.some(function (re) { return re.test(t); })) return g;
      }
      return null;
    }

    // Where a guide stands: each question with its value (typed here, or from the boxes), the next one to
    // ask, and the answer once nothing required is missing. ctx: { age, dob, product, joined, today, q }.
    // An answer typed here wins over the search's own words, which win over the boxes.
    var PRODUCT_TO = { rp: 'rp', ttr: 'ttr', bis: 'bis' };
    function fromCtx(step, c) {
      if (step.ctx === 'age') return c.age != null ? String(c.age) : null;
      if (step.ctx === 'dob') return c.dob || null;
      if (step.ctx === 'joined') return c.joined || null;
      if (step.ctx === 'product') return PRODUCT_TO[c.product] && step.options.some(function (o) { return o.v === PRODUCT_TO[c.product]; }) ? PRODUCT_TO[c.product] : null;
      return null;
    }
    // What the search itself already says: an account named in it, or an age ("at 67", "turning 60").
    function fromQuery(step, q) {
      if (!q) return null;
      if (step.kind === 'choice') { var o = step.options.filter(function (x) { return x.say && x.say.test(q); }); return o.length === 1 ? o[0].v : null; }
      if (step.kind === 'age') { var m = q.match(/\b(?:at|aged?|is|turn(?:ing|s|ed)?|im|theyre|hes|shes)\s+(\d{2})\b/); return m && +m[1] >= 14 && +m[1] <= 110 ? m[1] : null; }
      return null;
    }
    function run(g, answers, c) {
      var q = c.q ? ' ' + String(c.q).toLowerCase().replace(/[’']/g, '') + ' ' : '';
      answers = answers || {};
      var v = {}, steps = [], pending = null, later = [];
      for (var i = 0; i < g.ask.length; i++) {
        var s = g.ask[i];
        if (s.when && !s.when(v, c)) continue;
        var typed = answers[s.key], said = fromQuery(s, q), ctxVal = fromCtx(s, c);
        var val = typed != null && typed !== '' ? typed : said != null ? said : ctxVal;
        var row = { step: s, value: val, from: typed != null && typed !== '' ? 'typed' : said != null ? 'search' : ctxVal != null ? s.ctx : null };
        if (val == null) {
          if (s.optional) { later.push(row); continue; }
          pending = row; break;
        }
        v[s.key] = val;
        steps.push(row);
      }
      return { steps: steps, pending: pending, later: pending ? [] : later, result: pending ? null : g.answer(v, c), values: v };
    }

    return { list: GUIDES, byId: byId, match: match, run: run };
  }

  return { create: create };
})();
if (typeof module !== 'undefined') module.exports = CompanionGuides;
