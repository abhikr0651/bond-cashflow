'use strict';
// Holidays come from a fixed list, never from site/data, so a new holiday cannot break a test.
const test = require('node:test'), assert = require('node:assert'), E = require('../site/js/engine.js'), I = require('./independent.js'), HOL = require('./fixtures/holidays.json'), PIRAMAL = Object.assign({ kind: 'corp', isin: 'INE202B07KA8' }, require('./fixtures/piramal.json'));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, what + ': ' + a + ' against ' + b);
const deal = x => Object.assign({ settle: '2026-12-24', qty: 10, mode: 'yield', value: 9, basis: 'annual', to: 'maturity', adjust: true, stampPct: 0.0001, rounding: 'paise' }, x);
const corp = x => Object.assign({ kind: 'corp', isin: 'INE000000000', conv: 'SEBI', recordDays: 0, redemption: 100 }, x), amounts = q => q.rows.map(r => r.interest);
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pick = a => a[Math.floor(rnd() * a.length)], p2 = n => String(n).padStart(2, '0');

test('Piramal bond checked against its IM: price, accrued interest, payable and every payment', () => {
  const q = E.quote(PIRAMAL, deal(), HOL), s = I.d('2026-12-24'), cash = [['2027-10-08', 8620], ['2028-10-08', 8625.42], ['2029-10-08', 8614.58], ['2029-11-22', 101062.74]]; // due dates and amounts, from the IM
  const dirty = cash.reduce((v, c) => v + c[1] / Math.pow(1.09, (I.d(c[0]) - s) / 365), 0), accrued = 8620 * 77 / 365; near(q.clean, (dirty - accrued) / 1000, 0.00005, 'clean price by hand');
  assert.deepStrictEqual([q.accruedAmt, q.stamp, q.payable], [18184.66, 1, E.round(q.consideration + 1, 2)]);
  assert.deepStrictEqual(q.rows.map(r => [E.iso(r.due), E.iso(r.pay), r.interest, r.principal]), [['2027-10-08', '2027-10-08', 86200, 0], ['2028-10-08', '2028-10-09', 86254.2, 0], ['2029-10-08', '2029-10-08', 86145.8, 0], ['2029-11-22', '2029-11-22', 10627.4, 1000000]]);
});
test('A1: SEBI\'s own example. Maturity on a Sunday is paid on Friday, with the full interest', () => {
  const b = { face: 1e6, coupon: 8.95, freq: 1, allot: '2020-12-14', maturity: '2025-12-14' }, want = [['2021-12-14', 89500, 0], ['2022-12-14', 89500, 0], ['2023-12-14', 89500, 0], ['2024-12-16', 89500, 0], ['2025-12-12', 89500, 1e6]]; // Table 1 of the circular
  const q = E.quote(corp(b), deal({ settle: '2020-12-14', qty: 1, stampPct: 0 }), []); assert.deepStrictEqual(q.rows.map(r => [E.iso(r.pay), r.interest, r.principal]), want);
  assert.deepStrictEqual(I.flows(b, new Set()).map(f => [E.iso(f.pay), Math.round(f.interest * 100) / 100, f.principal]), want);
  const cut = E.quote(corp(Object.assign({ stopOnPay: true }, b)), deal({ settle: '2020-12-14', qty: 1, stampPct: 0 }), []).rows[4]; assert.strictEqual(cut.interest, 89009.59); // only when the RM says that the IM stops interest on the payment date
  const call = E.quote(corp(Object.assign({}, b, { maturity: '2030-12-14', callDate: '2025-12-14' })), deal({ settle: '2024-12-20', qty: 1, to: 'call', stampPct: 0 }), []).rows[0]; assert.deepStrictEqual([E.iso(call.pay), call.interest], ['2025-12-12', 89500]);
});
test('A2: price uses due dates, and the XIRR on payment dates is a figure of its own', () => {
  const t = corp({ face: 1000, coupon: 9.92, freq: 1, allot: '2026-08-19', maturity: '2029-08-19', recordDays: 15 }), q = E.quote(t, deal({ qty: 10000 }), HOL); // matures on a Sunday
  assert.strictEqual(q.clean, 101.9693); near(q.annualYield, 0.09, 1e-6, 'yield on due dates'); assert.strictEqual(E.iso(q.rows[2].pay), '2029-08-17');
  const s = I.d('2026-12-24'); near(q.payYield, I.irr(q.rows.map(r => ({ a: r.total, t: (r.pay - s) / 365 })), q.consideration), 1e-9, 'XIRR on payment dates'); assert.ok(Math.abs(q.payYield - 0.09) > 1e-6, 'the two figures differ');
});
test('A5: a record date shown for one payment is used for that payment, the usual gap for the others', () => {
  const t = corp({ face: 1e5, coupon: 12, freq: 12, allot: '2025-03-26', anchor: '2027-01-07', maturity: '2028-03-25', recordDays: 15 }), on = r => E.quote(Object.assign({ records: r }, t), deal({ value: 10 }), HOL);
  const usual = on([]), shown = on([{ date: '2027-01-07', record: '2026-12-31' }]); assert.strictEqual(usual.exInterest, true); assert.strictEqual(shown.exInterest, false); assert.strictEqual(E.iso(shown.recordDate), '2026-12-31'); assert.deepStrictEqual([usual.nextDue.given, shown.nextDue.given], [false, true]);
  assert.strictEqual(E.quote(Object.assign({ records: [{ date: '2027-01-07', record: '2026-12-31' }] }, t), deal({ value: 10, settle: '2027-01-24' }), HOL).exInterest, true); // 7-Feb still uses 15 days
});
test('A6: a long first period uses 365 and 366 days, each for its own part', () => {
  const b = { face: 1e6, coupon: 10, freq: 1, allot: '2027-08-03', firstIP: '2028-09-05', maturity: '2031-09-05' }, q = E.quote(corp(b), deal({ settle: '2027-08-03', qty: 1 }), HOL); assert.strictEqual(q.rows[0].interest, 109041.1); near(I.flows(b, new Set())[0].interest, 1e5 * (33 / 365 + 366 / 366), 1e-6, 'by hand');
});
test('A7: the interest date that is typed does not change any amount', () => {
  const official = [2145.21, 2186.89, 2186.89, 2163.11, 2163.11, 2192.88, 2192.88, 2169.04, 2145.21]; // published for this bond up to its first repayment
  ['2030-03-15', '2029-12-15', '2029-09-15', '2026-06-15'].forEach(anchor => assert.deepStrictEqual(amounts(E.quote(corp({ face: 1e5, coupon: 8.7, freq: 4, allot: '2026-04-06', anchor, maturity: '2030-03-15' }), deal({ qty: 1 }), HOL)).slice(0, 9), official, anchor));
});
test('A9: a treasury bill that matures on a bank holiday is priced to its maturity date', () => {
  const q = E.quote({ kind: 'tbill', isin: 'IN002026Y261', face: 100, coupon: 0, freq: 0, conv: 'T30', recordDays: 0, redemption: 100, maturity: '2027-04-01' }, deal({ value: 5.5, basis: 'simple', qty: 100000, stampPct: 0 }), HOL); near(q.clean, 100 / (1 + 0.055 * 98 / 365), 0.00005, 'price'); assert.strictEqual(E.iso(q.rows[0].pay), '2027-03-31');
});
test('A10: modified duration follows the yield as quoted', () => {
  const g = { kind: 'gsec', isin: 'IN0020180454', face: 100, coupon: 10, freq: 2, conv: 'T30', recordDays: 0, redemption: 100, maturity: '2028-12-24' }, on = v => E.quote(g, deal({ value: v, basis: 'periodic', qty: 1000000, stampPct: 0 }), HOL), q = on(9);
  near(q.clean, 101.79, 0.005, 'RBI primer price'); near(q.modified, 1.78, 0.006, 'RBI primer duration'); near(q.modified, (on(8.95).dirty - on(9.05).dirty) / q.dirty / 0.001, 0.003, 'moving the yield each way');
});
test('A11: without moving payments, a table is used on its due dates', () => {
  const q = E.quote(PIRAMAL, deal({ adjust: false }), HOL); assert.ok(q.rows.every(r => r.pay === r.due)); assert.strictEqual(q.adjusted, false);
});
test('A12: stamp duty is rounded to the nearest rupee, 50 paise and more upwards', () => {
  const on = qty => E.quote(corp({ face: 1e5, coupon: 9, freq: 1, allot: '2026-12-24', maturity: '2029-12-24' }), deal({ mode: 'price', value: 100, qty }), HOL).stamp; assert.deepStrictEqual([4, 10, 14, 15].map(on), [0, 1, 1, 2]);
});
test('A13: government bonds show 30/360 days', () => {
  const q = E.quote({ kind: 'gsec', isin: 'IN0020180454', face: 100, coupon: 7.26, freq: 2, conv: 'T30', recordDays: 0, redemption: 100, maturity: '2029-01-14' }, deal({ value: 6.5, basis: 'periodic' }), HOL); assert.ok(q.rows.every(r => r.days === 180), q.rows.map(r => r.days).join());
});
test('B3: interest and principal of one due date can be paid on different days', () => {
  const t = corp({ face: 1000, coupon: 10, freq: 1, allot: '2026-12-19', maturity: '2028-12-19', imRows: [{ date: '2027-12-19', pay: '2027-12-20', payP: '2027-12-17', interest: 100, principal: 400 }, { date: '2028-12-19', pay: '2028-12-19', interest: 60.16, principal: 600 }] }), q = E.quote(t, deal(), HOL);
  assert.deepStrictEqual(q.rows.map(r => [E.iso(r.pay), r.interest, r.principal]), [['2027-12-17', 0, 4000], ['2027-12-20', 1000, 0], ['2028-12-19', 601.6, 6000]]);
});
test('900 random bonds agree with the independent calculator', () => {
  let n = 0, odd = 0; for (let i = 0; i < 900; i++) {
    const freq = pick([1, 1, 2, 4, 12]), y0 = 2023 + Math.floor(rnd() * 4), m = 1 + Math.floor(rnd() * 12), dd = 1 + Math.floor(rnd() * 28), years = 1 + Math.floor(rnd() * 9), off = rnd() < 0.35, allot = off ? y0 + '-' + p2(1 + Math.floor(rnd() * 12)) + '-' + p2(1 + Math.floor(rnd() * 28)) : y0 + '-' + p2(m) + '-' + p2(dd);
    if (allot > '2026-12-01') continue; const b = { face: pick([1000, 10000, 100000, 1000000]), coupon: Math.round((5 + rnd() * 8) * 100) / 100, freq, allot, maturity: (y0 + years) + '-' + p2(m) + '-' + p2(dd), recordDays: pick([0, 15]) }; if (b.maturity < '2027-03-01' || b.maturity <= allot) continue;
    const y = Math.round((5 + rnd() * 9) * 100) / 100, qty = 1 + Math.floor(rnd() * 200), name = JSON.stringify([b, y, qty]);
    const e = E.quote(corp(Object.assign({ anchor: b.maturity }, b)), deal({ value: y, qty }), HOL), q = I.quote(b, { settle: '2026-12-24', y, qty }, HOL);
    assert.strictEqual(e.rows.length, q.rows.length, name); e.rows.forEach((r, k) => { assert.deepStrictEqual([r.pay, r.due], [q.rows[k].pay, q.rows[k].end], name + ' date ' + k); near(r.interest, q.rows[k].interest * qty, 0.0051 * qty + 0.01, name + ' interest ' + k); near(r.principal, q.rows[k].principal * qty, 0.001, name + ' principal'); });
    near(e.clean, q.clean, 0.00011, name + ' clean'); near(e.accruedAmt, q.accrued, 0.011, name + ' accrued'); near(e.stamp, q.stamp, 1e-9, name + ' stamp'); n++; if (off) odd++;
  }
  assert.ok(n > 450 && odd > 100, 'only ' + n + ' bonds were compared, ' + odd + ' with an odd first period');
});
test('price gives back yield', () => {
  for (let i = 0; i < 60; i++) {
    const on = '-0' + (1 + i % 9) + '-15', b = corp({ face: 100000, coupon: 6 + i / 10, freq: pick([1, 2, 4, 12]), allot: '2026' + on, maturity: '2030' + on }), y = 7 + (i % 7), q = E.quote(b, deal({ value: y, qty: 25 }), HOL), s = I.d('2026-12-24');
    near(I.irr(q.rows.map(r => ({ a: r.total, t: (r.due - s) / 365 })), q.consideration) * 100, y, 0.0002, 'yield on due dates'); near(E.quote(b, deal({ mode: 'price', value: q.clean, qty: 25 }), HOL).yield * 100, y, 0.0002, 'yield from price');
  }
});
test('treasury bill: simple yield on 365 days', () => {
  const q = E.quote({ kind: 'tbill', isin: 'IN002026X370', face: 100, coupon: 0, freq: 0, conv: 'T30', recordDays: 0, redemption: 100, maturity: '2027-03-25' }, deal({ value: 6, basis: 'simple', qty: 10000 }), HOL); near(q.clean, 100 / (1 + 0.06 * 91 / 365), 0.00006, 'price');
});
test('government bond: half-yearly 30/360 street price', () => {
  // 7.26% 14-Jan-2029, settled 14-Jan-2026 + 160 days on a 30/360 count = 24-Jun-2026
  const y = 0.065, w = 20 / 180, c = 3.63; let pv = 0; for (let k = 0; k < 6; k++) pv += (c + (k === 5 ? 100 : 0)) / Math.pow(1 + y / 2, k + w); const q = E.quote({ kind: 'gsec', isin: 'IN0020180454', face: 100, coupon: 7.26, freq: 2, conv: 'T30', recordDays: 0, redemption: 100, anchor: '2029-01-14', maturity: '2029-01-14' }, deal({ settle: '2026-06-24', value: 6.5, basis: 'periodic', qty: 100 }), HOL);
  near(q.clean, pv - 7.26 * 160 / 360, 0.00006, 'clean');
});

test('a table that only rounds the interest: the exact interest is used, and a table with its own rule is left alone', () => {
  const rows = (a, b) => ['2025-08-20', '2026-08-20', '2027-08-20'].map((date, i) => ({ date, interest: i === 2 ? b : a, principal: i === 2 ? 1000 : 0 })), t = x => corp(Object.assign({ face: 1000, coupon: 8.65, freq: 1, allot: '2024-08-20', maturity: '2027-08-20', anchor: '2025-08-20' }, x)), at = (x, o) => E.quote(t(x), deal(Object.assign({ settle: '2026-12-28', qty: 1000, value: 8.5 }, o)), HOL);
  const left = I.d('2027-08-20') - I.d('2026-12-28'), gone = I.d('2026-12-28') - I.d('2026-08-20'), hand = (100 + 8.65) / (1 + 0.085 * left / 365) - 8.65 * gone / 365; // as on a dealer's sheet
  const q = at({ imRows: rows(87, 87) }); near(q.clean, hand, 0.00006, 'price'); assert.strictEqual(q.rounded, 1); assert.strictEqual(q.source, 'im'); assert.strictEqual(q.rows[0].interest, 86500); assert.strictEqual(at({}).clean, q.clean, 'the same price with and without the table'); assert.strictEqual(at({}).payable, q.payable);
  assert.strictEqual(at({ imRows: rows(86.5, 86.5) }).rounded, 0); assert.strictEqual(at({ imRows: rows(86.5, 86.5) }).clean, q.clean);
  const own = at({ imRows: rows(86.5, 86.45) }); assert.strictEqual(own.rounded, 0); assert.strictEqual(own.rows[0].interest, 86450, 'a difference that is not rounding stays');
  const parts = ['2025-08-20', '2026-08-20', '2027-08-20'].map((date, i) => ({ date, interest: [87, 87, 43][i], principal: [0, 500, 500][i] })); assert.strictEqual(E.tableRounding(t(), parts, HOL), null, 'a bond repaid in parts keeps its table');
  const back = at({ imRows: rows(87, 87) }, { mode: 'price', value: q.clean }); near(back.yield, 0.085, 1e-6, 'yield from price');
});
