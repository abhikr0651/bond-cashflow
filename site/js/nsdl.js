/* Live lookup: NSDL India Bond Info answers for one ISIN, turned into bond terms for the page.
   Rule: pass on a value only when its meaning is certain. NSDL's cashflow schedule is typed in by issuers and is sometimes wrong,
   so its amounts are passed on only if the engine accepts every line. Signs of trouble (instalments, a coupon that depends on the
   holder, a step-up) are read from the raw answer first, before any of those checks can throw a line away. */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'), require('./readers.js'), require('./im.js')); else root.BondLive = factory(root.BondEngine, root.BondRecords, root.ImReader); })(typeof self !== 'undefined' ? self : this, function (E, N, IM) {
'use strict';
const BASE = 'https://www.indiabondinfo.nsdl.com/bds-service/v1/public/bdsinfo/', CALLS = ['coupondetail', 'instruments', 'credit-ratings', 'listings', 'defaultdetail', 'redemptions'];

const text = x => String(x == null ? '' : x).replace(/\s+/g, ' ').trim(), val = x => { const t = text(x); return /^(-|na|n\.a\.?|null|nil)?$/i.test(t) ? '' : t; };
const PRINCIPAL = /redemption|principal|maturity|call|put/i, amount = r => (typeof r.amountPayable === 'number' ? r.amountPayable : N.num(r.amountPayable)), day = s => E.parseDate(N.isoDate(s)), sum = a => a.reduce((x, y) => x + y, 0);

// Payment lines grouped by due date. Interest and principal of one date may be paid on different days. Returns null when any line is unclear.
function schedule(list) {
  const by = {};
  for (const r of list || []) {
    const ev = val(r.cashFlowsEvent), due = N.isoDate(r.dueDate), pay = N.isoDate(r.paymentDate), amt = amount(r), interest = /^interest$/i.test(ev);
    if (!due || amt == null || (!interest && !PRINCIPAL.test(ev))) return null;
    const o = by[due] || (by[due] = { date: due, interest: 0, principal: 0, n: { i: 0, p: 0 }, paid: { i: '', p: '' } }), k = interest ? 'i' : 'p';
    if (++o.n[k] > 1) return null; // the same payment twice, or a payment in parts: not certain
    o[interest ? 'interest' : 'principal'] = amt; o.paid[k] = pay;
  }
  const rows = Object.values(by).sort((a, b) => (a.date < b.date ? -1 : 1));
  rows.forEach(o => { o.pay = (o.interest ? o.paid.i : '') || o.paid.p || o.paid.i; if (o.interest && o.principal && o.paid.p && o.paid.p !== o.pay) o.payP = o.paid.p; delete o.n; delete o.paid; });
  return rows.length ? rows : null;
}

// Call and put options. NSDL's text is free: the option date comes first, then the notice date, the notice time and other words, split by semicolons.
// Only a date from the first part is used. A date that is given as "the end of 5 years from allotment" is worked out and marked.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], COUNT = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const EMPTY = /^\W*(n\W?a\W?|nil|no|none|null|not applicable|as (set out in|per) (the )?(kid|dtd|term ?sheet|debenture trust deed|mcf)( attached)?)?\W*$/i;
function optionDates(s) {
  const o = [], M = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*', put = (y, m, d) => { y = +y < 100 ? +y + 2000 : +y; const x = E.ser(y, m, +d), p = E.parts(x); if (p.d === +d && p.m === m) o.push(E.iso(x)); }; let x;
  const a = new RegExp('(?:^|[^\\d])(\\d{1,2})\\s*(?:st|nd|rd|th)?[\\s\\-/.,]*(?:of\\s+)?' + M + '[\\s\\-/.,]*(\\d{4}|\\d{2})(?!\\d)', 'gi'), b = new RegExp('\\b' + M + '[\\s.]*(\\d{1,2})(?:st|nd|rd|th)?[\\s,]+(\\d{4})\\b', 'gi'), c = /(?:^|[^\d])(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?!\d)/g, mon = w => MONTHS.indexOf(w.toLowerCase()) + 1;
  while ((x = a.exec(s))) put(x[3], mon(x[2]), x[1]); while ((x = b.exec(s))) put(x[3], mon(x[1]), x[2]); while ((x = c.exec(s))) if (+x[2] <= 12) put(x[3], +x[2], x[1]); return [...new Set(o)].sort();
}
function options(red, allot) {
  const list = [], say = [], from = E.parseDate(allot);
  for (const kind of ['call', 'put']) {
    const o = (red || {})[kind + 'Option'] || {}, parts = text(o.specifiedDates || '').split(';').map(text), first = EMPTY.test(parts[0]) ? '' : parts[0], rest = parts.slice(1).filter(p => !EMPTY.test(p) && /option|exercis|redemption/i.test(p) && /\b(after|end of|expiry|every|date)\b/i.test(p)); if (!first && !rest.length) continue;
    let D = optionDates(first), worked = false; const all = parts.join(' '), pc = /\b(\d{2,3})(?:[. ](\d{1,2}))?\s*(?:%|per ?cent(?:age)?)\s*(?:of\s+)?(?:the\s+)?(?:face|principal|nominal)/i.exec(all), price = pc ? +(pc[1] + '.' + (pc[2] || 0)) : 100, odd = price < 50 || price > 150 || (!pc && /exercised at (?!par|any|the end)/i.test(all));
    if (!D.length && from != null && first) { // "at the end of 5 years from the date of allotment", "on or after the tenth anniversary"
      const m = [...first.matchAll(/\b(\d{1,3}|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?:st|nd|rd|th)?\s*(?:\([a-z -]+\)\s*)?(years?|months?|days?|anniversary)\b(?!\W*(?:prior|notice|before))/gi)], unit = x => (/^m/i.test(x[2]) ? 'm' : /^d/i.test(x[2]) ? 'd' : 'y'), n = { y: 0, m: 0, d: 0 };
      if (m.length && new Set(m.map(unit)).size === m.length && m.some(x => unit(x) !== 'd') && /allot|issue|expiry|\bend of/i.test(first) && !/determined|disburse/i.test(first)) { m.forEach(x => { const k = COUNT.indexOf(x[1].toLowerCase()); n[unit(x)] = k > 0 ? k : +x[1]; }); D = [E.iso(E.addMonths(from, n.y * 12 + n.m, false) + n.d)]; worked = true; }
    }
    D.forEach(d => list.push(Object.assign({ kind, date: d, price: price < 50 || price > 150 ? 100 : price }, worked ? { worked: true } : {}, odd ? { odd: true } : {}))); say.push((kind === 'call' ? 'Call' : 'Put') + ' option: "' + (first || rest[0]).slice(0, 180) + '"');
  }
  return say.length ? { list: list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind < b.kind ? -1 : 1)), text: say.join('. ') } : null;
}

// NSDL's list of repayments, when it adds up: either to the face value, or, for a face value that NSDL has already reduced, the repayments still to come do.
// Real NSE deals agree with prices worked out from it (test/deals.test.js), but it is typed in by issuers, so the RM still compares it with the IM.
function repayments(rows, f) {
  if (!rows || !fixed(f) || !(f.freq > 0) || !f.face || !f.maturity) return null; const P = rows.filter(r => r.principal > 0), near = (a, n) => Math.abs(a - f.face) <= 0.01 * n + f.face * 2e-5, total = sum(P.map(r => r.principal)); if (P.length < 2 || Math.abs(E.parseDate(P[P.length - 1].date) - E.parseDate(f.maturity)) > 5) return null;
  let k = 0; while (k < P.length && !near(sum(P.slice(k).map(r => r.principal)), P.length)) k++; if (k === P.length) return null;
  const left = P.slice(k), o = { parts: left.slice(0, -1).filter(r => r.date < f.maturity).map(r => ({ date: r.date, pct: +(r.principal / f.face * 100).toFixed(6) })) }; if (k) { o.origFace = +total.toFixed(2); o.partsFrom = P[k - 1].date; } return o;
}

// Record dates as NSDL gives them, one for each payment, and the usual number of days if most of them agree.
// A gap of nothing or a date after the payment is a careless entry, not a record date.
function recordDates(list) {
  const by = {}; (list || []).forEach(r => { const d = N.isoDate(r.dueDate), k = N.isoDate(r.recordDate), gap = d && k ? E.parseDate(d) - E.parseDate(k) : 0; if (gap >= 1 && gap <= 45 && (!by[d] || /^interest$/i.test(val(r.cashFlowsEvent)))) by[d] = { date: d, record: k, gap }; });
  const all = Object.values(by).sort((a, b) => (a.date < b.date ? -1 : 1)), n = {}; all.forEach(x => { n[x.gap] = (n[x.gap] || 0) + 1; });
  const usual = +Object.keys(n).sort((a, b) => n[b] - n[a] || a - b)[0] || null, sure = usual && (n[usual] * 2 > all.length || all.every(x => Math.abs(x.gap - usual) <= 5));
  return { records: all.map(x => ({ date: x.date, record: x.record })), usual: sure ? usual : null };
}

// Signs that principal is repaid before maturity, or has already been repaid in part, read from the raw lines. Returns the reason in words, or ''.
function repaidInParts(list, f, issue) {
  const inr = x => '₹' + Number(x).toLocaleString('en-IN', { maximumFractionDigits: 2 }), P = (list || []).filter(r => PRINCIPAL.test(val(r.cashFlowsEvent)) && amount(r) > 0), dates = [...new Set(P.map(r => N.isoDate(r.dueDate)))], total = sum(P.map(amount)), units = f.face ? total / f.face : 0;
  if ((list || []).some(r => /part/i.test(val(r.cashFlowsEvent))) || dates.length > 1) return 'NSDL lists ' + (dates.length > 1 ? dates.length + ' repayments' : 'a part repayment') + ' of principal.';
  const by = {}; (list || []).forEach(r => { const d = day(r.dueDate), a = amount(r); if (/^interest$/i.test(val(r.cashFlowsEvent)) && d != null && a != null) by[d] = (by[d] || []).concat(a); });
  const I = Object.keys(by).map(Number).sort((a, b) => a - b).map(d => ({ d, a: new Set(by[d].map(Math.round)).size === 1 ? by[d][0] : sum(by[d]) })); // the same line twice counts once
  if (P.length && f.face && f.freq) { // one repayment date: it must be the whole face value
    const last = I.length ? I[I.length - 1].a : 0, whole = Math.abs(units - Math.round(units)) < 1e-4 && units > 0.5, withInterest = [1, Math.round(units)].some(k => k > 0 && Math.abs(total - k * f.face - last) <= 0.02 * k + 0.02 * last);
    if (!whole && !(withInterest && total > f.face)) return 'NSDL shows ' + inr(total) + ' of principal a bond, but the face value is ' + inr(f.face) + '.';
  }
  if (f.face && f.freq && f.coupon > 0 && !f.variable && !(f.rates && f.rates.length > 1)) { // interest falls as principal is repaid
    const step = 365 / f.freq, R = []; for (let i = 1; i < I.length; i++) { const n = I[i].d - I[i - 1].d; if (I[i].a > 0 && Math.abs(n - step) < 6) R.push({ r: I[i].a / (f.face * f.coupon / 36500 * n), last: i === I.length - 1 }); }
    const unit = R.length ? Math.max(1, Math.round(Math.max(...R.slice(0, 3).map(x => x.r)))) : 1, low = R.filter(x => x.r / unit < (x.last ? 0.8 : 0.93)); // unit: amounts for the whole issue
    if (low.length) return 'NSDL\'s interest amounts are lower than ' + f.coupon + '% of the full face value.';
  }
  if (f.face && f.coupon !== 0 && issue > f.face * 1.0005 && !(/^(1|2|25|5)0*$/.test(String(f.face)) && issue <= f.face * 1.15)) return 'It was issued at ' + inr(issue) + ' and its face value is now ' + inr(f.face) + '.';
  if (f.coupon !== 0 && N.oddFace(f.face)) return 'Its face value, ' + inr(f.face) + ', is not a round amount.';
  return '';
}

// "ANNUAL 25TH SEP EVERY YEAR STARTING FROM 25-SEP-19", "QUARTERLY 31ST AUG, 30TH NOV, 28TH FEB AND 31ST MAY", "ON LAST DAY OF EVERY MONTH".
// Returns the last such interest date up to maturity, or null when the words do not fix one.
function namedDate(words, freq, maturity) {
  const m = E.parseDate(maturity), t = ' ' + text(words).toLowerCase() + ' ', stop = t.search(/\b(maturity|redemption|first|start|commenc|from|till|until|up ?to|w\.?e\.?f)/), s = stop >= 0 ? t.slice(0, stop) : t; if (m == null || !freq) return null;
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], got = [], re = /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-\/.]*(?:of\s)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/g, y = E.parts(m).y, end = (Y, M) => new Date(Date.UTC(Y, M, 0)).getUTCDate(); let x;
  const latest = (d, mo) => { for (let Y = y; Y > y - 2; Y--) { const z = E.ser(Y, mo, Math.min(d, end(Y, mo))); if (z <= m) return z; } };
  while ((x = re.exec(s))) if (+x[1] >= 1 && +x[1] <= 31) got.push({ d: +x[1], m: MON.indexOf(x[2]) + 1 });
  if (!got.length) {
    const last = /last (?:calendar )?day (?:of|in) (?:every|each|the) month|month[- ]?end/.test(s), one = freq === 12 && /\b(\d{1,2})(?:st|nd|rd|th) (?:day )?(?:of |in )?(?:every|each) month/.exec(s); if (freq !== 12 || (!last && !one)) return null;
    for (let i = 0; i < 2; i++) { const q = E.parts(E.addMonths(E.ser(y, E.parts(m).m, 1), -i, false)), z = E.ser(q.y, q.m, last ? end(q.y, q.m) : Math.min(+one[1], end(q.y, q.m))); if (z <= m) return { anchor: E.iso(z), eom: last }; } return null;
  }
  const mons = [...new Set(got.map(g => g.m))].sort((a, b) => a - b), step = 12 / freq; if (mons.length > 1 && (mons.length !== freq || mons.some((k, i) => i && k - mons[i - 1] !== step))) return null;
  const isEnd = g => g.d >= (g.m === 2 ? 28 : end(2025, g.m)), eom = got.every(isEnd) && got.some(g => g.d !== got[0].d); if (!eom && new Set(got.map(g => g.d)).size > 1) return null;
  const pick = got.slice().sort((a, b) => b.d - a.d)[0]; return { anchor: E.iso(latest(pick.d, pick.m)), eom };
}

// Interest always on the last day of the month: every date is a month-end and the day number changes (30 Sep, 31 Dec).
function monthEnds(rows) { const d = rows.filter(r => r.interest).map(r => E.parseDate(r.date)); return d.length > 1 && d.every(E.isMonthEnd) && new Set(d.map(x => E.parts(x).d)).size > 1; }
// A step-up clause does not rule the schedule out: a schedule that has the step in it fails the amount check.
const fixed = f => !(f.variable || f.cvt || f.perpetual || (f.rates && f.rates.length > 1));

// The table exactly as the page will read it back, or the reason it cannot be used.
function table(f, rows, holidays) {
  if (!rows) return { why: 'no readable schedule' };
  if (!fixed(f)) return { why: 'coupon or maturity is not fixed' };
  if (!f.allot || !f.maturity || !f.face || f.coupon == null || f.freq == null) return { why: 'a term is missing' };
  const P = E.parseDate, imRows = rows.map(r => Object.assign({ date: r.date, pay: r.pay || r.date, interest: r.interest, principal: r.principal }, r.payP ? { payP: r.payP } : {})), words = IM.text(imRows);
  const first = imRows.find(r => r.interest), firsts = first && f.freq ? ['', first.date] : ['']; // a long first period has to be stated
  let why = '', best = null;
  for (const firstIP of firsts) {
    try {
      const got = IM.pasted(words, { allot: P(f.allot), maturity: P(f.maturity), face: f.face, coupon: f.coupon, freq: f.freq, redemption: 100, anchor: P(first ? first.date : f.maturity), firstIP: firstIP ? P(firstIP) : null, holidays, steps: [] });
      if (got.problems.length) throw new Error(got.problems[0]);
      if (got.scale > 1 || got.mixed || got.lump || got.assumed || got.odd || got.other || got.rows.length !== imRows.length) throw new Error('the table needs a person to check it');
      const t = Object.assign({ kind: 'corp', isin: f.isin, conv: 'SEBI' }, f, { imRows: got.rows, anchor: first ? first.date : f.maturity, firstIP: firstIP || null });
      E._flows(t, f.allot, holidays, true); // runs every check the page runs
      const m = E.matchConvention(t, got.rows, holidays)[0];
      const r = { imRows: got.rows, anchor: t.anchor, firstIP: firstIP || undefined, conv: m && m.worst <= 0.02 ? m.conv : undefined };
      if (r.conv) return r; best = best || r; // prefer the reading that a known day count explains to the paisa
    } catch (e) { why = why || e.message; }
  }
  return best || { why };
}

// NSDL often lists only the later payments of an older bond. If the calculator gets every one of those lines right, say so.
function agrees(f, rows, holidays) {
  if (!rows || !fixed(f) || !f.allot || !f.maturity || !f.face || f.coupon == null || f.freq == null || rows.length < 2 || !rows[rows.length - 1].principal) return null;
  const from = E.parseDate(rows[0].date), ints = rows.filter(r => r.interest), anchor = (ints.slice(-2, -1)[0] || ints[0] || { date: f.maturity }).date, eom = monthEnds(rows), late = rows.slice(0, -1).filter(r => r.principal), amort = late.map(r => ({ date: r.date, pct: r.principal / f.face * 100 }));
  for (const conv of ['SEBI', 'PERIOD', 'START', 'CAL', 'A365', 'EQ', 'T30']) for (const stopOnPay of [false, true]) {
    try {
      const c = E._flows(Object.assign({ kind: 'corp', redemption: 100 }, f, { conv, anchor, eom, stopOnPay, imRows: [], steps: [], amort }), f.allot, holidays, true).filter(x => x.end >= from), by = {};
      c.forEach(x => { const o = by[x.end] || (by[x.end] = { i: 0, p: 0 }); o.i += x.interest || 0; o.p += x.principal || 0; });
      const k = Object.keys(by).filter(d => by[d].i > 0.005 || by[d].p > 0.005);
      if (k.length === rows.length && rows.every(r => { const o = by[E.parseDate(r.date)]; return o && Math.abs(o.i - r.interest) <= 0.02 && Math.abs(o.p - r.principal) <= 0.02; })) return { conv, anchor, eom, stopOnPay, amort };
    } catch (e) { /* this day count does not fit */ }
  }
  return null;
}

// NSDL's step-up and step-down answer, in its own words. '' when there is none, or when every detail says None or NA.
function steps(s) {
  const say = [], none = /^(none|na|n\.a\.?|not applicable|nil|no)$/i;
  [['stepUp', 'Step-up'], ['stepDown', 'Step-down']].forEach(([k, name]) => {
    if (!/^yes$/i.test(text((s || {})[k + 'Avail']))) return; const K = k.charAt(0).toUpperCase() + k.slice(1), d = [].concat(...((s || {})[k] || []).map(x => ['resetType' + K, 'otherDetails' + K, 'reason' + K].map(z => text((x || {})[z])))).filter(x => x && x !== '-');
    if (d.length && d.every(x => none.test(x))) return; const w = [...new Set(d.filter(x => !none.test(x) && /[a-z]{4}/i.test(x)))]; say.push(name + ': ' + (w.join('; ') || 'no details are given'));
  });
  return say.join('. ').slice(0, 260);
}

// a: { coupon, instrument, rating, listing, defaulted } holding the JSON of each NSDL answer. null: NSDL holds no record.
function fields(isin, a, holidays) {
  const cv = (a.coupon || {}).coupensVo || {}, cd = cv.couponDetails || {}, iv = (a.instrument || {}).instrumentsVo || {}, i = iv.instruments || {}, list = (cv.cashFlowScheduleDetails || {}).cashFlowSchedule || [], desc = val((list[0] || {}).isinDesc), long = val(i.instrumentDesc), chk = [], how = {};
  if (list.some(r => val(r.isin) && r.isin !== isin)) return { fields: {}, note: 'the answer was for another bond', wrong: true };
  const f = { isin }, basis = val(cd.couponBasis), isFixed = /^fixed/i.test(basis), rateText = val(cd.couponRate);
  // Coupon. One that depends on the holder is fixed, but the RM has to say which rate applies.
  let c = N.couponOf(rateText); const h = [N.holder(rateText, desc), N.holder(long, desc)].filter(Boolean).sort((x, y) => y.rates.length - x.rates.length)[0];
  if (h && !/zero/i.test(basis) && (isFixed || !basis || c.rates)) { f.rates = h.rates.slice(); f.cond = h.cond; if (c.coupon != null && f.rates.indexOf(c.coupon) < 0) f.rates.unshift(c.coupon); if (f.rates.length === 1) c = { coupon: f.rates[0] }; else c = {}; }
  if (c.coupon != null) f.coupon = c.coupon; if (c.variable) f.variable = true;
  if (/zero/i.test(basis)) { f.coupon = 0; f.freq = 0; delete f.variable; } else if (basis && !isFixed) f.variable = true; if (isFixed && !f.variable) f.fixed = true;
  const st = steps(cv.stepStatus), extra = [val(cd.additionalDetails), val(cd.couponResetProcess)].filter(x => /step|reset|float|linked/i.test(x)); if (st || extra.length) { f.stepped = true; f.stepText = [st].concat(extra).filter(Boolean).join('. ').slice(0, 260); }
  if (f.freq == null) { const q = N.freqOf(val(cd.interestPaymentFrequency), how); if (q != null) { f.freq = q; if (how.unsure) chk.push('freq'); } }
  if (/compound/i.test(val(cd.couponType)) && f.freq > 0 && !chk.includes('freq')) chk.push('freq'); // interest may be added up and paid at the end
  f.maturity = N.isoDate(i.redemptionDate); f.allot = N.isoDate(i.allotmentDate); f.face = N.num(i.faceValue); const issue = N.num(i.issuePrice);
  if (/^yes$/i.test(val(i.perpetualInNature)) || N.farOff(i.redemptionDate, f.allot)) { f.perpetual = true; if (N.farOff(i.redemptionDate, f.allot)) f.maturity = ''; }
  // Convertible? NSDL's own record and its description can disagree; then the RM is told, and nothing is assumed.
  const conv = val((iv.convertability || {}).typeConvertibleA), saysConv = N.isConvertible(long) || N.isConvertible(desc), saysNot = N.nonConvertible(long) || N.nonConvertible(desc);
  if (conv && !/^non/i.test(conv)) { if (saysNot && !saysConv) f.cvtDoubt = conv; else f.cvt = true; } else if (saysConv) { if (conv) f.cvtDoubt = 'Convertible'; else f.cvt = true; } else if (conv) f.nonCvt = true; if (saysConv && conv && /\b(CCD|OCD|OCB|FCCB)S?\b/i.test(long + ' ' + desc)) { delete f.cvtDoubt; f.cvt = true; }
  // Rating, one line for each agency, with its date.
  const R = a.rating || {}, cur = (R.currentRatings || []).filter(x => !x.isin || x.isin === isin), words = cur.filter(x => val(x.currentRating)).map(x => { const w = val(x.creditRatingAgencyName), d = N.isoDate(x.creditRatingDate); return (N.agencyOf(w.toUpperCase()) || w).replace(/[,;|]/g, ' ') + ' ' + val(x.currentRating).replace(/[,;|]/g, ' ') + (val(x.outlook) ? '/' + val(x.outlook).replace(/[,;|]/g, ' ') : '') + (d ? ' (' + d.split('-').reverse().join('-') + ')' : ''); }).join(', '), g = N.ratingOf(words);
  if (g.rated != null) f.rated = g.rated; else if (/^(unrated|not rated|no)$/i.test(val(R.instrumentRateFlag)) || /\bun-?rated\b/i.test(long)) f.rated = false; if (g.rating) f.rating = g.rating; if (g.def) f.def = true;
  const nm = val((cur[0] || {}).issuerName) || val(i.issuerName); if (nm) f.issuer = nm;
  // Listing. A record settles it. Without one, only the word in NSDL's description is left, and UNLISTED is believed.
  const L = val((a.listing || {}).listingStatus), said = N.listedWord(long) == null ? N.listedWord(desc) : N.listedWord(long); if (/^listed$/i.test(L)) f.listed = true; else if (/^(un-?listed|delisted|not listed)$/i.test(L) || said === false) f.listed = false; else if (said) f.saysListed = true;
  if (a.defaulted && Object.keys(a.defaulted).length && a.defaulted.message == null) f.def = true;

  const rd = recordDates(list); if (rd.usual) f.recordDays = rd.usual; if (rd.records.length) f.records = rd.records;
  const rows = schedule(list), named = namedDate(cd.interestPaymentFrequency, f.freq, f.maturity), drop = k => { const n = chk.indexOf(k); if (n >= 0) chk.splice(n, 1); }; let note = '', checked = false;
  const t = table(f, rows, holidays); if (t.imRows) { f.imRows = t.imRows; f.anchor = t.anchor; checked = true; if (t.firstIP) f.firstIP = t.firstIP; if (t.conv) { f.conv = t.conv; drop('freq'); } }
  else {
    note = t.why; const ok = agrees(f, rows, holidays);
    if (ok) { checked = true; f.conv = ok.conv; f.anchor = ok.anchor; if (ok.stopOnPay) f.stopOnPay = true; if (ok.amort.length) f.amort = ok.amort.map(x => ({ date: x.date, pct: +x.pct.toFixed(6) })); drop('freq'); }
  }
  if (rows && checked && monthEnds(rows)) f.eom = true;
  if (!checked) {
    // An interest date from a schedule that failed the checks is only a suggestion. NSDL's own words come first.
    const ints = rows ? rows.filter(r => r.interest) : [], guess = ints.slice(-2, -1)[0] || ints[0];
    if (named) { f.anchor = named.anchor; if (named.eom) f.eom = true; if (!sameCycle(guess ? guess.date : f.maturity, named, f.freq)) chk.push('anchor'); }
    else if (guess && f.freq) { f.anchor = guess.date; chk.push('anchor'); if (monthEnds(rows)) f.eom = true; }
    const why = repaidInParts(list, f, issue); if (why) { f.instal = why; const p = repayments(rows, f); if (p) Object.assign(f, p); }
    // A zero coupon bond issued at face value must repay more. If NSDL gives the amount, use it; if not, the RM has to.
    if (f.freq === 0 && f.coupon === 0 && f.face) { const p = [...new Set((list || []).filter(r => PRINCIPAL.test(val(r.cashFlowsEvent))).map(amount))], back = p.length === 1 && p[0] > f.face * 1.0005 && p[0] < f.face * 20 ? p[0] / f.face * 100 : 0; if (back) f.redemption = +back.toFixed(6); else if (issue >= f.face * 0.98) f.needRedemption = true; }
  } else if (named && !sameCycle(f.anchor, named, f.freq)) chk.push('anchor');
  const op = options(a.redemption, f.allot); if (op) { const early = op.list.filter(x => !f.maturity || x.date < f.maturity); if (early.length || !op.list.length) f.optionText = op.text; if (early.length) f.options = early; } // an option on the maturity date itself changes nothing
  const premium = text((a.redemption || {}).redemptionPremiumDetails || ''); if (premium && !EMPTY.test(premium) && !/^(0+|(at )?par|(at )?face value.*|full redemption.*|not ?applicable)\W*$/i.test(premium)) f.premiumText = premium.slice(0, 180);
  if (chk.length) f.chk = chk;
  return { fields: N.clean(f), note, checked };
}
// Is this date on the interest cycle that the words name? One moved by up to 3 days, for a holiday, still counts.
function sameCycle(date, named, freq) { const d = E.parseDate(date), a = E.parseDate(named.anchor), k = Math.round((d - a) / 30.4375 / (12 / freq)); return Math.abs(E.addMonths(a, k * 12 / freq, named.eom) - d) <= 3; }

// Asks NSDL one question. "No Record Found" is an answer (null); a failed call, or an answer of another shape, is not.
const SHAPE = { coupondetail: j => !!j.coupensVo, instruments: j => !!j.instrumentsVo, 'credit-ratings': j => Array.isArray(j.currentRatings) || 'instrumentRateFlag' in j, listings: j => 'listingStatus' in j || 'listingDetails' in j, defaultdetail: j => Array.isArray(j) || j.message == null, redemptions: j => 'redemptionType' in j || 'callOption' in j || 'putOption' in j };
async function ask(name, isin, get, ms) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { const r = await get(BASE + name + '?isin=' + isin, { signal: ac.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }), j = await r.json(); if (r.ok) return j && typeof j === 'object' && SHAPE[name](j) ? { j } : { failed: true }; if (r.status === 400 && /no record/i.test((j || {}).message || '')) return { j: null }; return { failed: true }; } catch (e) { return { failed: true }; } finally { clearTimeout(t); }
}
// Resolves to { sources, problem, note, failed, checked } and never rejects. failed: the names of the questions NSDL did not answer.
async function lookup(isin, holidays, get, ms) {
  get = get || ((u, o) => fetch(u, o));
  const z = await Promise.all(CALLS.map(n => ask(n, isin, get, ms || 12000))), [c, i, r, l, d, o] = z; let failed = CALLS.filter((n, k) => z[k].failed);
  const none = { sources: [], problem: '', note: '', failed, checked: false };
  if (failed.length === CALLS.length) return Object.assign(none, { problem: ' NSDL did not answer, so the daily files were used.' });
  let x; try { x = fields(isin, { coupon: c.j, instrument: i.j, rating: r.j, listing: l.j, defaulted: d.j, redemption: o.j }, holidays); } catch (e) { x = { fields: {}, note: 'the answer could not be read', wrong: true }; }
  if (x.wrong) { failed = none.failed = [...new Set(failed.concat('coupondetail'))]; return Object.assign(none, { note: x.note, problem: ' NSDL\'s answer could not be used (' + x.note + '), so the daily files were used.' }); }
  const f = x.fields, part = failed.length > 0; let problem = part ? ' NSDL answered only in part.' : '';
  if (!Object.keys(f).some(k => k !== 'isin')) return Object.assign(none, { problem });
  if (!part && !x.checked && !f.cvt && !f.variable && !f.perpetual && !f.instal && !(f.rates && f.rates.length > 1) && (((c.j || {}).coupensVo || {}).cashFlowScheduleDetails || {}).cashFlowSchedule) problem = ' NSDL\'s cashflow schedule for this bond is missing, incomplete or does not agree with its terms, so amounts are calculated. Check them against the IM.';
  return { sources: [{ name: 'NSDL', ok: true, fields: f }], problem, note: x.note, failed, checked: !!x.checked };
}
return { fields, schedule, recordDates, repaidInParts, namedDate, table, agrees, steps, options, repayments, lookup, CALLS };
});
