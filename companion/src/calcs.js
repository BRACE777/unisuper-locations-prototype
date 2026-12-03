// Calculators beyond drawdown: contribution caps, carry-forward and bring-forward, government top-ups, the spouse
// contribution offset, Division 293, insurance cover by age and death benefit tax by beneficiary. Plain script (no modules) so it can be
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

  return { caps: caps, topups: topups, spouseOffset: spouseOffset, div293: div293, cover: cover, ipCover: ipCover,
    carryForward: carryForward, bringForward: bringForward, deathTax: deathTax };
})();
