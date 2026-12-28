'use strict';
// The RM's page, run as it is, with fixed data files and saved NSDL answers.
const test = require('node:test'), assert = require('node:assert'), open = require('./page.js'), has = (t, re, m) => assert.match(t, re, m), not = (t, re, m) => assert.doesNotMatch(t, re, m);
const off = (r, why) => { assert.strictEqual(r.on, false, why || 'outputs are on'); assert.strictEqual(r.link, false, 'link is on'); };
const INSTAL = /repaid in parts, so no price is shown/, IR = /\bIR\b|revenue|buy yield|buy price|spread/i, clean = t => not(t, IR);
const allOff = async p => { for (const b of ['copy', 'wa', 'pdf', 'link']) { p.$(b).disabled = false; await p.press(b); } assert.deepStrictEqual([p.copied.length, p.w.printed || 0], [0, 0], 'a forced button still sends nothing'); };

test('a plain listed bond: price from due dates, XIRR on payment dates under its own name, ready to share', async () => {
  const p = await open(), r = await p.look('INE202B07KA8', { value: '9', settle: '2026-12-24' }); assert.deepStrictEqual(r.errors, []); assert.strictEqual(r.price, '99.0109'); has(r.deal, /Total payable \| ₹10,08,294\.66/); has(r.deal, /Stamp duty \| ₹1\.00/); has(r.deal, /XIRR on payment dates \| 8\.9993%/); has(r.notes, /due dates \(SEBI rule for RFQ trades\)/); assert.ok(r.on && r.link); assert.strictEqual(r.ask, '');
});
test('unlisted bonds stay locked, are never called listed, and forced buttons send nothing', async () => {
  const p = await open(); for (const id of ['INE0LS007185', 'INE1RWF07061']) { const r = await p.look(id, { value: '12' }); has(r.lock, /Unlisted bond/, id); off(r); has(r.details, /Listing \| Unlisted/); await p.confirm(); off(p.now()); } await allOff(p);
});
test('a bond that NSDL only describes as listed needs its own tick, and the client is not told "Listed"', async () => {
  const p = await open(); let r = await p.look('INE756I08223', { value: '8' }); off(r); has(r.ask, /I have checked on the NSE or BSE website that this bond is listed\./); r = await p.confirm(); assert.ok(r.on); await p.press('copy'); has(p.copied[0].text, /Listing\tNot confirmed by NSDL/);
  const q = await open({ answers: a => { a.INE756I08223.instrument.instrumentsVo.instruments.instrumentDesc = '7.3% NCD'; a.INE756I08223.coupon.coupensVo.cashFlowScheduleDetails.cashFlowSchedule.forEach(l => { l.isinDesc = 'NCD'; }); } }); r = await q.look('INE756I08223', { value: '8' }); has(r.lock, /no listing record/); off(await q.confirm());
});
test('bonds that repay in parts: NSDL\'s dates are used when they add up, always with a tick; otherwise no price is shown', async () => {
  let p = await open(), r = await p.look('INE0QGP07257', { value: '10' }); has(r.lock, INSTAL); assert.strictEqual(r.price, ''); off(r); // no usable schedule
  r = await p.look('INE04Q907199', { value: '12' }); assert.notStrictEqual(r.price, ''); off(r); has(r.ask, /10% of face value is repaid on 27-Nov-2027/); has(r.ask, /show every repayment of principal in the IM\. NSDL lists 5 repayments/); has(r.details, /Part-redemptions \| 10% on 27-Nov-2027/); not(p.now().details, /IM cashflow/); r = await p.confirm(); assert.ok(r.on); assert.strictEqual(r.link, false); has(r.linkNote, /part-redemptions that the desk has not checked/);
  r = await p.set('t_amort', ''); has(r.lock, INSTAL); assert.strictEqual(r.price, ''); off(r); // deleting the dates brings the block back
  const none = { answers: a => { a.INE04Q907199.coupon.coupensVo.cashFlowScheduleDetails.cashFlowSchedule.forEach(l => { if (/redemption/i.test(l.cashFlowsEvent) && l.dueDate.endsWith('2027')) l.amountPayable = '400'; }); } };
  p = await open(none); r = await p.look('INE04Q907199', { t_coupon: '12.75', value: '12' }); has(r.lock, INSTAL); off(r); // a term typed before the ISIN
  p = await open(Object.assign({ pdf: true }, none)); await p.look('INE04Q907199', { value: '12' }); const im = ['ISIN: INE04Q907199', 'Coupon Rate: 12.75% p.a.', 'Face Value: Rs. 10,000', 'Interest payment frequency: Monthly', 'Date of allotment: 29-May-2026', 'Redemption date: 29-Nov-2028'].concat(Array(12).fill('This document sets out the terms of the debentures and is to be read with the general document.'));
  r = await p.pdf(im); has(p.$('imOut').innerHTML, /12\.75%, page 1/); has(r.lock, INSTAL); off(r); // an IM without a table
  p = await open(Object.assign({ pdf: true }, none)); await p.set('value', '12'); r = await p.pdf(im); has(r.lock, INSTAL); off(r); // the IM before the ISIN
  r = await p.set('t_amort', '29-Nov-2027 50'); assert.notStrictEqual(r.price, ''); off(r); has(r.ask, /every repayment of principal in the IM\. NSDL lists 5 repayments/); // a schedule from the RM is used, with a tick
});
test('ratings: the live NSDL grade comes first, and a different NSE grade is shown and asked', async () => {
  const p = await open(); let r = await p.look('INE804IA7022', { value: '10' }); has(r.details, /Rating \| ICRA A\+\/Positive \(16-Dec-2026\), CRISIL A\+\/Stable/); has(r.ask, /from NSDL is current\. NSE shows CRISIL AA\/Stable, ICRA AA\/Stable/); off(r); await p.confirm(); await p.press('wa'); has(p.copied[0].text, /Rating: ICRA A\+\/Positive/); not(p.copied[0].text, /AA\/Stable/);
  r = await p.look('INE0J7Q07256', { value: '8' }); has(r.details, /Rating \| India Ratings AAA\/Stable .*CRISIL AAA\/Stable/); not(r.details, /Unrated|CARE/); // one agency withdrew, two did not
});
test('interest dates come from NSDL\'s words when its schedule is refused', async () => { const p = await open(), r = await p.look('INE244L07184', { value: '9.5' }); has(r.ask, /Interest is paid every year on 25 Sep\./); has(r.cf, /27-Sep-2027/); has(r.cf, /25-Sep-2028 .*92\.00|920\.00/); not(r.cf, /Oct-2027/); });
test('a coupon that depends on the holder: every rate is offered, one is chosen, the client reads the condition', async () => {
  const p = await open(); let r = await p.look('INE053F07900', { value: '7' }); assert.strictEqual(p.$('t_coupon').value, ''); assert.strictEqual(p.$('rates').hidden, false); has(p.$('ratesPick').innerHTML, /7\.64%.*7\.35%/); has(p.$('ratesText').textContent, /HELD BY RII ELSE 7\.35%/); has(r.lock, /Choose the coupon/); off(r);
  r = await p.press('ratesPick', { closest: () => ({ dataset: { rate: '7.35' } }) }); has(r.ask, /The coupon of 7\.35% applies to this client/); not(r.details, /floating/); r = await p.confirm(); assert.ok(r.on); assert.strictEqual(r.link, false); await p.press('wa'); has(p.copied[0].text, /Coupon: 7\.35% yearly\nCoupon condition: 7\.64% \(FOR CATEGORY IV/);
  for (const id of ['INE020B07GH7', 'INE031A07840']) { r = await p.look(id, { value: '6' }); assert.strictEqual(p.$('rates').hidden, false, id); not(r.details, /floating/, id); not(r.msg, /convertible/, id); }
});
test('step-up wording, zero coupon issued at face value, record dates', async () => {
  const p = await open(); let r = await p.look('INE082G08038', { value: '7.5' }); has(r.ask, /NSDL says: "Step-up: Twenty five bps/); off(r); r = await p.confirm(); await p.press('wa'); has(p.copied[0].text, /step-up or step-down clause/);
  r = await p.look('INE423A07591', { value: '9' }); has(r.lock, /must repay more than ₹100/); assert.strictEqual(r.price, ''); r = await p.set('t_redemption', '129.5'); assert.notStrictEqual(r.price, ''); has(r.ask, /pays ₹129\.5 for every ₹100/);
  const q = await open({ answers: a => a.INE202B07KA8.coupon.coupensVo.cashFlowScheduleDetails.cashFlowSchedule.forEach(l => { l.recordDate = null; }), data: d => { delete d['desk-terms'].INE202B07KA8; } }); r = await q.look('INE202B07KA8', { value: '9', settle: '2027-09-20' }); has(r.ask, /The record date for the payment due on 08-Oct-2027 is 23-Sep-2027\. NSDL does not show it/);
});
test('silence from NSDL locks sharing; Get cashflow and the button ask again', async () => {
  for (const f of ['coupondetail', 'instruments', 'credit-ratings', 'defaultdetail']) { const p = await open({ fail: [f] }), r = await p.look('INE020B08FJ3', { value: '7' }); has(r.lock, /NSDL did not answer on|no listing record|not listed/i, f); off(r); assert.strictEqual(p.$('again').hidden, false); await p.confirm(); off(p.now()); }
  let p = await open({ fail: ['listings'] }), r = await p.look('INE020B08FJ3', { value: '7' }); assert.strictEqual(r.lock, ''); has(r.ask, /NSE or BSE website that this bond is listed/);
  const all = ['coupondetail', 'instruments', 'credit-ratings', 'listings', 'defaultdetail', 'redemptions']; for (const id of ['INE04Q907199', 'INE764X08028']) { p = await open({ fail: all }); r = await p.look(id, { value: '10' }); has(r.lock, /NSDL did not answer/, id); off(await p.confirm()); }
  const n = p.calls.length; p.fail([]); r = await p.press('ticket'); assert.strictEqual(p.calls.length, n + 6); has(r.msg, /convertible/); assert.strictEqual(p.$('again').hidden, true); await p.press('ticket'); assert.strictEqual(p.calls.length, n + 6, 'a full answer is not asked for again');
  p = await open({ fail: all }); await p.look('INE804IA7022', { value: '10' }); await p.set('t_issuer', 'ECL Finance'); p.fail([]); r = await p.press('again'); has(r.details, /A\+\/Positive/); has(r.badge, /Check before sharing/); assert.strictEqual(p.$('value').value, '10');
  p = await open({ fail: ['defaultdetail'] }); r = await p.look('INE202B07KA8', { value: '9' }); off(r); has(r.ask, /NSDL could not be asked just now/); // a desk-checked bond asks instead
});
test('saved terms are checked again for every quotation, lapse after 30 days, and a damaged entry is ignored', async () => {
  const id = 'INE514E08EJ2', at = (on, t) => ({ ['bond2:' + id]: JSON.stringify({ on, t }) }); let p = await open({ store: at('20-Dec-2026', { coupon: 8.15, steps: [{ from: '2028-03-15', rate: 12 }] }) }), r = await p.look(id, { value: '8' }); off(r); has(r.ask, /The coupon becomes 12% from 15-Mar-2028/); assert.strictEqual(p.$('more').open, true); has(r.msg, /saved on this device were used/);
  p = await open({ store: at('01-Nov-2026', { coupon: 8.15, steps: [{ from: '2028-03-15', rate: 12 }] }) }); r = await p.look(id, { value: '8' }); has(r.msg, /over 30 days old/); assert.strictEqual(p.$('t_steps').value, '');
  p = await open({ store: at('20-Dec-2026', { coupon: '8.15', steps: 'zz' }) }); r = await p.look(id, { value: '8' }); not(r.msg, /Looking up/); assert.deepStrictEqual(r.errors, []); assert.strictEqual(p.$('t_steps').value, '');
  await p.press('startAgain'); assert.ok(p.store['bond2:' + id], 'Start again keeps saved terms'); await p.look(id, { value: '8' }); p.w.confirm = () => false; await p.press('clearTerms'); assert.ok(p.store['bond2:' + id]); p.w.confirm = () => true; await p.press('clearTerms'); assert.strictEqual(p.store['bond2:' + id], undefined);
});
test('old data: a tick after 5 days, a lock after 15', async () => {
  const id = 'INE020B08FJ3', set = (d, x) => { d.defaults.asOf = x; }; let p = await open({ data: d => set(d, '2026-12-15') }), r = await p.look(id, { value: '7' }); has(r.ask, /has not defaulted since 15-Dec-2026/); has(p.$('fresh').textContent, /NSDL default list: 15-Dec-2026 \(more than 5 days old\)/);
  for (const f of [d => set(d, '2026-12-01'), d => { d.nsdl.asOf = '2026-06-01'; }, d => set(d, '')]) { p = await open({ data: f }); r = await p.look(id, { value: '7' }); has(r.lock, /Client sharing is switched off until the data are refreshed/); off(await p.confirm()); }
});
test('a default list that is still NSDL\'s newest does not stop the desk', async () => {
  const id = 'INE020B08FJ3', go = async (on, seen) => { const p = await open({ data: d => { d.defaults.asOf = on; d.defaults.checked = seen; } }), r = await p.look(id, { value: '7' }); return [r, p.$('fresh').textContent, p]; };
  let [r, foot] = await go('2026-12-01', '2026-12-23'); assert.ok(!/default list is/i.test(r.ask + r.lock)); has(foot, /NSDL default list: 01-Dec-2026, newest on 23-Dec-2026/);
  [r] = await go('2026-10-30', '2026-12-23'); has(r.ask, /has not defaulted since 30-Oct-2026\. The NSDL default list is 54 days old/); assert.ok(!/default/.test(r.lock));
  [r] = await go('2026-12-01', '2026-12-15'); has(r.ask, /has not defaulted since 01-Dec-2026/); let p; [r, , p] = await go('2026-12-01', '2026-12-05'); has(r.lock, /switched off until the data are refreshed/); off(await p.confirm());
});
test('slips in the yield, price or settlement date are asked about, by date', async () => {
  const p = await open(), id = 'INE202B07KA8'; let r = await p.look(id, { value: '90' }); has(r.ask, /yield of 90\.0000% is right/); off(r); r = await p.set('value', '0'); has(r.ask, /yield of 0\.0000%/); r = await p.set('value', '-3'); has(r.lock, /Yield cannot be negative/); await p.set('value', '9');
  r = await p.set('settle', '2026-12-26'); has(r.ask, /26-Dec-2026 is a weekend day/); r = await p.set('settle', '2026-12-25'); has(r.ask, /25-Dec-2026 is a holiday/); r = await p.set('settle', '2027-06-01'); has(r.ask, /01-Jun-2027 is 160 days from today/);
  r = await p.set('settle', '2026-12-01'); has(r.ask, /01-Dec-2026 is in the past/); await p.confirm(); assert.ok(p.now().on); r = await p.set('settle', '2026-11-02'); off(r); has(r.ask, /02-Nov-2026 is in the past/); // the tick does not carry over
  r = await p.look('INE020B08FJ3', { value: '9', settle: '2026-12-24' }); has(r.ask, /last price on NSE was 58\.0250/);
});
test('defaulted, suspended and share ISINs stay locked', async () => {
  const L = require('../site/js/list.js').index({}, { INE020B08FJ3: { issuer: 'A', coupon: 0, maturity: '2034-11-03', symbol: '0A34' } }, null, require('../site/js/engine.js').ser(2026, 12, 23), {}, [], ['INE020B08FJ3']); has(L[0].note, /suspended/); // marked in the bond list too
  const p = await open({ data: d => { d.defaults.suspended = ['INE371K08243']; } }); let r = await p.look('INE746N07457', { value: '10' }); has(r.lock, /defaulted/); off(await p.confirm()); r = await p.look('INE371K08243', { value: '9' }); has(r.lock, /suspended/); off(await p.confirm());
  const l = await open({ data: d => { d.locked.never.push('INE020B08FJ3'); } }); r = await l.look('INE020B08FJ3', { value: '7' }); has(r.lock, /on the lock list/); off(await l.confirm()); const m = await open({ data: d => { delete d.locked; } }); r = await m.look('INE020B08FJ3', { value: '7' }); has(r.lock, /could not be loaded/); off(await m.confirm());
  await p.look('INE002A01018', { value: '8' }); for (const [k, v] of [['t_coupon', '8'], ['t_face', '1000'], ['t_freq', '1'], ['t_maturity', '2030-06-01'], ['t_anchor', '2030-06-01'], ['t_issuer', 'A company']]) await p.set(k, v); r = p.now(); assert.notStrictEqual(r.price, ''); has(r.lock, /is not a bond/); off(await p.confirm());
});
test('nothing internal reaches a client output, and part-redemptions and coupon changes are in all of them', async () => {
  const p = await open(); await p.look('INE514E08EJ2', { value: '8' }); await p.set('t_steps', '15-Mar-2028 12'); await p.set('t_amort', '21-Jan-2029 40'); p.$('buyMode').value = 'yield'; await p.set('buyVal', '11.3377'); has(p.$('irOut').innerHTML, /11\.3377%/); let r = await p.confirm(); assert.ok(r.on, r.lock + r.ask); has(r.linkNote, /coupon changes that the desk has not checked/);
  await p.press('copy'); await p.press('wa'); const c = p.copied.map(x => x.text + (x.html || '')); assert.strictEqual(c.length, 2); c.concat(r.details, r.deal, r.notes).forEach(t => { clean(t); not(t, /11\.3377/); }); c.concat(r.details).forEach(t => { has(t, /12% from 15-Mar-2028/); has(t, /40% on 21-Jan-2029/); }); has(r.details, /Quote date \| 23-Dec-2026/);
});
test('if a script does not load, the page says so', async () => { for (const [page, js] of [['index.html', 'js/app.js'], ['index.html', 'js/view.js'], ['quote.html', 'js/quote.js']]) assert.strictEqual((await open({ page, missing: [js] })).$('boot').hidden, false, js); assert.strictEqual((await open()).$('boot').hidden, true); });
test('a client link on the old address goes to the client page', async () => assert.deepStrictEqual((await open({ hash: '#q=zAbc' })).went, ['quote.html#q=zAbc']));

const press = (p, id, key, v) => p.press(id, { closest: () => ({ dataset: { [key]: v } }) });
test('a call or put option: both prices are shown, the page starts at the option date, and the RM confirms which date the yield is for', async () => {
  let p = await open(), r = await p.look('INE692A08201', { value: '9.9153', settle: '2026-12-22', qty: 1 }); assert.deepStrictEqual(r.errors, []); assert.strictEqual(p.$('early').hidden, false); has(p.$('earlyPick').innerHTML, /Call, 29-Nov-2027<small>price 98\.1\d+<\/small>.*Maturity, 29-Nov-2032<small>price 90\.\d+<\/small>/);
  assert.match(r.price, /^98\.1/); off(r); has(r.ask, /The yield is quoted to the call date, 29-Nov-2027, when the bond repays ₹100 for every ₹100, and not to maturity\./); has(r.details, /Priced to call on \| 29-Nov-2027/); has(r.details, /Early repayment \| Call 29-Nov-2027/); has(r.notes, /Priced to the call date, 29-Nov-2027, not to maturity/);
  r = await p.confirm(); assert.ok(r.on); assert.strictEqual(r.link, false); await p.press('copy'); has(p.copied[0].text, /Priced to call on\t29-Nov-2027/); has(p.copied[0].text, /Yield to call, annualised\t9\.9153%/); clean(p.copied[0].text);
  r = await press(p, 'earlyPick', 'opt', 'm'); assert.match(r.price, /^90\./); off(r, 'a new choice needs a new tick'); has(r.ask, /The yield is quoted to maturity, and not to the call date, 29-Nov-2027/); has(r.notes, /can be repaid before maturity\. The yield shown is to maturity/); await p.confirm(); await p.press('copy'); has(p.copied[1].text, /Early repayment\tCall 29-Nov-2027/); not(p.copied[1].text, /Yield to call/);
  r = await press(p, 'earlyPick', 'opt', '0'); assert.match(r.price, /^98\.1/);
  p = await open(); r = await p.look('INE115A07QP9', { value: '9.05', settle: '2026-12-22' }); assert.match(r.price, /^99\.5/); has(r.ask, /quoted to the put date, 22-Apr-2027/); has(r.notes, /The investor has to ask for repayment/); // NSDL's official table stops before the put date, so amounts are calculated
  r = await p.set('settle', '2027-04-23'); assert.strictEqual(p.$('early').hidden, true); has(r.lock + r.warns, /on or after the call date|on or after the put date/); r = await p.look('INE202B07KA8', { value: '9', settle: '2026-12-24' }); assert.strictEqual(p.$('early').hidden, true); assert.strictEqual(p.$('toCall').checked, false); assert.strictEqual(r.price, '99.0109');
});
test('options that cannot be used as they are: below par, without a date, or not answered', async () => {
  const words = (call, put) => ({ answers: a => { a.INE020B08FJ3.redemption = { redemptionType: 'Full Redemption', callOption: { specifiedDates: call }, putOption: { specifiedDates: put } }; } });
  let p = await open(words(null, '01/01/2028;16/12/2027;5 PM;Put Option shall be exercised at 97 percent of the Face Value')), r = await p.look('INE020B08FJ3', { value: '7' }); assert.strictEqual(p.$('toCall').checked, false); has(r.ask, /quoted to maturity, and not to the put date, 01-Jan-2028/); has(r.details, /Put 01-Jan-2028 at ₹97 per ₹100/); r = await press(p, 'earlyPick', 'opt', '0'); has(r.ask, /put date, 01-Jan-2028, when the bond repays ₹97 for every ₹100/);
  p = await open(words('AT ANY TIME DURING THE TENURE', null)); r = await p.look('INE020B08FJ3', { value: '7' }); has(r.ask, /can be repaid early, and the client knows it\. NSDL says: Call option: "AT ANY TIME/); has(r.details, /Early repayment \| Yes, see the offer document/); assert.strictEqual(p.$('early').hidden, false); assert.strictEqual(p.$('earlyPick').innerHTML, ''); off(r);
  p = await open({ fail: ['redemptions'] }); r = await p.look('INE020B08FJ3', { value: '7' }); assert.strictEqual(r.lock, ''); has(r.ask, /The IM shows no call or put option that changes this quotation\. NSDL could not be asked just now/); r = await p.confirm(); assert.ok(r.on); assert.strictEqual(r.link, false);
  p = await open({ answers: a => { a.INE020B08FJ3.redemption = { redemptionType: 'Full Redemption', redemptionPremiumDetails: 'FIVE PERCENT' }; } }); r = await p.look('INE020B08FJ3', { value: '7' }); has(r.ask, /repays ₹100 for every ₹100 of face value\. Under redemption premium, NSDL says: "FIVE PERCENT"/);
  p = await open({ answers: a => { a.INE020B08FJ3.redemption = { redemptionType: 'Full Redemption', redemptionPremiumDetails: 'N.A.', callOption: { specifiedDates: 'NA;NA;NA;NA' }, putOption: { specifiedDates: null } }; } }); r = await p.look('INE020B08FJ3', { value: '7' }); not(r.ask, /premium|option|quoted to/); r = await p.confirm(); assert.ok(r.link);
  p = await open(words(null, '01/01/2028')); await p.look('INE020B08FJ3', { value: '7' }); await press(p, 'earlyPick', 'opt', 'm'); r = await p.confirm(); assert.ok(r.on); assert.strictEqual(r.link, false); has(r.linkNote, /its call or put date is not in the bond files/);
});
test('the last year of a bond that pays yearly: simple interest first, compounding one press away', async () => {
  const p = await open(); let r = await p.look('INE244L07184', { value: '9', settle: '2027-10-20' }); assert.strictEqual(p.$('last').hidden, false); const s = +r.price; has(p.$('lastPick').innerHTML, /aria-pressed="true">Simple interest<small>price [\d.]+<.*aria-pressed="false">Compounded<small>price/); has(r.notes, /the yield is simple interest, as the market quotes it/); has(r.deal, /Annualised yield/);
  r = await press(p, 'lastPick', 'basis', 'compound'); assert.ok(+r.price > s && +r.price - s < 0.5, r.price + ' ' + s); not(r.notes, /simple interest/); has(p.$('lastPick').innerHTML, /aria-pressed="true">Compounded/); r = await p.set('settle', '2026-12-24'); assert.strictEqual(p.$('last').hidden, true);
});
test('the settlement date starts at today, and on a weekend or holiday at the next working day', async () => {
  for (const [now, want] of [['2026-12-23', '2026-12-23'], ['2026-12-25', '2026-12-28'], ['2026-12-26', '2026-12-28'], ['2026-12-28', '2026-12-28']]) { const p = await open({ now: now + 'T12:00:00+05:30' }); assert.strictEqual(p.$('settle').value, want, now); }
  const p = await open(), r = await p.look('INE202B07KA8', { value: '9' }); has(r.deal, /Settlement \| 23-Dec-2026/); not(r.ask, /in the past|weekend|holiday/);
});
