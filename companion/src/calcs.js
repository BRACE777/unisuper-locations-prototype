// Calculators beyond drawdown: contribution caps, carry-forward and bring-forward, government top-ups, the spouse
// contribution offset, Division 293, insurance cover by age, death benefit tax by beneficiary, and the Defined Benefit
// Division (the defined benefit, notional taxed contributions, and a lifetime pension against the transfer balance cap). Plain script (no modules) so it can be
// inlined into the page and loaded by the tests through node:vm. Exposes `CompanionCalcs`.
// Every figure comes from rates.json (each with its PDS, form or website quote); anything the sources
// don't spell out is named in `assumed`, which the page shows with a red underline.
var CompanionCalcs = (function () {
  'use strict';

  function R(rates) { var r = {}; rates.rates.forEach(function (x) { r[x.id] = x.value; }); return r; }
  function num(v) { return v == null || v === '' || isNaN(v) ? 0 : +v; }

  // Concessional (before-tax) and non-concessional (after-tax) contributions against this year's caps.
  // in: salary, employerRate, salarySacrifice, personal (deducted personal), otherCc, carryForward (unused,
  //     from ATO online services), tsb (total super balance last 30 June), age, ncc (after-tax so far)
  function caps(input, rates) {
    var r = R(rates), out = { assumed: [] };
    out.employer = Math.round(num(input.salary) * num(input.employerRate));
    if (input.salary) out.assumed.push('employer-estimate');
    out.cc = out.employer + num(input.salarySacrifice) + num(input.personal) + num(input.otherCc);
    out.ccCap = r.cc_cap;
    var tsbKnown = input.tsb != null && input.tsb !== '';
    out.carryAllowed = tsbKnown && num(input.tsb) < r.carry_forward_tsb;
    out.carry = out.carryAllowed ? num(input.carryForward) : 0;
    if (num(input.carryForward) > 0) out.assumed.push('carry-forward-relevance');
    out.ccAvailable = out.ccCap + out.carry;
    out.ccLeft = Math.max(0, out.ccAvailable - out.cc);
    out.ccOver = Math.max(0, out.cc - out.ccAvailable);

    // After-tax: the bring-forward table sets this year's limit from the total super balance.
    var rows = rates.tables.bring_forward.rows, row = rows[0];
    if (tsbKnown) for (var i = 0; i < rows.length; i++) { if (rows[i].tsb_below == null || num(input.tsb) < rows[i].tsb_below) { row = rows[i]; break; } }
    var under75 = input.age == null || input.age === '' || num(input.age) < r.bring_forward_age;
    out.nccGeneral = tsbKnown && row.cap === 0 ? 0 : r.ncc_cap;
    out.nccAvailable = under75 ? (tsbKnown ? row.cap : r.ncc_cap) : out.nccGeneral;
    out.period = under75 && tsbKnown ? row.period : null;
    out.ncc = num(input.ncc);
    out.nccLeft = Math.max(0, out.nccAvailable - out.ncc);
    out.nccOver = Math.max(0, out.ncc - out.nccAvailable);
    out.bringForwardUsed = out.ncc > out.nccGeneral && out.nccGeneral > 0;
    if (under75 && tsbKnown && row.cap > r.ncc_cap) out.assumed.push('bring-forward-status');
    out.tsbKnown = tsbKnown; out.under75 = under75;
    return out;
  }

  // Government co-contribution and LISTO from income and contributions.
  function coContribution(income, ncc, r) {
    if (income >= r.cocontrib_upper || ncc <= 0) return 0;
    var max = income <= r.cocontrib_lower ? r.cocontrib_max : r.cocontrib_max * (r.cocontrib_upper - income) / (r.cocontrib_upper - r.cocontrib_lower);
    return Math.max(0, Math.min(max, ncc * r.cocontrib_rate));
  }
  function listo(income, cc, r) { return income <= r.listo_income ? Math.min(r.listo_max, cc * 0.15) : 0; }
  function topups(input, rates) {
    var r = R(rates), income = num(input.income), ncc = num(input.ncc), cc = num(input.cc);
    var out = { co: Math.round(coContribution(income, ncc, r) * 100) / 100, listo: Math.round(listo(income, cc, r) * 100) / 100, assumed: ['cocontrib-estimate', 'listo-estimate'] };
    // The co-contribution at every income, for this member's after-tax contributions (or the most possible).
    var forNcc = ncc > 0 ? ncc : r.cocontrib_max / r.cocontrib_rate;
    out.coCurve = [];
    for (var x = 30000; x <= 70000; x += 500) out.coCurve.push([x, coContribution(x, forNcc, r)]);
    out.lower = r.cocontrib_lower; out.upper = r.cocontrib_upper; out.max = r.cocontrib_max; out.listoIncome = r.listo_income; out.listoMax = r.listo_max;
    return out;
  }

  // Spouse contribution tax offset: 18% of the lesser of the contribution and $3,000 minus the spouse's income over
  // $37,000 (the ATO's own formula), so it reaches nil at $40,000.
  function spouseAmount(spouseIncome, contribution, r) {
    var limit = r.spouse_offset_max / 0.18, room = Math.max(0, limit - Math.max(0, spouseIncome - r.spouse_offset_income));
    return 0.18 * Math.max(0, Math.min(limit, contribution, room));
  }
  function spouseOffset(input, rates) {
    var r = R(rates), inc = num(input.spouseIncome), c = num(input.contribution);
    var out = { offset: Math.round(spouseAmount(inc, c, r) * 100) / 100, limit: r.spouse_offset_max / 0.18, max: r.spouse_offset_max,
      from: r.spouse_offset_income, to: r.spouse_offset_cutout, assumed: [], curve: [] };
    var forC = c > 0 ? c : out.limit;
    for (var x = 34000; x <= 41000; x += 100) out.curve.push([x, spouseAmount(x, forC, r)]);
    return out;
  }

  // Division 293: an extra 15% on pre-tax (concessional) contributions, on the lesser of those contributions
  // and the amount by which income plus them goes over $250,000. "Division 293 super contributions equal your
  // concessional contributions minus any excess concessional contributions" (How super works p12), so anything
  // over the cap (taxed separately) is left out.
  function div293(input, rates) {
    var r = R(rates), income = num(input.income), cc = num(input.cc), cap = r.cc_cap + num(input.carryForward);
    var counted = Math.min(cc, cap), excess = cc - counted, total = income + counted;
    var over = Math.max(0, total - r.div293_threshold), taxed = Math.min(counted, over);
    return { total: total, threshold: r.div293_threshold, counted: counted, excess: excess, over: over, taxed: taxed, tax: Math.round(taxed * 0.15),
      applies: over > 0 && counted > 0, assumed: ['div293-estimate'] };
  }

  // Unitised Death/TPD cover by age (Insurance in your super, premiums and unitised cover amounts).
  function cover(input, rates) {
    var rows = rates.tables.unit_cover.rows, units = num(input.units) || 0, age = input.age == null || input.age === '' ? null : num(input.age);
    var row = age == null ? null : rows.filter(function (x) { return x.age === age; })[0] || null;
    return {
      units: units, age: age, row: row, cover: row ? row.cover * units : null,
      premium: row ? { male: Math.round(row.death_m * units * 100) / 100, female: Math.round(row.death_f * units * 100) / 100 } : null,
      curve: rows.map(function (x) { return [x.age, x.cover * (units || 1)]; }),
      peak: rows.reduce(function (a, b) { return b.cover > a.cover ? b : a; }), minAge: rows[0].age, maxAge: rows[rows.length - 1].age
    };
  }

  // Income Protection (Insurance in your super): units of $100 a week. From salary, 85% ÷ 52 ÷ $100, rounded
  // UP to the next whole unit (the PDS examples: $120,000 -> 19.62 -> 20 units). Without health evidence, up
  // to the lesser of 23 units and that; with the Insurer's acceptance, up to the lesser of 69 units and that.
  // At claim, up to 73% of pre-disability income as cash and up to 12% into super; the
  // annual premium per unit by age, sex at birth, waiting period and benefit period. A to-age-65 benefit
  // period becomes two years from 63, so the two-year rates apply from then. Cover stops at 67.
  // in: salary, age, units (blank = the most allowed), wait ('90' | '60' | '30'), period ('2y' | '5y' | '65'), sex ('m' | 'f')
  var IP_COL = { '90m': 1, '90f': 2, '60m': 3, '60f': 4, '30m': 5, '30f': 6 };
  function ipRate(table, period, age, wait, sex, switchAge) {
    var p = period === '65' && age >= switchAge ? '2y' : period;
    var row = table.periods[p].filter(function (x) { return x[0] === age; })[0];
    return row ? row[IP_COL[wait + sex]] : null;
  }
  function ipCover(input, rates) {
    var r = R(rates), t = rates.tables.ip_premiums, salary = num(input.salary);
    var wait = input.wait || '90', period = input.period || '2y', sex = input.sex || 'm';
    var age = input.age == null || input.age === '' ? null : num(input.age);
    var bySalary = salary > 0 ? Math.ceil(Math.round(salary * r.ip_salary_pct / 52 / r.ip_unit_value * 1e6) / 1e6) : null;
    var noEvidence = bySalary == null ? r.ip_units_no_evidence : Math.min(r.ip_units_no_evidence, bySalary);
    var allowed = bySalary == null ? r.ip_units_max : Math.min(r.ip_units_max, bySalary);
    var units = input.units == null || input.units === '' ? noEvidence : num(input.units);
    var monthly = units * r.ip_unit_value * 52 / 12;
    var out = { units: units, bySalary: bySalary, noEvidence: noEvidence, allowed: allowed, overAllowed: units > allowed, needsEvidence: units > noEvidence && units <= allowed,
      noEvidenceMax: r.ip_units_no_evidence, transitionedMax: r.ip_units_transitioned, weekly: units * r.ip_unit_value, monthly: monthly,
      wait: wait, period: period, sex: sex, age: age, ceases: r.ip_ceases, switchAge: r.ip_to65_switch, maxUnits: r.ip_units_max };
    if (salary > 0) {
      var income = salary / 12;
      out.benefit = Math.min(monthly, income * r.ip_salary_pct);
      out.cash = Math.min(out.benefit, income * r.ip_cash_pct);
      out.toSuper = Math.min(out.benefit - out.cash, income * r.ip_super_pct);
      out.income = income;
    }
    var rate = age == null ? null : ipRate(t, period, age, wait, sex, r.ip_to65_switch);
    out.rate = rate;
    out.premium = rate == null ? null : Math.round(rate * units * 100) / 100;
    out.converted = period === '65' && age != null && age >= r.ip_to65_switch;
    out.curve = t.periods['2y'].map(function (row) { var a = row[0], x = ipRate(t, period, a, wait, sex, r.ip_to65_switch); return [a, (x || 0) * (units || 1)]; });
    return out;
  }

  // Carry-forward of unused concessional cap (How super works p12; the past caps from the ATO). Works through the
  // last five years: a year under its cap leaves the difference unused; a year over its cap uses unused amounts,
  // oldest first. This year's cap is then topped up with what's left, if the total super balance at the last
  // 30 June was under $500,000.
  // in: tsb, past (concessional contributions for each of the five years, oldest first; blank = none), now (this year)
  function carryForward(input, rates) {
    var r = R(rates), hist = rates.tables.cc_cap_history, past = input.past || [];
    var years = hist.rows.map(function (row, i) {
      var c = num(past[i]);
      return { fy: row.fy, cap: row.cap, contributed: c, blank: past[i] == null || past[i] === '', unused: Math.max(0, row.cap - c), left: 0, usedLater: 0, excess: 0 };
    });
    // Draws `amount` from the unused amounts before year `upTo`, oldest first. Returns what couldn't be covered.
    function draw(amount, upTo, log) {
      for (var j = 0; j < upTo && amount > 0; j++) {
        var take = Math.min(years[j].left, amount);
        if (take > 0) { years[j].left -= take; years[j].usedLater += take; amount -= take; if (log) log.push({ fy: years[j].fy, amount: take }); }
      }
      return amount;
    }
    years.forEach(function (y, i) {
      if (y.contributed > y.cap) y.excess = draw(y.contributed - y.cap, i);
      y.left = y.unused;
    });
    var out = { years: years, cap: r.cc_cap, fy: hist.current, threshold: r.carry_forward_tsb, assumed: ['carry-forward-history'] };
    out.tsbKnown = input.tsb != null && input.tsb !== '';
    out.allowed = !out.tsbKnown || num(input.tsb) < r.carry_forward_tsb;
    out.carry = years.reduce(function (t, y) { return t + y.left; }, 0);
    out.available = out.cap + (out.allowed ? out.carry : 0);
    out.now = num(input.now);
    out.used = [];
    out.over = out.now > out.cap ? (out.allowed ? draw(out.now - out.cap, years.length, out.used) : out.now - out.cap) : 0;
    out.carryUsed = out.used.reduce(function (t, u) { return t + u.amount; }, 0);
    out.room = Math.max(0, out.available - out.now);
    // The oldest year's amount expires at the end of this year; the rest, plus anything unused this year, carries on.
    out.expiring = { fy: years[0].fy, amount: years[0].left };
    out.nextYear = years.slice(1).reduce(function (t, y) { return t + y.left; }, 0) + Math.max(0, out.cap - out.now);
    return out;
  }

  // Bring-forward of the non-concessional cap (How super works p13; earlier years' caps and tables from the ATO).
  // A period starts in the first year after-tax contributions go over that year's cap. Its cap is fixed by the
  // first year's table (not indexed); later years can use what's left, unless the total super balance at the last
  // 30 June is at or over the general transfer balance cap. Periods that started in the last two years are counted.
  // in: tsb (last 30 June), age, prev (after-tax contributions in each of the last two years, oldest first),
  //     tsbBefore (balance at the 30 June before an earlier period started), now (this year)
  function nextFy(fy) { var a = parseInt(fy.slice(0, 4), 10) + 1; return a + '-' + String(a + 1).slice(2); }
  function bandFor(rows, tsb) { for (var i = 0; i < rows.length; i++) if (rows[i].tsb_below == null || tsb < rows[i].tsb_below) return rows[i]; return rows[rows.length - 1]; }
  function bringForward(input, rates) {
    var r = R(rates), hist = rates.tables.ncc_history.years, prev = input.prev || [], fy = rates.tables.ncc_history.current;
    var known = function (v) { return v != null && v !== ''; };
    var out = { fy: fy, cap: r.ncc_cap, tbc: r.tbc_general, assumed: [], history: [] };
    out.tsbKnown = known(input.tsb);
    out.under75 = !known(input.age) || num(input.age) < r.bring_forward_age;
    var period = null;
    hist.forEach(function (h, i) {
      var c = num(prev[i]);
      out.history.push({ fy: h.fy, cap: h.cap, contributed: c });
      if (period && i < period.start + period.years) { period.used.push({ fy: h.fy, amount: c }); return; }
      if (c > h.cap) {
        var band = known(input.tsbBefore) ? bandFor(h.rows, num(input.tsbBefore)) : h.rows[0];
        if (band.years >= 2) period = { start: i, fy: h.fy, years: band.years, cap: band.cap, used: [{ fy: h.fy, amount: c }], lengthAssumed: !known(input.tsbBefore) };
        else out.history[i].over = c - (band.cap || 0);
      }
    });
    if (period) out.assumed.push('bring-forward-earlier');
    var nowIndex = hist.length, lastIndex = period ? period.start + period.years - 1 : -1;
    out.now = num(input.now);
    if (period && lastIndex >= nowIndex) {
      // Part-way through a period: what's left of it, unless the balance has reached the transfer balance cap.
      var usedSoFar = period.used.reduce(function (t, u) { return t + u.amount; }, 0);
      period.left = Math.max(0, period.cap - usedSoFar);
      period.ends = lastIndex === nowIndex ? fy : nextFy(fy);
      period.nil = out.tsbKnown && num(input.tsb) >= r.tbc_general;
      out.running = period;
      out.available = period.nil ? 0 : period.left;
      out.leftAfter = Math.max(0, out.available - out.now);
      out.laterYears = period.ends === fy ? [] : [nextFy(fy)];
    } else {
      // A fresh year: this year's table, from the balance at the last 30 June.
      if (period) out.ended = period;
      var rows = rates.tables.bring_forward.rows, band = out.tsbKnown ? bandFor(rows, num(input.tsb)) : rows[0];
      var general = out.tsbKnown && band.cap === 0 ? 0 : r.ncc_cap;
      out.available = out.under75 ? (out.tsbKnown ? band.cap : rows[0].cap) : general;
      out.general = general;
      out.periodYears = out.under75 ? Math.round(out.available / r.ncc_cap) : 1;
      // Going over the annual cap this year starts a period: what's left carries into the next one or two years.
      out.triggers = out.under75 && out.now > general && out.periodYears >= 2;
      out.leftAfter = Math.max(0, out.available - out.now);
      out.laterYears = [];
      if (out.triggers) for (var k = 1, f = fy; k < out.periodYears; k++) { f = nextFy(f); out.laterYears.push(f); }
    }
    out.over = Math.max(0, out.now - out.available);
    return out;
  }

  // Death benefit tax by who receives it (How super works p18; Flexi Pension PDS p29-30). The benefit's tax-free and
  // taxable components go to every beneficiary in the same proportions. A lump sum to a tax dependant is tax-free;
  // to a non-dependant the taxable component is taxed (17% on the taxed element, 32% on any untaxed element). Only
  // dependants can take a pension: tax-free if the deceased was 60+ at death or the beneficiary is 60+; otherwise
  // the taxable part of each payment is taxed at marginal rates with a 15% offset.
  // in: balance, taxFree, untaxed (optional), age (deceased at death), benage (beneficiary)
  function deathTax(input, rates) {
    var r = R(rates), balance = num(input.balance);
    var taxFree = Math.min(balance, num(input.taxFree)), taxable = balance - taxFree;
    var untaxed = Math.min(taxable, num(input.untaxed)), taxed = taxable - untaxed;
    var out = { balance: balance, taxFree: taxFree, taxable: taxable, taxed: taxed, untaxed: untaxed,
      freePct: balance > 0 ? taxFree / balance : 0, taxedRate: r.death_tax_taxed, untaxedRate: r.death_tax_untaxed,
      pensionAge: r.death_pension_age, offset: r.death_pension_offset, childAge: r.reversionary_child_age, assumed: [] };
    if (untaxed > 0) out.assumed.push('death-untaxed');
    out.nonDep = { tax: Math.round(taxed * r.death_tax_taxed + untaxed * r.death_tax_untaxed) };
    out.nonDep.net = balance - out.nonDep.tax;
    out.nonDep.rate = balance > 0 ? out.nonDep.tax / balance : 0;
    var age = input.age == null || input.age === '' ? null : num(input.age), ben = input.benage == null || input.benage === '' ? null : num(input.benage);
    out.age = age; out.benage = ben;
    // Pension to a dependant: tax-free if either is 60 or over; null when an age is missing and the other isn't 60+.
    out.pensionFree = (age != null && age >= r.death_pension_age) || (ben != null && ben >= r.death_pension_age) ? true
      : age != null && ben != null ? false : null;
    return out;
  }

  // ----- Defined Benefit Division (DBD and Accumulation 2 PDS) -----
  // Lump Sum Factor by age when leaving: 18% at 40 or under, up 0.2% a year to 23% at 65 (part years by days).
  function dbdLsf(age, rates) {
    var rows = rates.tables.dbd_lsf.rows, a = num(age);
    if (a <= rows[0].age) return rows[0].pct;
    if (a >= rows[rows.length - 1].age) return rows[rows.length - 1].pct;
    var i = Math.floor(a) - rows[0].age, f = a - Math.floor(a);
    return rows[i].pct + (rows[i + 1].pct - rows[i].pct) * f;
  }
  // Contribution factor for a member contribution level (after tax, as a fraction): the PDS table row at or
  // below it, so a level between two rows gets the lower factor. Blank is the full 7%.
  function dbdCf(level, employer, rates) {
    var t = rates.tables.dbd_cf[employer === '14' ? 'e14' : 'e17'];
    if (level == null || level === '') return t[0][2];
    for (var i = 0; i < t.length; i++) if (num(level) >= t[i][0] - 1e-9) return t[i][2];
    return t[t.length - 1][2];
  }
  // in: salary (Benefit Salary), service (years), age, asf (fraction, blank 100%), employer ('17' or '14'),
  //     level (member contributions now, after tax, as a fraction; blank = full), reducedYears (years at that level,
  //     taken as the most recent), sf (Service Fraction now; blank = the ASF),
  //     preYears (years of service before 1 January 2015) and salary3 (three-year Benefit Salary, for those years),
  //     pre2002 (years before 1 January 2002) and asf03 (ASF at 31 December 2003; blank = asf), acf (given; blank = worked out)
  function dbd(input, rates) {
    var r = R(rates), S = num(input.salary), N = num(input.service), age = num(input.age);
    var asf = input.asf == null || input.asf === '' ? 1 : num(input.asf), sf = input.sf == null || input.sf === '' ? asf : num(input.sf);
    var cf = dbdCf(input.level, input.employer, rates), reduced = Math.min(N, input.level == null || input.level === '' ? 0 : num(input.reducedYears));
    var given = input.acf == null || input.acf === '' ? null : num(input.acf);
    var acfAt = function (n, red) { return given != null ? given : n > 0 ? Math.round(((n - red) + red * cf) / n * 10000) / 10000 : 1; };
    // Joined before 2015: service before then uses the three-year Benefit Salary, and the five-year one can't be
    // more than it. Inbuilt benefits use the two averaged by years (the apportioned Benefit Salary).
    var pre = Math.min(N, num(input.preYears)), S3 = pre > 0 && num(input.salary3) > 0 ? num(input.salary3) : S, S5 = Math.min(S, S3);
    var appAt = function (n) { return n > 0 ? (S3 * Math.min(pre, n) + S5 * Math.max(0, n - pre)) / n : S5; };
    var out = { salary: appAt(N), salary3: S3, salary5: S5, pre: pre, service: N, age: age, asf: asf, cf: cf, reducedYears: reduced, assumed: [] };
    out.acf = acfAt(N, reduced); out.acfGiven = given != null;
    out.lsf = dbdLsf(age, rates);
    // Joined before 2002 (Trust Deed B.7 and B.14): 15% extra on service before 2002, and 4% of salary for each
    // year before 1 December 2000. Both use the ASF at 31 December 2003 and no contribution factor.
    var q02 = Math.min(pre, num(input.pre2002)), q00 = Math.max(0, q02 - r.dbd_gap_2000), asf03 = input.asf03 == null || input.asf03 === '' ? asf : num(input.asf03);
    var supp = Math.round(S3 * q00 * r.dbip_supp_pct * asf03), impAt = function (a) { return Math.round(S3 * q02 * r.dbd_improve_pct * dbdLsf(a, rates) * asf03); };
    out.pre2002 = q02; out.pre2000 = q00; out.asf03 = asf03; out.supp = supp; out.improve = impAt(age); out.extras = supp + out.improve;
    if (q02 > 0) out.assumed.push('dbd-pre-2002');
    var dbAt = function (a, n, red) { return Math.round(appAt(n) * n * dbdLsf(a, rates) * asf * acfAt(n, red)) + supp + impAt(a); };
    out.db = dbAt(age, N, reduced);
    // The two parts the DBD formula is the sum of (adviser fact sheet, Diagram 2): service from 1 January 2015 on the
    // five-year Benefit Salary, service before then on the three-year one; the same three factors on each.
    var f = out.lsf * asf * out.acf;
    out.post = Math.max(0, N - pre);
    out.capped = pre > 0 && S > S3;
    out.part5 = Math.round(S5 * out.post * f);
    out.part3 = out.db - out.extras - out.part5;
    out.dbFull = Math.round(out.salary * N * out.lsf * asf) + out.extras;
    out.multiple = out.salary > 0 ? out.db / out.salary : 0;
    // Temporary incapacity and disablement: 60% of Benefit Salary a year, times the ASF, paid monthly.
    out.monthly = Math.round(out.salary * asf * r.dbd_income_pct / 12);
    out.lump = Math.round(out.salary * asf);
    out.tiYears = r.dbd_ti_years; out.disableAge = r.dbd_disable_age; out.deathAge = r.dbd_death_age; out.deathPct = r.dbd_death_pct;
    // Death or terminal medical condition: under 60 the greater of (a) and (b); (a) needs at least the set
    // member contribution level. From 60, the defined benefit.
    var need = input.employer === '14' ? r.dbd_death_a_14 : r.dbd_death_a_17;
    out.aNeeds = need;
    out.aAllowed = input.level == null || input.level === '' || num(input.level) >= need - 1e-9;
    var gf = Math.max(sf, asf);
    var deathAt = function (a, n, red) {
      if (a >= r.dbd_death_age) return { db: dbAt(a, n, red), a: null, b: null, paid: dbAt(a, n, red) };
      var to60 = r.dbd_death_age - a, S = appAt(n);
      var A = out.aAllowed ? Math.round(S * (n + to60) * r.dbd_death_pct * asf) + supp : null;
      var B = dbAt(a, n, red) + Math.round(S * to60 * r.dbd_death_pct * gf);
      return { to60: to60, a: A, b: B, bExtra: Math.round(S * to60 * r.dbd_death_pct * gf), db: dbAt(a, n, red), paid: Math.max(A || 0, B) };
    };
    out.death = deathAt(age, N, reduced);
    // Continued inbuilt benefit: an event within 90 days of leaving pays the death benefit less the leaving benefit.
    out.continued = Math.max(0, out.death.paid - out.db);
    if (pre > 0) out.assumed.push('dbd-three-year');
    if (input.sf == null || input.sf === '') out.assumed.push('dbd-service-fraction');
    // By leaving age, to 65: the same Benefit Salary, ASF and contribution level carry on.
    out.byAge = [];
    for (var a = Math.max(18, Math.floor(age)); a <= r.dbd_disable_age; a++) {
      var n = N + (a - age), red = reduced > 0 ? reduced + (a - age) : 0;
      out.byAge.push({ age: a, service: n, db: dbAt(a, n, red), death: deathAt(a, n, red).paid });
    }
    out.assumed.push('dbd-projection');
    return out;
  }

  // Reduction factor after a payment from the defined benefit component (partial withdrawals fact sheet).
  // in: kind ('disable' or 'split'), amount (split, hardship or compassionate), salary, service, age, asf, acf (fractions,
  //     blank 100%), already (reduction factor already on the statement, years), laterAge (blank 65), laterSalary (blank = salary)
  function dbdReduce(input, rates) {
    var r = R(rates), one = function (x) { return x == null || x === '' ? 1 : num(x); };
    var S = num(input.salary), N = num(input.service), age = num(input.age), asf = one(input.asf), acf = one(input.acf), disable = input.kind !== 'split';
    var already = Math.min(N, num(input.already)), end = r.dbd_disable_age;
    var out = { kind: disable ? 'disable' : 'split', salary: S, service: N, age: age, asf: asf, acf: acf, already: already, minService: r.dbd_reduce_min_service, endAge: end, assumed: ['dbd-reduce-later', 'dbd-reduce-pre2015'] };
    // Future service counts at a 100% contribution factor: that's the rule while on a disablement benefit.
    var at = function (a, sal, red) {
      var n = N + (a - age), f = n > 0 ? (N * acf + (a - age)) / n : 1;
      return Math.round(sal * Math.max(0, n - red) * dbdLsf(a, rates) * asf * f);
    };
    out.lsf = dbdLsf(age, rates);
    out.before = at(age, S, already);
    out.ok = true;
    if (disable) {
      // The whole lump sum or none of it: Benefit Salary × ASF, with 5 years off Benefit Service and income at 55%.
      out.ok = age < end && N - already >= r.dbd_reduce_min_service;
      out.why = age >= end ? 'age' : out.ok ? null : 'service';
      out.paid = out.ok ? Math.round(S * asf) : 0;
      out.factor = out.ok ? r.dbd_reduce_years : 0;
      out.monthlyFull = Math.round(S * asf * r.dbd_income_pct / 12);
      out.monthly = out.ok ? Math.round(S * asf * r.dbd_reduce_income_pct / 12) : out.monthlyFull;
      out.pctFull = r.dbd_income_pct; out.pct = r.dbd_reduce_income_pct;
      out.monthlyLess = out.monthlyFull - out.monthly;
    } else {
      // Amount paid ÷ defined benefit component × Benefit Service.
      out.asked = num(input.amount);
      out.paid = Math.min(out.asked, out.before);
      out.over = out.asked > out.before;
      out.factor = out.before > 0 ? out.paid / out.before * (N - already) : 0;
    }
    out.total = already + out.factor;
    out.after = at(age, S, out.total);
    out.laterAge = Math.max(age, input.laterAge == null || input.laterAge === '' ? end : num(input.laterAge));
    out.laterSalary = num(input.laterSalary) || S;
    out.laterService = N + (out.laterAge - age);
    out.laterLsf = dbdLsf(out.laterAge, rates);
    out.laterWithout = at(out.laterAge, out.laterSalary, already);
    out.laterWith = at(out.laterAge, out.laterSalary, out.total);
    out.byAge = [];
    for (var a = Math.max(18, Math.floor(age)); a <= end; a++) out.byAge.push({ age: a, without: at(a, S, already), with: at(a, S, out.total) });
    return out;
  }

  // A factor table by age, interpolated between birthdays; the ends hold outside it.
  function byAgeTable(t, age) {
    var rows = t.rows, a = num(age);
    if (a <= rows[0].age) return rows[0].pct;
    if (a >= rows[rows.length - 1].age) return rows[rows.length - 1].pct;
    var i = Math.floor(a) - rows[0].age, f = a - Math.floor(a);
    return rows[i].pct + (rows[i + 1].pct - rows[i].pct) * f;
  }
  // Defined Benefit Indexed Pension, a year (UniSuper fact sheet at 65; Trust Deed A.4, B.4 and Schedules 1 and 2 at
  // other ages). Division B for members who joined before 1 July 1998; before 1 January 1990, Division A or B.
  // in: joined ('a' before 1990, 'b' 1990 to June 1998), start (age the pension starts, 55 to 75; blank 65), salary3,
  //     salary5 (blank = salary3), pre (years before 2015), post (years from 2015 to 65; moved to the start age here),
  //     pre2000 (years before 1 December 2000), asf, asf03 (at 31 December 2003; blank = asf), acf, take (share taken as pension; blank = all)
  function dbIndexed(input, rates) {
    var r = R(rates), one = function (x) { return x == null || x === '' ? 1 : num(x); }, end = r.dbd_disable_age, pf = rates.tables.dbip_pf, cf = rates.tables.dbip_commute;
    var S3 = num(input.salary3), S5 = num(input.salary5) > 0 ? Math.min(num(input.salary5), S3) : S3, pre = num(input.pre), post65 = num(input.post);
    var asf = one(input.asf), asf03 = input.asf03 == null || input.asf03 === '' ? asf : num(input.asf03), acf = one(input.acf), Y = r.dbip_accrual_years;
    var lo = pf.rows[0].age, hi = pf.rows[pf.rows.length - 1].age, start = num(input.start) || end;
    var take = Math.max(0, Math.min(1, one(input.take))), q00 = Math.min(pre, num(input.pre2000)), q02 = q00 > 0 ? Math.min(pre, q00 + r.dbd_gap_2000) : 0;
    var accrued = function (n) { return (Math.min(n, Y) * r.dbip_accrual + Math.max(0, n - Y) * r.dbip_accrual_after) * asf; };
    function at(age) {
      var post = Math.max(0, post65 + age - end), F = byAgeTable(pf, age), L = dbdLsf(age, rates), early = Math.max(0, end - age);
      var o = { age: age, post: post, factor: F, lsf: L, supp: Math.round(S3 * q00 * r.dbip_supp_pct * asf03 * F / L) };
      var b1 = Math.round(S3 * pre * F * asf * acf), b2 = Math.round(S5 * post * F * asf * acf);
      o.b = { pre: b1, post: b2, total: b1 + b2 + o.supp };
      o.a = null;
      if (input.joined === 'a') {
        // 65: accrued percentage. Before: the greater of that less M(M + 12) ÷ 288 %, and the lesser of it and the 1.7%
        // formula less 4% a year. After: times the pension factor ÷ 1.7%.
        var p1 = accrued(pre), p2 = accrued(pre + post) - p1, full1 = S3 * p1 * acf, full2 = S5 * p2 * acf, k = 1, M = Math.floor(early * 12 + 1e-9), method = 'at65', u1 = full1, u2 = full2;
        if (age > end) { k = F / r.dbip_factor; method = 'after'; }
        else if (early > 0) {
          var k1 = 1 - M * (M + 12) / 288 / 100, flat1 = S3 * pre * r.dbip_factor * asf * acf, flat2 = S5 * post * r.dbip_factor * asf * acf, useFlat = flat1 + flat2 < full1 + full2, k2 = 1 - r.dbip_early_pct * early;
          k = k1; method = 'months';
          if ((useFlat ? flat1 + flat2 : full1 + full2) * k2 > (full1 + full2) * k1) { k = k2; method = 'simple'; if (useFlat) { u1 = flat1; u2 = flat2; } }
        }
        o.a = { pctPre: p1, pctPost: p2, pre: Math.round(u1 * k), post: Math.round(u2 * k), adjust: k, method: method, months: M };
        o.a.total = o.a.pre + o.a.post + o.supp;
      }
      return o;
    }
    var out = at(start);
    out.start = start; out.minAge = lo; out.maxAge = hi; out.ok = start >= lo && start <= hi;
    out.salary3 = S3; out.salary5 = S5; out.pre = pre; out.pre2000 = q00; out.asf = asf; out.asf03 = asf03; out.acf = acf; out.suppPct = r.dbip_supp_pct; out.endAge = end; out.take = take;
    out.assumed = ['dbip-service'];
    // Part or all as a lump sum: Division B, (100 − R)% of the DBD lump sum; Division A, the pension given up × the Schedule 1 factor.
    out.commute = byAgeTable(cf, start);
    var sup = Math.round(S3 * q00 * r.dbip_supp_pct * asf03);
    out.b.lumpFull = Math.round((S3 * pre + S5 * out.post) * out.lsf * asf * acf) + Math.round(S3 * q02 * r.dbd_improve_pct * out.lsf * asf03) + sup;
    if (out.a) out.a.lumpFull = Math.round((out.a.pre + out.a.post) * out.commute) + sup;
    [out.a, out.b].forEach(function (x) { if (x) { x.taken = Math.round(x.total * take); x.lump = Math.round(x.lumpFull * (1 - take)); } });
    if (take < 1) out.assumed.push('dbip-lump');
    out.special = (out.a ? Math.max(out.a.taken, out.b.taken) : out.b.taken) * r.special_value_factor;
    out.incomeCap = r.db_income_cap;
    out.byAge = [];
    for (var y = lo; y <= hi; y++) { var t = at(y); out.byAge.push({ age: y, a: t.a ? t.a.total : null, b: t.b.total }); }
    return out;
  }

  // Pensions paid after a Defined Benefit Indexed Pension member dies (DBIP PDS). Division A: shares of the original
  // entitlement, whatever was taken. Division B: shares of the pension being paid. Disabled child: 20% of the pension.
  // in: division ('a' or 'b'), full (full entitlement a year, indexed), paid (pension being paid a year; blank = full), spouse ('yes' or 'no'), kids, disabled
  function dbSurvivor(input, rates) {
    var r = R(rates), t = rates.tables.dbip_child, full = num(input.full), paid = input.paid == null || input.paid === '' ? full : Math.min(full, num(input.paid));
    var isA = input.division === 'a', base = isA ? full : paid, spouse = input.spouse !== 'no', kids = Math.floor(num(input.kids)), dis = Math.floor(num(input.disabled));
    var pctFor = function (withSpouse, n) { return n > 0 ? t[withSpouse ? 'spouse' : 'none'][Math.min(n, 4) - 1] : 0; };
    var out = { division: isA ? 'A' : 'B', full: full, paid: paid, base: base, hasSpouse: spouse, kids: kids, disabled: dis, spousePct: r.dbip_spouse_pct, childPct: pctFor(spouse, kids), disabledPct: r.dbip_disabled_pct };
    out.spouse = spouse ? Math.round(base * out.spousePct) : 0;
    out.child = Math.round(base * out.childPct);
    out.disabledPaid = Math.round(paid * out.disabledPct * dis);
    out.total = out.spouse + out.child + out.disabledPaid;
    out.otherSpouse = Math.round((isA ? paid : full) * out.spousePct);
    return out;
  }

  // Future defined benefit (DBD PDS; Trust Deed 32.3 and 35.2; salary reductions fact sheet). Starts from the
  // member's figures now and follows one of three paths to the age the benefit is taken:
  // - continue: keep working as now (the Service Fraction and member contributions now), salaries growing.
  // - defer: keep working as now to the leaving age, then deferred: both Benefit Salaries follow CPI, service
  //   counts at a zero Service Fraction, and the Lump Sum Factor follows age.
  // - change: as now until fromAge, then a different Service Fraction, full-time salary or contribution level.
  //   A lower salary counts one of three ways (cutWay): nothing (it comes into the five- and three-year averages),
  //   keep (contributions carry on at the old salary) or fraction (a lower Service Fraction instead).
  // Every path is worked out, so they can be compared at the same age.
  // in: as dbd() (salary, salary3, preYears, pre2002, asf03, service, age, asf, acf; fractions), sfNow (Service
  //     Fraction now; blank 100%), employer, level (member contributions now, after tax; blank = full),
  //     scenario ('continue', 'defer' or 'change'), takeAge (blank = the age the Lump Sum Factor stops rising, 65), leaveAge (blank = now) and
  //     deferYears (defer: taken at leaveAge + deferYears), fromAge (blank = now), sf (blank = sfNow),
  //     newSalary (full-time, today's dollars; blank = the same), newLevel (blank = level), cutWay,
  //     growth, cpi (fractions a year)
  function dbdFuture(input, rates) {
    var r = R(rates), one = function (x) { return x == null || x === '' ? 1 : num(x); }, blank = function (x) { return x == null || x === ''; };
    var S = num(input.salary), S3 = num(input.salary3) > 0 && num(input.preYears) > 0 ? num(input.salary3) : S, N = num(input.service), age = num(input.age);
    var asf = one(input.asf), acf = one(input.acf), sfNow = one(input.sfNow), g = num(input.growth), cpi = num(input.cpi);
    var asf03 = blank(input.asf03) ? asf : num(input.asf03), cfNow = dbdCf(input.level, input.employer, rates);
    var scenario = input.scenario === 'defer' || input.scenario === 'change' ? input.scenario : 'continue';
    var lsfRows = rates.tables.dbd_lsf.rows, lsfTop = lsfRows[lsfRows.length - 1].age;
    var clamp = function (x, lo, hi) { return Math.max(lo, Math.min(hi, x)); };
    var leave = clamp(blank(input.leaveAge) ? age : num(input.leaveAge), age, r.dbd_defer_75);
    var take = scenario === 'defer' ? Math.max(leave, leave + num(input.deferYears)) : Math.max(age, blank(input.takeAge) ? lsfTop : num(input.takeAge));
    var from = clamp(blank(input.fromAge) ? age : num(input.fromAge), age, take);
    var share = S > 0 && !blank(input.newSalary) ? num(input.newSalary) / S : 1;
    var sfNew = blank(input.sf) ? sfNow : num(input.sf), cfNew = blank(input.newLevel) ? cfNow : dbdCf(input.newLevel, input.employer, rates);
    var asNow = function (lo, hi) { return { from: lo, to: hi, work: true, sf: sfNow, cf: cfNow, share: 1 }; };
    var segs = {
      'continue': [asNow(age, Infinity)],
      defer: [asNow(age, leave), { from: leave, to: Infinity, work: false }],
      change: [asNow(age, from), { from: from, to: Infinity, work: true, sf: sfNew, cf: cfNew, share: share }]
    };
    var run = function (s5, s3, n, a, f, c) { return dbd({ salary: s5, salary3: s3, preYears: input.preYears, service: n, age: a, asf: f, acf: c, pre2002: input.pre2002, asf03: asf03 }, rates); };
    // The benefit if taken at age a on a path. Salary shares are kept by year, so the five- and three-year
    // averages take in only the years inside them (years before now count as today's salary).
    var at = function (path, a, way) {
      var k = 1, n = N, sfSum = asf * N, cfSum = acf * N, cfN = N, d = 0, end = age, parts = [];
      path.forEach(function (s) {
        var lo = Math.max(s.from, age), hi = Math.min(s.to, a), t = hi - lo;
        if (t <= 0) return;
        if (!s.work) { n += t; d += t; return; }
        var cut = s.share < 1 && way !== 'nothing';
        k *= Math.pow(1 + g, t); n += t; end = hi;
        sfSum += (cut && way === 'fraction' ? s.sf * s.share : s.sf) * t; cfSum += s.cf * t; cfN += t;
        parts.push({ from: lo, to: hi, share: cut ? 1 : s.share });
      });
      var avg = function (w) {
        var lo = end - w, inside = 0, sum = 0;
        parts.forEach(function (p) { var t = Math.min(p.to, end) - Math.max(p.from, lo); if (t > 0) { inside += t; sum += p.share * t; } });
        return (sum + (w - inside)) / w;
      };
      var c = Math.pow(1 + cpi, d);
      var x = run(S * k * avg(r.dbd_salary_years) * c, S3 * k * avg(r.dbd_salary3_years) * c, n, a,
        n > 0 ? Math.round(sfSum / n * 10000) / 10000 : asf, cfN > 0 ? Math.round(cfSum / cfN * 10000) / 10000 : acf);
      return { db: x.db, real: Math.round(x.db / Math.pow(1 + cpi, a - age)), x: x };
    };
    var cutWay = input.cutWay === 'keep' || input.cutWay === 'fraction' ? input.cutWay : 'nothing';
    var out = { age: age, takeAge: take, lsfTop: lsfTop, leaveAge: leave, fromAge: from, deferred: take - leave, scenario: scenario, sfNow: sfNow, cfNow: cfNow, sf: sfNew, cfNew: cfNew,
      share: share, newSalary: S * share, cut: share < 1, cutWay: cutWay, growth: g, cpi: cpi, window: r.dbd_salary_years, deferAt: r.dbd_defer_75, assumed: ['dbd-future'] };
    out.nowR = run(S, S3, N, age, asf, acf); out.now = out.nowR.db;
    out.changed = from < take && (share !== 1 || sfNew !== sfNow || cfNew !== cfNow);
    out.paths = {};
    Object.keys(segs).forEach(function (key) {
      var way = key === 'change' ? cutWay : 'nothing', p = at(segs[key], take, way);
      p.key = key;
      // Taken at each age from now, along this path (before the leaving age, the defer path is leaving then).
      p.byAge = [];
      for (var a2 = Math.floor(age); a2 <= Math.ceil(take); a2++) { var a = clamp(a2, age, take), q = at(segs[key], a, way); p.byAge.push({ age: a, db: q.db, real: q.real }); }
      out.paths[key] = p;
    });
    if (out.cut) {
      out.options = {};
      ['nothing', 'keep', 'fraction'].forEach(function (w) { var q = at(segs.change, take, w); out.options[w] = { take: q.db, asf: q.x.asf }; });
      if (scenario === 'change') out.assumed.push('dbd-cut');
    }
    if (scenario === 'defer' && out.deferred > 0) out.assumed.push('dbd-defer-cpi');
    var p = out.paths[scenario];
    out.x = p.x; out.db = p.db; out.real = p.real; out.byAge = p.byAge;
    return out;
  }

  // Service bought before 1 July 1998: the greater of the purchase amount with DBD investment returns and the
  // formula value (fact sheet; Regulation 2.A). in: account, years, salary, age, asf
  function dbdAdded(input, rates) {
    var asf = input.asf == null || input.asf === '' ? 1 : num(input.asf), age = num(input.age), L = dbdLsf(age, rates), F = byAgeTable(rates.tables.dbip_pf, age);
    var out = { account: num(input.account), years: num(input.years), salary: num(input.salary), age: age, asf: asf, lsf: L, factor: F, assumed: ['dbd-added'] };
    out.formula = Math.round(out.salary * out.years * L * asf);
    out.value = Math.max(out.account, out.formula);
    out.uses = out.account > out.formula ? 'account' : 'formula';
    out.canPension = age >= rates.tables.dbip_pf.rows[0].age;
    out.pension = Math.max(Math.round(out.account * F / L), Math.round(out.salary * out.years * F * asf));
    return out;
  }

  // Transitioned cover on leaving the DBD (Insurance in your super p10-12 and 19-20).
  // in: to ('1' or '2'), salary (Benefit Salary), pay (salary last reported; blank = salary), age, asf (the greater of the Service
  //     Fraction and ASF), sex ('m' or 'f'), occ ('white' or 'pro'), style ('unit' or 'fixed'), tpd (TPD cover already held)
  function transitioned(input, rates) {
    var r = R(rates), S = num(input.salary), pay = num(input.pay) || S, age = Math.floor(num(input.age)), gf = input.asf == null || input.asf === '' ? 1 : num(input.asf), sex = input.sex === 'f' ? 'f' : 'm';
    var c2 = function (x) { return Math.round(x * 100 + 1e-6) / 100; }, occ = input.occ === 'pro' ? r.professional_factor : 1, cap = r.dbd_transitioned_cap;
    var out = { to: input.to === '2' ? '2' : '1', age: age, salary: S, pay: pay, gf: gf, occ: occ, cap: cap, tpdCap: r.dbd_transitioned_tpd, sex: sex, fixed: input.style === 'fixed', deathAge: r.dbd_death_age, assumed: ['tc-amount'] };
    out.to60 = Math.max(0, r.dbd_death_age - num(input.age));
    out.inbuilt = Math.round(S * out.to60 * r.dbd_death_pct * gf);
    out.capped = out.inbuilt > cap;
    var want = Math.min(out.inbuilt, cap), u = rates.tables.unit_cover.rows.filter(function (x) { return x.age === age; })[0], p = rates.tables.cover_per_1000.rows.filter(function (x) { return x[0] === age; })[0];
    out.unitValue = u ? u.cover : null; out.units = null; out.death = 0;
    if (want > 0 && u) {
      if (out.fixed) out.death = Math.ceil(want / 1000) * 1000;
      else { out.exact = want / u.cover; out.units = Math.ceil(out.exact - 1e-9); if (out.units * u.cover > cap) out.units = Math.floor(cap / u.cover); out.death = out.units * u.cover; }
    }
    out.tpd = Math.min(out.death, Math.max(0, out.tpdCap - num(input.tpd)));
    out.tpdLimited = out.tpd < out.death;
    out.deathCost = p ? c2(out.death / 1000 * p[sex === 'm' ? 1 : 2] * occ / 12) : 0;
    out.tpdCost = p ? c2(out.tpd / 1000 * p[sex === 'm' ? 3 : 4] * occ / 12) : 0;
    out.deathRate = p ? p[sex === 'm' ? 1 : 2] : null; out.tpdRate = p ? p[sex === 'm' ? 3 : 4] : null;
    // Income Protection: 85% of salary in $100-a-week units, rounded up, to 34; 90-day wait, two-year benefit period.
    out.ipMax = r.ip_units_transitioned; out.ipOk = age < r.ip_ceases; out.ipNear = age === r.ip_ceases - 1;
    out.ipExact = pay * r.ip_salary_pct / 52 / r.ip_unit_value;
    out.ipUnits = out.ipOk ? Math.min(out.ipMax, Math.ceil(Math.round(out.ipExact * 1e6) / 1e6)) : 0;
    out.ipWeekly = out.ipUnits * r.ip_unit_value; out.ipMonthly = Math.round(out.ipWeekly * 52 / 12);
    out.ipRate = ipRate(rates.tables.ip_premiums, '2y', age, '90', sex, r.ip_to65_switch);
    out.ipCost = out.ipRate ? c2(out.ipUnits * out.ipRate * occ / 12) : 0;
    out.cost = c2(out.deathCost + out.tpdCost + out.ipCost);
    out.inbuiltMonthly = Math.round(S * gf * r.dbd_income_pct / 12);
    out.young = age < r.cover_start_age;
    return out;
  }

  // Defined benefit against the same contributions in Accumulation 2, from joining. The break-even return is the yearly
  // return, after fees and tax, at which the two are equal.
  // in: salary (now), age (at joining), years, growth (salary, fraction), ret (fraction; blank = break-even only), asf
  function dbdVs(input, rates) {
    var r = R(rates), S = num(input.salary), age = num(input.age), T = Math.max(1, Math.round(num(input.years))), g = num(input.growth), asf = input.asf == null || input.asf === '' ? 1 : num(input.asf);
    var pay = function (i) { return S * Math.pow(1 + g, i - 1); }, rate = r.dbd_employer_db * (1 - r.contributions_tax) + r.dbd_member_full;
    var dbAt = function (t) { var n = Math.min(t, r.dbd_salary_years), sum = 0; for (var i = t - n + 1; i <= t; i++) sum += pay(i); return Math.round(sum / n * t * dbdLsf(age + t, rates) * asf); };
    var accAt = function (t, x) { var sum = 0; for (var i = 1; i <= t; i++) sum += pay(i) * asf * rate * Math.pow(1 + x, t - i + 0.5); return sum; };
    var even = function (t) { var lo = -0.5, hi = 1, goal = dbAt(t); for (var k = 0; k < 60; k++) { var m = (lo + hi) / 2; if (accAt(t, m) < goal) lo = m; else hi = m; } return (lo + hi) / 2; };
    var has = input.ret != null && input.ret !== '', out = { salary: S, age: age, years: T, growth: g, rate: rate, db: dbAt(T), paidIn: Math.round(accAt(T, 0)), ret: has ? num(input.ret) : null, breakEven: even(T), assumed: ['dbd-vs'] };
    out.acc = has ? Math.round(accAt(T, num(input.ret))) : null;
    out.byYear = [];
    for (var t = 1; t <= T; t++) out.byYear.push({ year: t, db: dbAt(t), acc: has ? Math.round(accAt(t, num(input.ret))) : null });
    return out;
  }

  // Notional taxed contributions against the concessional cap (DBD PDS; ATO for grandfathering).
  // With no NTC figure, it's estimated: 1.2 × (new entrant rate × 1 July salary × days ÷ 365 − after-tax member
  // contributions to the defined benefit component). in: salary, share (full-time share, fraction), employer ('17' or '14'),
  //     joined ('a' before 1990, 'b' to 30 June 1998, 'c' to 11 May 2009, 'd' later, 'w' transferred from WEHI), paid ('before' or 'after' tax), level (fraction, in that basis)
  function ntcEstimate(input, rates) {
    var r = R(rates), t = rates.tables[input.employer === '14' ? 'ntc_rates_14' : 'ntc_rates_17'].rows, after = input.paid === 'after', col = after ? 0 : 1;
    var lvl = input.level == null || input.level === '' ? t[0][col] : num(input.level), rowAt = t[t.length - 1];
    for (var i = 0; i < t.length; i++) if (lvl >= t[i][col] - 1e-9) { rowAt = t[i]; break; }
    var S = num(input.salary), share = input.share == null || input.share === '' ? 1 : Math.min(1, num(input.share));
    var out = { salary: S, share: share, level: lvl, after: after, full: rowAt === t[0], multiplier: r.ntc_multiplier, rate: rowAt[input.joined === 'a' ? 2 : input.joined === 'b' ? 3 : 4] };
    if (input.joined === 'w') out.rate = rates.tables.ntc_rates_wehi[input.employer === '14' ? 'e14' : 'e17'][t.indexOf(rowAt)];
    out.gross = Math.round(out.multiplier * out.rate * S * share);
    // 1.2 × (rate × salary − after-tax contributions): the 1.2 applies to both.
    out.less = after ? Math.round(out.multiplier * S * share * lvl) : 0;
    out.ntc = Math.max(0, out.gross - out.less);
    // The 3% goes to the accumulation component only with a 17% employer and full member contributions.
    out.employerAcc = input.employer !== '14' && out.full ? Math.round(S * share * r.dbd_employer_acc) : 0;
    return out;
  }
  // in: ntc, accEmployer, sacrifice, personal (claimed), grandfathered ('yes' or 'no'), cap (optional override)
  function ntc(input, rates) {
    var r = R(rates), cap = input.cap != null && input.cap !== '' ? num(input.cap) : r.cc_cap;
    var typed = input.ntc != null && input.ntc !== '', est = num(input.salary) > 0 ? ntcEstimate(input, rates) : null;
    var out = { cap: cap, reported: typed || !est ? num(input.ntc) : est.ntc, est: est, estimated: !typed && !!est, assumed: [],
      grandfathered: input.grandfathered ? input.grandfathered === 'yes' : /^[abcw]$/.test(input.joined || '') };
    out.ntc = out.grandfathered ? Math.min(out.reported, cap) : out.reported;
    out.capped = out.reported - out.ntc;
    out.employerAcc = input.accEmployer != null && input.accEmployer !== '' ? num(input.accEmployer) : est ? est.employerAcc : 0;
    out.acc = out.employerAcc + num(input.sacrifice) + num(input.personal);
    if (out.estimated) out.assumed.push('ntc-estimate');
    out.total = out.ntc + out.acc;
    out.left = Math.max(0, cap - out.total);
    out.over = Math.max(0, out.total - cap);
    if (out.grandfathered) out.assumed.push('ntc-grandfathering');
    // UniSuper's options when the cap is exceeded, worked from the estimate: contributions after tax, or (17% employer)
    // down to 5.25% before tax, which sends the 3% to the defined benefit instead.
    out.options = [];
    if (est && !typed && out.over > 0 && est.full && !est.after) {
      var other = num(input.sacrifice) + num(input.personal), total = function (e) {
        var o = {}; Object.keys(input).forEach(function (k) { o[k] = input[k]; }); Object.keys(e).forEach(function (k) { o[k] = e[k]; });
        var x = ntcEstimate(o, rates); return (out.grandfathered ? Math.min(x.ntc, cap) : x.ntc) + x.employerAcc + other;
      };
      if (input.employer !== '14') out.options.push({ id: 'reduce', total: total({ level: rates.tables.ntc_rates_17.rows[1][1] }) });
      out.options.push({ id: 'after', total: total({ paid: 'after', level: '' }) });
      out.options.forEach(function (x) { x.over = Math.max(0, x.total - cap); });
    }
    return out;
  }

  // Lifetime pension (a capped defined benefit income stream) and the transfer balance cap (ATO).
  // Annual entitlement = first payment ÷ days it covers × 365; special value = annual entitlement × 16.
  // in: payment, days, abp (account-based pension credits, optional)
  function dbPension(input, rates) {
    var r = R(rates), days = num(input.days) || 14;
    var out = { payment: num(input.payment), days: days, factor: r.special_value_factor, tbc: r.tbc_general, incomeCap: r.db_income_cap, abp: num(input.abp), assumed: [] };
    out.annual = Math.round(out.payment / days * 365);
    out.special = out.annual * r.special_value_factor;
    out.credits = out.special + out.abp;
    // Credits from capped defined benefit income streams alone never make an excess; with an account-based
    // pension as well, the excess may have to be commuted from the account-based pension.
    out.excess = out.abp > 0 ? Math.max(0, out.credits - out.tbc) : 0;
    out.commute = Math.min(out.abp, out.excess);
    out.overIncomeCap = Math.max(0, out.annual - out.incomeCap);
    // From 60, half of the income over the cap is assessable.
    out.assessable = Math.round(out.overIncomeCap * r.db_income_over_pct);
    out.assumed.push('tbc-general');
    return out;
  }

  return { caps: caps, topups: topups, spouseOffset: spouseOffset, div293: div293, cover: cover, ipCover: ipCover,
    carryForward: carryForward, bringForward: bringForward, deathTax: deathTax,
    dbd: dbd, dbdLsf: dbdLsf, dbdCf: dbdCf, dbdReduce: dbdReduce, dbIndexed: dbIndexed, dbSurvivor: dbSurvivor, dbdFuture: dbdFuture, dbdAdded: dbdAdded, transitioned: transitioned, dbdVs: dbdVs, ntcEstimate: ntcEstimate, ntc: ntc, dbPension: dbPension };
})();
