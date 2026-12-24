'use strict';
// Prices of real deals, from NSE's public trade files. They hold the market's own rules in place: due dates, simple interest in the last year,
// pricing to a call or put date, perpetual bonds to their first call, and bonds that repay in parts.
const test = require('node:test'), assert = require('node:assert'), E = require('../site/js/engine.js'), D = require('./fixtures/deals.json').deals, H = require('./fixtures/holidays.json'), HOL = H.dates || H;
const price = (d, basis) => E.quote(Object.assign({ kind: 'corp', isin: d.isin, redemption: 100 }, d.terms), { settle: d.settle, qty: 1, mode: 'yield', value: d.yield, basis: basis || 'annual', to: d.to, adjust: true, stampPct: 0.0001, rounding: 'paise' }, HOL), seen = d => { const q = price(d); return d.per === 'face' ? q.cleanOnFace : q.clean; };
for (const g of [...new Set(D.map(d => d.group))]) test('real NSE deals, ' + g + ': ' + D.filter(d => d.group === g).length + ' prices within one paisa', () => { D.filter(d => d.group === g).forEach(d => { const v = seen(d); assert.ok(Math.abs(v - d.price) <= 0.0101, d.isin + ' on ' + d.settle + ': ' + v + ' against ' + d.price); }); });
test('the same deals show why the rules matter', () => {
  const L = D.filter(d => d.group === 'last year'); assert.ok(L.filter(d => Math.abs(price(d, 'compound').clean - d.price) > Math.abs(price(d).clean - d.price)).length >= L.length - 1, 'compounding is the worse fit in the last year');
  const C = D.filter(d => /call|put/.test(d.group)); assert.ok(C.filter(d => Math.abs(price(Object.assign({}, d, { to: 'maturity' })).clean - d.price) > 0.1).length >= C.length - 1, 'these deals were not priced to maturity');
});
test('a price gives back its yield under every rule', () => { D.forEach(d => { const q = price(d), b = E.quote(Object.assign({ kind: 'corp', isin: d.isin, redemption: 100 }, d.terms), { settle: d.settle, qty: 1, mode: 'price', value: q.clean, basis: 'annual', to: d.to, adjust: true, stampPct: 0.0001, rounding: 'paise' }, HOL); assert.ok(Math.abs(b.yield * 100 - d.yield) < 0.003, d.isin + ' ' + b.yield * 100 + ' against ' + d.yield); assert.strictEqual(b.yieldBasis, q.yieldBasis); }); });
