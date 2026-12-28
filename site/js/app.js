/* The RM's page: lookup, form handling, checks before sharing. All maths is in engine.js. What a client receives is made in view.js.
   Four rules keep a wrong number away from a client:
   1. A new bond wipes everything that belonged to the old one, before anything else happens.
   2. Every client output goes through exporting(), which recalculates and checks the locks at that moment.
   3. Listing, rating, default, convertible and instalment status come only from facts (list.js), which reads the data files, NSDL and the desk list.
      Nothing typed, pasted, loaded or saved can change facts. Such input can add a warning, never remove one.
   4. If NSDL could not be asked, the answer is not known, and sharing stays off. */
(function () {
  'use strict';
  var E = window.BondEngine, B = window.BondFinder, N = window.BondRecords, IM = window.ImReader, V = window.BondView, IR = window.BondIR, C = window.BOND_CONFIG || {}, FREQ = V.FREQ, LIMIT = V.LIMIT;
  var $ = function (id) { return document.getElementById(id); }, esc = V.esc, inr = V.inr, money = V.money, pct = V.pct, cap = V.cap, today = V.today, toast = V.toast, hidden = V.hidden;
  var T = ['issuer', 'coupon', 'freq', 'face', 'maturity', 'anchor', 'allot'], X = ['rating', 'conv', 'recordDays', 'redemption', 'callDate', 'callPrice', 'firstIP', 'eom', 'stopOnPay', 'amort', 'steps', 'im'];
  var TABLE = ['coupon', 'freq', 'face', 'maturity', 'allot', 'steps', 'amort', 'redemption']; // changing one of these makes a loaded IM table out of date
  var MUST = { coupondetail: 'coupon and cashflows', instruments: 'bond details', 'credit-ratings': 'rating', defaultdetail: 'defaults' }; // the NSDL answers without which nothing is shared
  var data = {}, list = [], src = {}, orig = {}, facts = {}, offers = {}, extra = {}, imNotes = [], asked = { failed: [], checked: false, records: [] }, lastEnc = {}, refused = '', busy = '', lastIsin = '', owner = '', pdfIds = null, tbAsks = [], kept2 = null, seq = 0, timer = null, q = null, S = null, rev = null, confirmed = '';

  // ---------- small helpers ----------
  function stop(text, field) { return Object.assign(new Error(text), { user: true, field: field }); }
  function msg(t) { $('isinMsg').textContent = t; }
  function label(k) { return { coupon: 'Coupon', freq: 'Interest frequency', face: 'Face value', maturity: 'Maturity date', anchor: 'Interest date', allot: 'Allotment date', redemption: 'Redemption value', issuer: 'Issuer', conv: 'Day count', recordDays: 'Record date', rating: 'Rating', callDate: 'Call or put date', callPrice: 'Call or put price', firstIP: 'First interest date', eom: 'Month-end interest', stopOnPay: 'Last interest stops on the payment date', amort: 'Part-redemptions', steps: 'Coupon changes', im: 'IM cashflow table' }[k] || k; }
  function show(k, v) { v = String(v); return /maturity|anchor|allot|Date|IP/.test(k) ? E.fmt(E.parseDate(v)) : k === 'freq' ? FREQ[v] : k === 'coupon' ? +v + '%' : k === 'face' ? '₹' + inr(v, 0) : v; }
  // An ISIN typed plainly, after "ISIN:", or with spaces. A bond name that happens to look like one is left as a name.
  function isin() { var v = $('isin').value.toUpperCase().replace(/^\s*ISIN\s*[:\-]?\s*/, '').trim(), t = v.replace(/\s/g, ''); return /^IN[A-Z0-9]{9}\d$/.test(t) && (v === t || E.isinValid(t)) ? t : ''; }
  function valueOf(k) { var e = $('t_' + k); return e.type === 'checkbox' ? (e.checked ? '1' : '') : e.value.trim(); }
  function number(id, what) { var v = $(id).value.trim(); if (v === '') return ''; var n = N.num(v), k = id.replace(/^t_/, ''); if (n == null && /^[-−–]\s*[\d.,]+\s*%?$/.test(v)) throw stop(what + ' cannot be negative.', k); if (n == null) throw stop(what + ' "' + v.slice(0, 20) + '" is not a number.', k); return n; }

  // ---------- data files ----------
  var ready = V.loadAll(['desk-terms', 'bonds', 'payouts', 'holidays', 'nsdl', 'defaults', 'status', 'locked']).then(function (d) {
    data = d; var b = data.bonds, h = data.holidays, nd = data.nsdl, out = [], day = function (x) { var d = E.parseDate(String(x || '').slice(0, 10)); return d == null ? 'date not known' : E.fmt(d) + (today() - d > LIMIT.askDays ? ' (more than ' + LIMIT.askDays + ' days old)' : ''); };
    data.lost = ['desk-terms', 'bonds', 'nsdl', 'defaults', 'locked', 'holidays'].filter(function (n) { return data[n].missing; });
    out.push(b.missing ? 'NSE file could not be loaded' : 'NSE file: ' + inr(Object.keys(b.bonds || {}).length, 0) + ' bonds, ' + (b.seed ? 'a sample until the first refresh' : day(b.asOf)));
    out.push(nd.missing ? 'NSDL file could not be loaded' : nd.asOf ? 'NSDL file: ' + inr(Object.keys(data.nsdlMap).length, 0) + ' bonds, ' + day(nd.asOf) : 'NSDL file: not refreshed yet');
    out.push(data.defaults.missing ? 'Default list could not be loaded' : 'NSDL default list: ' + (data.defaults.checked && E.parseDate(data.defaults.asOf) != null ? E.fmt(E.parseDate(data.defaults.asOf)) + ', newest on ' + day(data.defaults.checked) : day(data.defaults.asOf))); if (data['desk-terms'].missing) out.push('Desk list could not be loaded');
    out.push(h.dates && h.dates.length ? 'Holidays: NSE list to ' + Math.max.apply(null, h.dates.map(function (x) { return +x.slice(0, 4); })) + (h.asOf ? ', read on ' + day(h.asOf) : '') : 'Holiday list could not be loaded'); out.push(liveOn() ? 'Live lookup: on' : 'Live lookup: off, so corporate bonds cannot be shared unless the desk has checked them');
    list = B.index(data['desk-terms'], b.bonds, function (k) { var d = dueInfo(k); return d && d.freq; }, today(), data.nsdlMap, data.defaults.isins, data.defaults.suspended);
    var fresh = list.filter(function (x) { return x.isNew; }).length; if (fresh) out.push(inr(fresh, 0) + ' new in the last 30 days');
    var failing = Object.keys(data.status.sources || {}).filter(function (k) { return data.status.sources[k].ok === false; }); if (failing.length) out.push('Not refreshed last time: ' + failing.join(', '));
    $('fresh').textContent = out.join('. ') + '.'; $('browse').textContent = 'Browse all bonds (' + inr(list.length, 0) + ')';
    if (!$('settle').value) $('settle').value = E.iso(E.makeCalendar(h.dates).next(today())); // today, as on the desk's own sheets; on a weekend or holiday, the next working day
  });

  // Interest dates seen in NSE filings. A frequency is offered only when at least two gaps agree.
  function dueInfo(id) {
    var ds = ((data.payouts || {}).dues || {})[id]; if (!ds || !ds.length) return null;
    var s = ds.map(E.parseDate).sort(function (a, b) { return a - b; }), u = [s[0]], cls = function (m) { return m >= 25 && m <= 36 ? 12 : m >= 80 && m <= 100 ? 4 : m >= 165 && m <= 200 ? 2 : m >= 340 && m <= 390 ? 1 : 0; }; s.forEach(function (d) { if (d - u[u.length - 1] > 7) u.push(d); });
    var g = []; for (var i = 1; i < u.length; i++) g.push(cls(u[i] - u[i - 1])); return { anchor: E.iso(u[u.length - 1]), freq: g.length > 1 && g[0] && g.every(function (x) { return x === g[0]; }) ? g[0] : null };
  }
  function liveOn() { return C.nsdlLive !== false && !!window.BondLive; }
  function live(id) { // resolves to { sources, problem, failed, checked }
    if (E.kindOf(id) !== 'corp') return Promise.resolve({ sources: [], problem: '', failed: [], checked: false }); if (!liveOn()) return Promise.resolve({ sources: [], problem: '', failed: Object.keys(MUST).concat('listings', 'redemptions'), checked: false });
    return ready.then(function () { return window.BondLive.lookup(id, (data.holidays || {}).dates); });
  }

  // ---------- lookup ----------
  function reset() { // wipes everything that belongs to one bond
    clearTimeout(timer); owner = ''; pdfIds = null; tbAsks = []; kept2 = null; src = {}; orig = {}; facts = {}; offers = {}; extra = {}; imNotes = []; asked = { failed: [], checked: false, records: [] }; refused = ''; confirmed = ''; q = null; S = null; rev = null;
    T.concat(['rating', 'callDate', 'firstIP', 'amort', 'steps', 'im']).forEach(function (k) { $('t_' + k).value = ''; }); ['buyVal', 'nsdlText', 'imFile'].forEach(function (k) { $(k).value = ''; });
    $('t_redemption').value = $('t_callPrice').value = '100'; $('t_recordDays').value = '15'; $('t_conv').value = 'SEBI'; $('rounding').value = 'paise'; $('stamp').value = '0.0001'; $('basis').value = 'annual'; $('adjust').checked = true; $('toCall').checked = $('t_eom').checked = $('t_stopOnPay').checked = $('confirm').checked = false; $('again').hidden = $('rates').hidden = $('early').hidden = $('last').hidden = true; $('toCall').disabled = false; X.forEach(function (k) { orig[k] = { v: valueOf(k), src: null }; });
    if ($('priceMode').checked) $('value').value = ''; $('imOut').innerHTML = ''; $('nsdlOut').textContent = $('matchOut').textContent = ''; tags();
  }
  // Order for each term: desk, saved on this device, live, NSE file, NSDL file, filings. Two official answers that differ are shown, never hidden.
  function lookup(id) {
    var my = ++seq; reset(); owner = id; busy = 'Looking up ' + id + '...'; msg(busy); run();
    return Promise.all([ready, live(id)]).then(function (x) { return my !== seq ? false : found(id, x); }).catch(function (e) {
      if (my !== seq) return false; console.error(e); reset(); owner = id; busy = ''; asked.failed = Object.keys(MUST); refused = 'Something went wrong while looking up this bond. Press Look up again.'; msg(refused); $('again').hidden = false; run(); return true;
    });
  }
  function found(id, x) {
      busy = ''; asked = { failed: x[1].failed || [], checked: !!x[1].checked, records: [] }; $('again').hidden = !asked.failed.length || !liveOn();
      var lv = x[1].sources, kind = E.kindOf(id), desk = data['desk-terms'][id], snap = (data.bonds.bonds || {})[id], rec = data.nsdlMap[id], due = dueInfo(id), saved = readSaved(id), layers = [], got = {}, kept = [];
      facts = V.factsOf(id, data, lv); facts.found = !!(desk || snap || rec || lv.length); facts.desk = !!desk; asked.records = (desk || {}).records || ((lv[0] || {}).fields || {}).records || [];
      if (facts.gold) refused = (snap && snap.symbol || id) + ' is a Sovereign Gold Bond. It is redeemed at the gold price, so it cannot be priced here.';
      else if (facts.cvt) refused = ((rec || snap || {}).issuer || id) + ': this is a convertible debenture. It turns into shares, so it has no fixed cashflow to price.';
      if (refused) { msg(refused); run(); return true; }
      var file = function (d) { var y = E.parseDate(String(d || '').slice(0, 10)); return y == null ? '' : ', ' + E.fmt(y); };
      if (desk) layers.push(['Desk-checked against IM', desk, 'good']); if (saved && saved.t) layers.push(['Saved on this device, ' + saved.on, saved.t, 'saved']); lv.forEach(function (s) { layers.push([s.name + ', live', s.fields, '']); });
      if (snap) layers.push(['NSE file' + file(data.bonds.asOf), snap, '']); if (rec) layers.push(['NSDL file' + file(data.nsdl.asOf), rec, '']);
      if (kind !== 'corp') layers.push(['Standard for government securities', kind === 'tbill' ? { freq: 0, coupon: 0, conv: 'T30', recordDays: 0, face: 100 } : { freq: 2, conv: 'T30', recordDays: 0 }, '']);
      if (due) layers.push(['From NSE interest filings, please check', due, 'chk']);
      T.concat(['conv', 'recordDays', 'redemption', 'callDate', 'callPrice', 'firstIP', 'eom', 'stopOnPay', 'imRows', 'amort', 'steps', 'rating']).forEach(function (k) {
        if (k === 'coupon' && facts.rates && facts.rates.length > 1 && !desk) return; // the RM has to choose
        layers.forEach(function (l) {
          var v = l[1][k], weak = l[2] === 'chk' || (l[1].chk || []).indexOf(k) >= 0; if (v == null || v === '' || (k === 'rating' && l[2] !== 'saved')) return;
          if (l[2] === 'saved') { if (got[k] != null) return; var off = layers.filter(function (o) { return o !== l && o[1][k] != null && (o[1].chk || []).indexOf(k) < 0 && o[2] !== 'chk'; })[0]; if (off && alike(off[1][k], v)) return; got[k] = v; src[k === 'imRows' ? 'im' : k] = { text: l[0] + ', please check', cls: 'chk', saved: 1 }; kept.push(k === 'imRows' ? 'im' : k); return; } // a saved term that no official source confirms has to be checked again
          if (got[k] == null) { got[k] = v; src[k === 'imRows' ? 'im' : k] = weak ? { text: l[2] === 'chk' ? l[0] : l[0] + ': worked out, please check', cls: 'chk' } : { text: l[0], cls: l[2] }; }
          if (!weak && ['coupon', 'face', 'maturity', 'freq'].indexOf(k) >= 0) offer(k, v, l[0]);
        });
      });
      var first = choices()[0]; if (first && (got.callDate == null || (src.callDate || {}).saved)) { got.callDate = first.date; got.callPrice = first.price; src.callDate = optionSource(first); }
      if (facts.parts && got.amort == null && !got.imRows) { got.amort = facts.parts; src.amort = { text: 'NSDL\'s schedule, please check', cls: 'chk' }; }
      if (facts.perpetual && got.maturity && !got.callDate) { got.callDate = got.maturity; src.callDate = { text: 'Date in the file; check that it is the first call date', cls: 'chk' }; delete got.maturity; delete src.maturity; }
      if (!facts.perpetual && kind === 'corp' && got.maturity && got.freq !== 0 && got.anchor == null) { got.anchor = got.maturity; src.anchor = { text: 'Taken from maturity date, please check', cls: 'chk' }; }
      if (+got.coupon === 0 && got.freq == null) { got.freq = 0; src.freq = { text: 'Zero coupon in the file, please check', cls: 'chk' }; }
      fill(got); $('toCall').disabled = !!facts.perpetual; $('toCall').checked = !!facts.perpetual || !!(first && first.price === 100 && !first.odd); // real deals: options at par are mostly priced to the option date, the others to maturity $('basis').value = kind === 'gsec' ? 'periodic' : kind === 'tbill' ? 'simple' : 'annual'; if (kind !== 'corp') $('stamp').value = '0';
      var miss = ['coupon', 'freq', 'face'].concat(facts.perpetual ? [] : 'maturity').filter(function (k) { return got[k] == null; }).map(label), lost = data.lost.length ? ' Some data files could not be loaded, so this may be incomplete. Reload the page.' : '', words = [];
      if (saved && saved.lapsed) words.push('The terms saved on this device on ' + saved.on + ' are over 30 days old, so they were not used.'); if (kept.length) words.push('Terms saved on this device were used. Check them before sharing.'); if (facts.perpetual) words.push('Perpetual bond: it is priced to its first call date.'); if (facts.variable) words.push('Floating rate: only the current coupon is known, so future interest will change.'); if (facts.instal) words.push(facts.parts ? 'Its principal is repaid in parts. The dates come from NSDL\'s schedule, so compare them with the IM.' : 'Its principal may be repaid in parts.');
      if (!facts.found && kind === 'corp') msg((data.lost.length ? 'Not found.' : 'Not in the NSE or NSDL files yet. Open its NSDL page, or read the terms from the IM or offer letter.') + lost + x[1].problem); else msg((facts.found ? 'Found ' + (got.issuer || id) + '.' : 'This ' + B.typeName(id).toLowerCase() + ' is not in the files yet. Fill in its terms.') + (words.length ? ' ' + words.join(' ') : '') + lost + x[1].problem);
      showRates(); if (miss.length || (facts.instal && !facts.parts) || kept.indexOf('im') >= 0) $('imBox').open = true; if (facts.perpetual || (facts.parts && facts.parts.length) || kept.some(function (k) { return T.indexOf(k) < 0 && k !== 'im' && k !== 'rating'; })) $('more').open = true; if (miss.length && innerWidth < 1221) $('terms').scrollIntoView({ block: 'start' }); run(); return true;
  }
  // A coupon that depends on who holds the bond: every rate is shown, in NSDL's words, and the RM chooses.
  function showRates() {
    var R = facts.rates && facts.rates.length > 1 && !facts.desk ? facts.rates : null; $('rates').hidden = !R; if (!R) return; $('ratesText').textContent = 'The coupon depends on who holds the bond. NSDL says: "' + facts.cond + '". Which rate applies to this client?';
    $('ratesPick').innerHTML = R.map(function (r) { return '<button type="button" data-rate="' + (+r) + '">' + (+r) + '%</button>'; }).join(' ');
  }
  // ---------- early repayment: call and put options ----------
  // Dealers quote some bonds to the option date and others to maturity, and the two prices can be several rupees apart. Both are shown, and the RM chooses.
  function choices() { // the option dates still ahead on the settlement date. A call and a put on the same day are one choice.
    var s = E.parseDate($('settle').value) || today(), o = []; (facts.options || []).forEach(function (x) {
      if (E.parseDate(x.date) <= s) return; var e = o.filter(function (y) { return y.date === x.date && y.price === x.price; })[0]; if (!e) o.push(Object.assign({ option: x.kind }, x)); else if (e.option !== x.kind) e.option = 'call/put';
    }); return o;
  }
  function optionSource(x) { return facts.desk && !facts.optionText ? { text: 'Desk-checked against IM', cls: 'good' } : x.worked ? { text: 'Worked out from NSDL\'s words, please check', cls: 'chk' } : { text: 'NSDL, live', cls: '' }; }
  function undated() { return facts.optionText && !(facts.options || []).length ? facts.optionText : ''; }
  function chosen() { var d = valueOf('callDate'); return choices().filter(function (x) { return x.date === d; })[0] || null; }
  function early() { // for the client: the first dates on which the bond may be repaid early
    var c = choices(), n = c.length; return n ? c.slice(0, 3).map(function (x) { return cap(x.option) + ' ' + E.fmt(E.parseDate(x.date)) + (x.price !== 100 ? ' at ₹' + x.price + ' per ₹100' : ''); }).join(', ') + (n > 3 ? ' and ' + (n - 3) + ' later' : '') : undated() ? 'Yes, see the offer document' : '';
  }
  function drawEarly(t) {
    var c = choices(), un = undated(), on = !isPerp() && !busy && !refused && !!(c.length || un), h = (data.holidays || {}).dates; $('early').hidden = !on; if (!on) return;
    var at = function (x) { try { var d = deal(); d.qty = 1; d.to = x ? 'call' : 'maturity'; var z = E.quote(x ? Object.assign({}, t, { callDate: x.date, callPrice: x.price, option: x.option }) : t, d, h); return d.mode === 'price' ? 'yield ' + pct(z.yield) : 'price ' + z.clean.toFixed(4); } catch (e) { return ''; } };
    $('earlyText').textContent = un ? 'This bond can be repaid early, but NSDL gives no exact date. ' + un + '. If your yield is quoted to that date, enter it under "Day count, call or put date and other terms".' : 'This bond can be repaid before maturity. Which date is your yield quoted to?';
    var button = function (key, name, x, sel) { var p = t ? at(x) : ''; return '<button type="button" data-opt="' + key + '" aria-pressed="' + sel + '">' + esc(name) + (p ? '<small>' + esc(p) + '</small>' : '') + '</button>'; }, now = $('toCall').checked ? valueOf('callDate') : '';
    $('earlyPick').innerHTML = un ? '' : c.slice(0, 4).map(function (x, i) { return button(i, cap(x.option) + ', ' + E.fmt(E.parseDate(x.date)), x, now === x.date); }).join(' ') + ' ' + button('m', 'Maturity' + (valueOf('maturity') ? ', ' + E.fmt(E.parseDate(valueOf('maturity'))) : ''), null, !$('toCall').checked);
  }
  // The last year of a bond that pays yearly: simple interest or compounding. The engine starts with simple interest, as most large deals do.
  function drawLast(t) {
    var z = null, y = null; try { var d = deal(), h = (data.holidays || {}).dates; d.qty = 1; if (/^(annual|compound)$/.test(d.basis)) { z = E.quote(t, Object.assign({}, d, { basis: 'annual' }), h); y = z.lastYear ? E.quote(t, Object.assign({}, d, { basis: 'compound' }), h) : null; } } catch (e) { y = null; }
    $('last').hidden = !y; if (!y) return; var by = $('basis').value, say = function (q) { return $('priceMode').checked ? 'yield ' + pct(q.yield) : 'price ' + q.clean.toFixed(4); };
    $('lastPick').innerHTML = [['annual', 'Simple interest', z], ['compound', 'Compounded', y]].map(function (x) { return '<button type="button" data-basis="' + x[0] + '" aria-pressed="' + (by === x[0]) + '">' + x[1] + '<small>' + say(x[2]) + '</small></button>'; }).join(' ');
  }
  function chooseEnd(key) {
    var x = key === 'm' ? null : choices()[+key]; $('toCall').checked = !!x; if (x) { $('t_callDate').value = x.date; $('t_callPrice').value = x.price; src.callDate = optionSource(x); delete src.callPrice; } confirmed = ''; tags(); run();
  }
  function offer(k, v, by) { var a = offers[k] || (offers[k] = []); if (!a.some(function (o) { return o.by === by && same(o.v, v); })) a.push({ v: v, by: by }); }
  function same(a, b) { var x = N.num(a), y = N.num(b); return String(a) === String(b) || (x != null && x === y); }
  function alike(a, b) { return typeof a === 'object' || typeof b === 'object' ? JSON.stringify(a) === JSON.stringify(b) : same(typeof a === 'boolean' ? +a : a, typeof b === 'boolean' ? +b : b); }
  function readSaved(id) { // only terms are read back; status can never be saved or edited in
    var j; try { j = JSON.parse(localStorage.getItem('bond2:' + id) || 'null'); } catch (e) { return null; } if (!j || typeof j !== 'object' || !j.t || typeof j.t !== 'object') return null;
    var on = E.parseDate(N.isoDate(String(j.on || ''))), t = {}, day = function (d) { return typeof d === 'string' && E.parseDate(d) != null; }, num = function (n) { return typeof n === 'number' && isFinite(n); }, rows = { amort: function (a) { return day(a.date) && num(a.pct); }, steps: function (a) { return day(a.from) && num(a.rate); }, imRows: function (a) { return day(a.date) && num(a.interest) && num(a.principal) && (!a.pay || day(a.pay)) && (!a.payP || day(a.payP)); } };
    if (on == null) return null; var out = { on: E.fmt(on), lapsed: today() - on > 30 }; if (out.lapsed) return out;
    var ok = T.concat(['rating', 'conv', 'recordDays', 'redemption', 'callDate', 'callPrice', 'firstIP', 'eom', 'stopOnPay', 'amort', 'steps', 'imRows']).every(function (k) {
      var v = j.t[k]; if (v == null || v === '' || v === false || (Array.isArray(v) && !v.length)) return true; if (rows[k] ? !Array.isArray(v) || !v.every(function (a) { return a && typeof a === 'object' && rows[k](a); }) : typeof v === 'object') return false; if (['maturity', 'anchor', 'allot', 'callDate', 'firstIP'].indexOf(k) >= 0 && !day(v)) return false; t[k] = v; return true;
    });
    if (!ok) return null; out.t = t; return out; // damaged entries are ignored as a whole
  }
  function fill(g) {
    T.concat(['rating', 'recordDays', 'redemption', 'callDate', 'callPrice', 'firstIP', 'conv']).forEach(function (k) { if (g[k] != null) $('t_' + k).value = g[k]; }); ['eom', 'stopOnPay'].forEach(function (k) { if (g[k] != null) $('t_' + k).checked = !!g[k]; });
    if (g.imRows) $('t_im').value = IM.text(g.imRows); if (g.amort) $('t_amort').value = g.amort.map(function (a) { return E.fmt(E.parseDate(a.date)) + '  ' + a.pct; }).join('\n'); if (g.steps) $('t_steps').value = g.steps.map(function (a) { return E.fmt(E.parseDate(a.from)) + '  ' + a.rate; }).join('\n');
    T.concat(X).forEach(function (k) { orig[k] = { v: valueOf(k), src: src[k] || null }; }); tags();
  }
  function tags() { T.concat(['conv', 'redemption', 'rating', 'firstIP', 'im']).forEach(function (k) { var s = $('s_' + k); if (!s) return; s.textContent = src[k] ? src[k].text : ''; s.className = src[k] ? src[k].cls : ''; }); $('ratingBox').hidden = facts.rated === false || !!facts.rating || (!!isin() && E.kindOf(isin()) !== 'corp'); }

  // ---------- form to engine ----------
  function pairs(id, a, b) { // "15-Mar-2028 9.75", "25% on 15-Mar-2028". A change such as "+0.25" is refused, not read as a rate.
    return $(id).value.split('\n').filter(function (l) { return l.trim(); }).map(function (l) {
      var dash = false, d = IM.dates(l), n = d.length === 1 ? l.replace(d[0].raw, ' ').replace(/^\s*[-–—:]\s+(?=\d)/, function () { dash = true; return ' '; }).match(/[+\-−]?\s?\d*[.,]?\d+(?:[.,]\d+)?/g) : null, o = {};
      if (!n || n.length !== 1 || (dash && +n[0] < 2) || !/^\d{1,3}(\.\d+)?$/.test(n[0].trim())) throw stop('Could not read this line: "' + l.trim().slice(0, 60) + '". Write one date and the full figure, for example 15-Mar-2028 ' + (b === 'pct' ? '25' : '9.75') + '.', id.slice(2)); o[a] = E.iso(d[0].d); o[b] = +n[0]; return o;
    });
  }
  function tableAsks(s) { // what an IM cashflow table leaves open, whether pasted or read from the PDF
    var o = []; if (s.other) o.push('The IM table also shows ' + E.fmt(E.parseDate(s.other.second)) + ' next to ' + E.fmt(E.parseDate(s.other.date)) + '. It is a record date, not the payment date. If it is the payment date, keep only that date in the table.'); if (s.odd) o.push('The IM table pays the amount due on ' + E.fmt(E.parseDate(s.odd.date)) + ' on ' + E.fmt(E.parseDate(s.odd.second)) + (s.odd.more ? ', and moves ' + s.odd.more + ' other date' + (s.odd.more > 1 ? 's' : '') + ' the same way' : '') + '. This is right, although our holiday list does not show a holiday there.');
    if (s.lump) o.push('The IM cashflow table is for ' + inr(s.scale, 0) + ' bonds.'); if (s.mixed) o.push('The IM table shows interest for ' + inr(s.scale, 0) + ' bonds and principal for one bond, and the coupon entered is right.'); if (s.assumed) o.push('Full face value is repaid on the last date. The IM table shows no principal.'); return o;
  }
  function terms() {
    var o = { isin: isin(), issuer: valueOf('issuer') }; o.kind = o.isin ? E.kindOf(o.isin) : 'corp'; o.coupon = number('t_coupon', 'Coupon'); o.face = number('t_face', 'Face value'); o.freq = valueOf('freq'); ['maturity', 'anchor', 'allot', 'callDate', 'firstIP'].forEach(function (k) { o[k] = valueOf(k); });
    if (isPerp()) { o.perpetual = true; if (!o.callDate) throw stop('Perpetual bond: enter its first call date, from the IM.', 'callDate'); if (!o.anchor) o.anchor = o.callDate; o.maturity = E.iso(E.addMonths(E.parseDate(o.callDate), 1200, false)); }
    var need = [['face', 'face value'], ['coupon', 'coupon'], ['freq', 'interest frequency'], ['maturity', 'maturity date']].filter(function (x) { return o[x[0]] === ''; }); if (need.length) throw stop(o.coupon === '' && facts.rates && facts.rates.length > 1 ? 'Choose the coupon that applies to this client.' : 'Still needed from the IM: ' + need.map(function (x) { return x[1]; }).join(', ') + '.', need[0][0]);
    o.conv = $('t_conv').value; o.recordDays = number('t_recordDays', 'Record date days'); o.redemption = number('t_redemption', 'Redemption per ₹100'); o.callPrice = number('t_callPrice', 'Call price'); o.eom = $('t_eom').checked; o.stopOnPay = $('t_stopOnPay').checked; o.records = src.recordDays === (orig.recordDays || {}).src || !src.recordDays ? asked.records : []; o.amort = pairs('t_amort', 'date', 'pct'); o.steps = pairs('t_steps', 'from', 'rate'); o.imRows = [];
    if ($('t_im').value.trim()) {
      if (!o.allot) throw stop('Enter the allotment date, so that the IM cashflow table can be checked.', 'allot'); var P = E.parseDate, s = IM.pasted($('t_im').value, { allot: P(o.allot), maturity: P(o.maturity), face: +o.face, coupon: +o.coupon, freq: +o.freq, redemption: +o.redemption, anchor: P(o.anchor), firstIP: P(o.firstIP), holidays: (data.holidays || {}).dates, steps: o.steps.map(function (x) { return { from: P(x.from), rate: x.rate }; }) });
      if (s.problems.length) throw stop('IM cashflow table: ' + s.problems[0], 'im'); if (!s.rows.length) throw stop('No payments could be read from the IM cashflow table.', 'im'); o.imRows = s.rows; o.scale = s.scale; o.asks = tableAsks(s);
    } else if (partly() && !o.amort.length && !(facts.parts && !facts.parts.length)) throw stop(partly() + ' The principal may be repaid in parts, so no price is shown until its schedule is known. Paste the cashflow table from the IM, or add the part-redemptions.', 'im');
    if (facts.origFace && +o.face === facts.origFor) o.origFace = facts.origFace; o.option = (chosen() || {}).option || 'call';
    if (facts.needRedemption && !o.imRows.length && !(+o.redemption > 100)) throw stop('This bond was issued at face value and pays no interest, so it must repay more than ₹100. Enter the redemption value from the IM.', 'redemption');
    return o;
  }
  function partly() { return facts.instal || (extra.imParts ? 'The IM says that principal is repaid in instalments.' : ''); }
  function deal() { return { settle: $('settle').value, qty: number('qty', $('amountMode').checked ? 'Amount' : 'Number of bonds'), mode: $('priceMode').checked ? 'price' : 'yield', value: number('value', $('priceMode').checked ? 'Clean price' : 'Yield'), basis: $('basis').value, to: $('toCall').checked || isPerp() ? 'call' : 'maturity', adjust: $('adjust').checked, stampPct: number('stamp', 'Stamp duty') || 0, rounding: $('rounding').value }; }
  function compute(t) {
    var d = deal(), h = (data.holidays || {}).dates; if (!$('amountMode').checked) return E.quote(t, d, h);
    var amt = +d.qty; if (!(amt > 0)) throw stop('Enter the amount to invest.', 'qty'); if (amt > 1e12) throw stop('The amount is too large.', 'qty'); d.qty = 1; var one = E.quote(t, d, h), unit = one.dirty / 100 * one.balancePerBond * (1 + d.stampPct / 100), n = Math.floor(amt / unit) + 1, z;
    for (var i = 0; i < 6 && n > 0; i++, n--) { d.qty = n; z = E.quote(t, d, h); if (z.payable <= amt) return z; } throw stop('One bond costs ' + money(one.payable) + ', which is more than the amount entered.', 'qty');
  }

  // ---------- what must be checked before a client sees it ----------
  function isVar() { return !!(facts.variable || extra.variable || extra.imVariable); }
  function isPerp() { return !!(facts.perpetual || extra.perpetual); }
  function isStep() { return !!(facts.stepped || extra.stepped); }
  function grade() { return facts.rated === false || extra.unrated ? 'Unrated' : facts.rating || valueOf('rating') || 'Not available'; }
  // Why nothing may be sent, in one sentence, or ''. Anything that is not known counts as a reason.
  function lockOf(t) {
    var id = t.isin, corp = !id || E.kindOf(id) === 'corp', old = data.defaults ? V.age(data, today())[0] : null, miss = Object.keys(MUST).filter(function (k) { return asked.failed.indexOf(k) >= 0; });
    if (!id) return 'Enter the ISIN before sharing.'; if (!t.issuer) return 'Enter the name of the issuer before sharing.'; if (!E.isinValid(id) || id !== lastIsin || busy) return 'This ISIN has not been looked up.'; if (!corp) return '';
    if (!N.isBond(id)) return 'This ISIN is not a bond, so it cannot be shared as one.'; if (data.lost && data.lost.length) return 'Some data files could not be loaded, so default and listing status cannot be checked. Reload the page before sharing.';
    if (facts.bad) return 'This bond is shown as defaulted, in NSDL\'s default list or by its rating. Client sharing is switched off.'; if ((data.defaults.suspended || []).indexOf(id) >= 0) return 'NSDL shows this ISIN as suspended, so it may not be transferable yet. New issues can show this at first, so check again in a few days. Client sharing is switched off.';
    if ((data.locked.never || []).indexOf(id) >= 0) return 'This ISIN is on the lock list: NSDL or NSE showed a default, a D rating or a suspension earlier, and nothing has cleared it since. Client sharing is switched off.';
    if (facts.listed === false && C.unlistedSharing !== 'confirm') return 'Unlisted bond: for internal working only. Client sharing is switched off.'; if (facts.cvtDoubt && !facts.nse) return 'NSDL\'s record says "' + facts.cvtDoubt + '", but its description says otherwise. Client sharing is switched off until the desk has checked the IM.';
    if (!(old.days <= LIMIT.lockDays)) return 'The ' + old.name + ' is ' + (old.on == null ? 'not dated' : 'from ' + E.fmt(old.on) + ', more than ' + LIMIT.lockDays + ' days old') + ', so a new default could be missed. Client sharing is switched off until the data are refreshed.';
    if (miss.length && !facts.desk) return !liveOn() ? 'The live NSDL lookup is switched off, so this bond could not be checked. Client sharing is switched off.' : 'NSDL did not answer on: ' + miss.map(function (k) { return MUST[k]; }).join(', ') + '. Press Look up again. Client sharing is switched off until it answers.';
    if (facts.listed == null && !facts.tick && asked.failed.indexOf('listings') < 0) return 'NSDL has no listing record for this bond, and it is not in the NSE file. Client sharing is switched off, because it may be unlisted.';
    return '';
  }
  function gate(t, q) {
    var a = [], id = t.isin, corp = !id || E.kindOf(id) === 'corp', chk = Object.keys(src).filter(function (k) { return src[k].cls === 'chk' && !(k === 'rating' && facts.rated != null); }), g = { lock: lockOf(t), ask: a }, yes = function (x) { if (a.indexOf(x) < 0) a.push(x); }, whose = src.im && /^NSDL/.test(src.im.text) ? 'NSDL\'s' : 'the IM', D = function (d) { return E.fmt(d); };
    chk = chk.filter(function (k) { return ['rating', 'steps', 'amort', 'redemption'].indexOf(k) < 0 && !(k === 'coupon' && src[k].picked); }); if (chk.length) yes('These terms are right: ' + chk.map(function (k) { return label(k).replace(/^(?!IM)./, function (c) { return c.toLowerCase(); }); }).join(', ') + '.');
    Object.keys(offers).forEach(function (k) { var now = k === 'maturity' && isPerp() ? null : valueOf(k); if (now == null || (src[k] && /^Desk/.test(src[k].text))) return; offers[k].filter(function (o) { return !same(o.v, now); }).forEach(function (o) { yes(label(k) + ' ' + show(k, now) + ' is right. ' + o.by.replace(/, live$/, '') + (/^The terms/.test(o.by) ? ' show ' : ' shows ') + show(k, o.v) + '.'); }); });
    if (src.steps && src.steps.cls === 'chk') t.steps.forEach(function (x) { yes('The coupon becomes ' + x.rate + '% from ' + E.fmt(E.parseDate(x.from)) + '.'); }); if (src.amort && src.amort.cls === 'chk') (t.amort.length > 6 ? [] : t.amort).forEach(function (x) { yes(x.pct + '% of face value is repaid on ' + E.fmt(E.parseDate(x.date)) + '.'); });
    if (src.amort && src.amort.cls === 'chk' && t.amort.length > 6) yes('Principal is repaid on ' + (t.amort.length + 1) + ' dates, from ' + D(E.parseDate(t.amort[0].date)) + ' to ' + D(E.parseDate(t.maturity)) + ', in the amounts listed under Part-redemptions.');
    if (corp && !isPerp()) {
      var ch = choices(), cho = chosen(), said = facts.optionText ? ' NSDL says: ' + facts.optionText + '.' : '';
      if ($('toCall').checked) yes('The yield is quoted to the ' + t.option + ' date, ' + D(E.parseDate(t.callDate)) + ', when the bond repays ₹' + (+t.callPrice) + ' for every ₹100, and not to maturity.' + (!cho || cho.odd || cho.worked ? said : '')); else if (ch.length) yes('The yield is quoted to maturity, and not to the ' + ch[0].option + ' date, ' + D(E.parseDate(ch[0].date)) + '.');
      if (undated()) yes('This bond can be repaid early, and the client knows it.' + said); if (!facts.desk && asked.failed.indexOf('redemptions') >= 0) yes('The IM shows no call or put option that changes this quotation. NSDL could not be asked just now.');
    }
    if (corp) {
      var old = data.defaults ? V.age(data, today())[0] : null; if (old && old.days > LIMIT.askDays && old.days < Infinity) yes('The issuer has not defaulted since ' + D(old.on) + '. The ' + old.name + ' is ' + (today() - old.on) + ' days old.');
      if (facts.desk && Object.keys(MUST).some(function (k) { return asked.failed.indexOf(k) >= 0; })) yes('There is no new default, downgrade or suspension on this bond. NSDL could not be asked just now.');
      if (facts.listed === false) yes('Sharing this unlisted bond with this client has been approved.'); else if (facts.listed == null) yes('I have checked on the NSE or BSE website that this bond is listed.'); if (facts.cvtDoubt) yes('The IM confirms that this bond does not convert into shares. NSDL\'s record says "' + facts.cvtDoubt + '", but its description says Non Convertible.');
      var gr = grade(); if (gr === 'Unrated') yes('The client knows this bond has no credit rating.'); else if (!facts.rating) yes(valueOf('rating') ? 'The rating ' + valueOf('rating') + ' is current.' : 'The client knows the rating is not available here. If you know it, enter it under Bond terms.'); if (facts.ratingAsk) yes(facts.ratingAsk);
      if (partly()) yes('The ' + (t.imRows.length ? 'cashflow table' : 'part-redemptions') + ' entered here show every repayment of principal in the IM. ' + partly());
      else if (+t.freq > 0 && !t.imRows.length && !t.amort.length && !asked.checked && !facts.desk) yes('The full face value is repaid at maturity, with nothing repaid before. NSDL\'s schedule does not confirm this.');
      if (+t.freq > 0 && !t.imRows.length && src.redemption && src.redemption.cls === 'chk') yes('At maturity the bond repays ₹' + (+t.redemption) + ' for every ₹100 of face value.');
      if (facts.premiumText && (+t.freq > 0 || t.imRows.length) && !(t.imRows.length && src.im && !/^NSDL/.test(src.im.text)) && !(src.redemption && src.redemption.cls === 'chk')) yes('At maturity the bond repays ₹' + (+t.redemption) + ' for every ₹100 of face value. Under redemption premium, NSDL says: "' + facts.premiumText + '".');
      if (+t.freq === 0 && !(src.redemption && src.redemption.cls === 'good') && !t.imRows.length) yes('At maturity the bond pays ₹' + (+t.redemption) + ' for every ₹100 of face value, interest included.');
      if (+t.freq > 0 && !t.imRows.length) { var assumed = !t.anchor || (src.anchor && src.anchor.cls === 'chk'); if (assumed || E.cutShort(t) || E.inferred(t)) yes('Interest is paid ' + E.cycleText(t) + '.' + (E.cutShort(t) ? ' If it is paid on the last day of the month, tick that under other terms.' : '')); }
      if (q && !t.imRows.length && t.freq > 0 && t.allot && !t.firstIP && q.accruedFrom === E.parseDate(t.allot) && q.nextIP && q.nextIP - q.accruedFrom < 340 / t.freq) yes('The first interest is paid on ' + E.fmt(q.nextIP) + ', for ' + (q.nextIP - q.accruedFrom) + ' days. If it is paid later, enter the first interest date under other terms.');
      if (q && !t.imRows.length && t.freq > 0) { var l = q.rows[q.rows.length - 1]; if (l.days != null && l.days < 8 && q.rows.length > 1) yes('The last interest period is only ' + l.days + (l.days === 1 ? ' day.' : ' days.')); }
      if (q && q.nextDue && !q.nextDue.given && q.nextDue.record != null && !src.recordDays && q.nextDue.due - q.settle <= 20) yes('The record date for the payment due on ' + D(q.nextDue.due) + ' is ' + D(q.nextDue.record) + '. NSDL does not show it, so ' + t.recordDays + ' days before was assumed.');
    }
    if (facts.cond && !(facts.rates && facts.rates.length > 1 && valueOf('coupon') === '')) yes('The coupon of ' + (+t.coupon) + '% applies to this client. NSDL says: "' + facts.cond + '".');
    if (t.imRows.length && !(q && q.rounded) && !(src.im && src.im.cls === 'good')) { var b = E.matchConvention(t, t.imRows, (data.holidays || {}).dates)[0]; if (b && b.worst > 0.02) { g.odd = true; yes(b.worst === Infinity ? 'The dates in ' + whose + ' cashflow table are right. They differ from the calculated interest dates.' : 'The interest on ' + E.fmt(b.at) + ' in ' + whose + ' cashflow table is right. It differs from every day count, by ₹' + inr(b.worst) + ' a bond at best.'); } }
    if (orig.im && orig.im.v && !valueOf('im')) yes('The amounts are calculated. The cashflow table saved with this bond is not used, because its terms were changed.');
    if (isVar()) yes('The client knows the coupon is floating and will change.'); if (isStep() && !t.steps.length) yes((facts.stepText ? 'NSDL says: "' + facts.stepText.replace(/\.$/, '') + '". ' : 'NSDL shows a step-up or step-down. ') + 'This has not changed the coupon. If it has, add it under Coupon changes.'); if (isPerp()) yes('The client knows this is a perpetual bond, and that the issuer may not redeem it on the call date.');
    if (t.imRows.length && !(src.im && src.im.cls === 'good')) tbAsks.concat(t.asks || []).forEach(yes);
    if (facts.ratingCheck) yes('The rating is ' + facts.rating + '. The D in it is the name of a class or series, not a default.');
    var early = t.imRows.length ? E.endsEarly(t, (data.holidays || {}).dates) : null; if (early && !(src.im && src.im.cls === 'good')) yes(cap(whose) + ' table ends on ' + E.fmt(early) + ', but maturity is ' + E.fmt(E.parseDate(t.maturity)) + '. Both are right.');
    if (corp && +t.face < 100 && !(src.face && src.face.cls === 'good' && /^Desk/.test(src.face.text))) yes('The face value is only ₹' + inr(+t.face) + ' a bond.');
    imNotes.forEach(yes); if (q) numbers(t, q, yes); return g;
  }
  // Slips in what is typed at the top: a decimal point, a wrong day.
  function numbers(t, q, yes) {
    var y = q.yield * 100, s = q.settle, now = today(), last = facts.ltp && t.face ? facts.ltp / q.balancePerBond * 100 : null, h = (data.holidays || {}).dates, days = function (n) { return n + (n === 1 ? ' day' : ' days'); };
    if (y < LIMIT.yieldLow || y > LIMIT.yieldHigh) yes('The yield of ' + y.toFixed(4) + '% is right. Most bonds are between ' + LIMIT.yieldLow + '% and ' + LIMIT.yieldHigh + '%.');
    if (last && Math.min(Math.abs(q.clean - last), Math.abs(q.dirty - last)) > 0.1 * last) yes('The clean price of ' + q.clean.toFixed(4) + ' is right. The last price on NSE was ' + last.toFixed(4) + '.');
    if (s < now) yes('The settlement date ' + E.fmt(s) + ' is in the past, as intended.'); else if (s - now > 10) yes('The settlement date ' + E.fmt(s) + ' is ' + days(s - now) + ' from today, as intended.');
    if (!E.makeCalendar(h).isWorking(s)) yes('The settlement date ' + E.fmt(s) + ' is a ' + (/^S/.test(E.weekday(s)) ? 'weekend day' : 'holiday') + ', as intended.');
  }
  function signature(t, g) { return JSON.stringify([t, g.ask, $('toCall').checked, $('basis').value, $('adjust').checked, $('stamp').value, $('rounding').value]); }

  // ---------- one quotation, ready to show or send ----------
  // meta holds the only facts about the bond, besides the numbers, that a client sees.
  function metaOf() { var id = isin(), c = !id || E.kindOf(id) === 'corp'; return { rating: !c ? '' : grade(), listing: !c ? '' : facts.listText || 'Not confirmed by NSDL', cond: facts.cond || '', early: c ? early() : '', variable: isVar(), perpetual: isPerp(), stepped: isStep() && !valueOf('steps'), on: today() }; }

  // ---------- main loop: everything on screen is redrawn from the form each time ----------
  var PARTS = '.price,.actions,#irBox,#cfTitle,.scroll,#notes,#linkNote';
  function share(on) { ['xls', 'copy', 'wa', 'pdf', 'link'].forEach(function (b) { $(b).disabled = !on; }); $('linkNote').textContent = ''; document.body.classList.toggle('noshare', !on); }
  function run() { noteTable();
    clearTimeout(timer); q = null; S = null; rev = null; document.querySelectorAll('[aria-invalid]').forEach(function (e) { e.removeAttribute('aria-invalid'); }); share(false);
    var id = isin(), known = !!id || T.some(function (k) { return valueOf(k); }), prompt = refused || busy || (id && !E.isinValid(id) ? 'This ISIN has a typing error: its check digit does not match.' : ''), ask = known && !$('value').value.trim();
    $('empty').hidden = known || !!prompt; $('card').hidden = !known || !!prompt; $('result').hidden = !known || !!prompt || ask; $('prompt').hidden = !prompt && !ask; var miss = [['coupon', 'coupon'], ['freq', 'interest frequency'], ['face', 'face value']].concat(isPerp() ? [['callDate', 'first call date']] : [['maturity', 'maturity date']]).filter(function (x) { return !valueOf(x[0]); }).map(function (x) { return x[1]; }); $('prompt').textContent = prompt || (miss.length ? 'Still needed: ' + miss.join(', ') + ', and the ' + ($('priceMode').checked ? 'clean price' : 'yield') + '.' : $('priceMode').checked ? 'Enter the clean price to see the yield and cashflows.' : 'Enter the expected yield to see the price and cashflows.'); $('qBadge').hidden = !known || !!prompt || ask; if (!known || prompt) { $('early').hidden = $('last').hidden = true; return; }
    var P = function (k) { return E.parseDate(valueOf(k)); }, c = N.num(valueOf('coupon')), corp = !id || E.kindOf(id) === 'corp', m = metaOf(), more = [].concat(facts.symbol ? [['NSE symbol', facts.symbol, 'int']] : [], facts.ltp ? [['Last NSE price', '₹' + inr(facts.ltp), 'int']] : []);
    V.drawCard(null, { issuer: valueOf('issuer'), isin: id, coupon: c, freq: valueOf('freq'), maturity: P('maturity'), callDate: P('callDate'), face: N.num(valueOf('face')), from: E.parseDate($('settle').value) || today() }, m, more); match(); var t = null, r; try { if (ask) t = terms(); } catch (e) { /* shown once a yield is entered */ } drawEarly(t); if (ask) { $('last').hidden = true; return; }
    try { t = terms(); drawEarly(t); drawLast(t); r = compute(t); } catch (e) {
      if (!e.user) console.error(e); var L = facts.found ? lockOf({ isin: id, issuer: valueOf('issuer') || '-' }) : ''; $('warns').innerHTML = (L ? '<li class="err int">' + esc(L) + '</li>' : '') + '<li class="err">' + esc(e.user ? e.message : 'Something went wrong in the calculation. Check the bond terms.') + '</li>'; var el = $('t_' + e.field) || $(e.field); if (el) { el.setAttribute('aria-invalid', 'true'); var box = el.closest('details'); if (box) box.open = true; }
      hidden(PARTS + ',#confirmBox', true); $('qBadge').textContent = facts.bad ? 'Defaulted' : facts.listed === false ? 'Internal use only' : 'Not ready'; $('qBadge').className = ''; return;
    }
    q = r; hidden(PARTS, false); if (!IR || !IR.SHOW) $('irBox').hidden = true; V.drawCard(q, q.terms, m, more); V.drawQuote(q, m, $('priceMode').checked); $('say').textContent = 'Clean price ' + q.clean.toFixed(4) + ', total payable ' + money(q.payable) + '.';
    var g = gate(t, q), sig = signature(t, g); if (confirmed && confirmed !== sig) confirmed = ''; $('confirm').checked = !!confirmed; var ok = !g.lock && (!g.ask.length || !!confirmed);
    var w = q.warnings.filter(function (x) { return !/^Holiday list|^IMs treat|^Settlement date /.test(x); }).map(function (x) { return [x, /^Ex-interest/.test(x)]; }); if (corp && q.nextIP && !t.allot && t.freq) w.push(['Allotment date is not known. If this bond has not paid its first interest yet, add it, because the first interest may be for a shorter or longer period.']);
    var gap = leapGap(t); if (gap > 0.01) w.push(['IMs treat leap-year interest differently. For this quantity one payment can differ by up to ₹' + inr(gap) + '. Load the cashflow table from the IM, or choose its day count, for the exact figure.']);
    $('warns').innerHTML = (g.lock ? '<li class="err int">' + esc(g.lock) + '</li>' : '') + w.map(function (x) { return '<li class="' + (x[1] ? '' : 'int') + '">' + esc(x[0]) + '</li>'; }).join('');
    $('confirmBox').hidden = !!g.lock || !g.ask.length; $('confirmList').innerHTML = g.ask.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join(''); $('confirm').onchange = function () { confirmed = $('confirm').checked ? sig : ''; run(); };
    $('qBadge').textContent = g.lock ? (facts.bad ? 'Defaulted' : facts.listed === false ? 'Internal use only' : 'Not ready to share') : !ok ? 'Check before sharing' : q.source === 'im' && !q.rounded ? (g.odd ? 'Published cashflows, as confirmed' : 'Exact published cashflows') : g.ask.length ? 'Checked by RM' : 'Ready to share'; $('qBadge').className = ok ? 'ok' : '';
    if (ok) { S = { q: q, m: m, link: '' }; share(true); prepareLink(S, t, sig); } ir(t);
  }
  // The link is made as soon as the quotation is ready: some phones refuse a copy that comes after a wait.
  // It is offered only when the client's page, which has only the daily files, would show the same thing.
  function prepareLink(now, t, sig) {
    var why = '', p, key = sig + [q.yield, q.qty, q.settle, now.m.on].join(), z = null;
    try { p = V.clean(JSON.parse(JSON.stringify(V.pack(now, t, deal())))); z = V.linkProblem(p, data, today()); why = z ? z.why : !facts.desk && E.kindOf(t.isin) === 'corp' && (choices().length || undated()) ? 'its call or put date is not in the bond files' : !facts.desk && asked.failed.indexOf('redemptions') >= 0 ? 'NSDL did not answer on call and put options' : ''; if (!why) { var x = V.fromLink(p, data), g = function (r) { return (N.ratingOf(r).grades || []).slice().sort().join(); }; if (g(x.m.rating) !== g(now.m.rating) || (now.m.rating === 'Unrated') !== (x.m.rating === 'Unrated')) why = 'today\'s rating is not in the bond files yet'; else if ((now.m.cond || '') !== (x.m.cond || '')) why = 'the condition on its coupon is not in the bond files yet'; } } catch (e) { why = 'its terms could not be packed into a link'; }
    $('link').disabled = !!why; $('linkNote').textContent = why ? 'No client link for this quotation: ' + why + '. Send the PDF or Excel instead.' : ''; if (why) return;
    if (lastEnc.key === key) { now.link = lastEnc.link; return; } V.encode(p).then(function (e) { now.link = location.href.split('#')[0].split('?')[0].replace(/[^\/]*$/, '') + 'quote.html#q=' + e; lastEnc = { key: key, link: now.link }; });
  }
  function soon() { clearTimeout(timer); timer = setTimeout(run, 250); }
  function leapGap(t) { // largest change in any payment across the leap-year methods seen in real IMs
    if (q.source === 'im' || q.terms.kind !== 'corp' || (src.conv && src.conv.cls !== 'chk') || !q.terms.freq) return 0; var worst = 0, d = deal(); d.qty = q.qty; d.mode = 'yield'; d.value = q.yield * 100;
    try { ['PERIOD', 'START', 'CAL'].forEach(function (c) { E.quote(Object.assign({}, t, { conv: c }), d, (data.holidays || {}).dates).rows.forEach(function (o, i) { worst = Math.max(worst, Math.abs(o.interest - q.rows[i].interest)); }); }); } catch (e) { return 0; } return worst;
  }
  function match() {
    var out = $('matchOut'); out.textContent = ''; if (!$('t_im').value.trim()) return null; var t; try { t = terms(); } catch (e) { return null; }
    var m = E.matchConvention(t, t.imRows, (data.holidays || {}).dates), n = t.imRows.length + ' payments read' + (t.scale > 1 ? ', converted from ' + inr(t.scale, 0) + ' bonds to one bond' : '') + '. '; if (!m.length) { out.textContent = n; return null; }
    var plain = E.tableRounding(t, t.imRows, (data.holidays || {}).dates);
    out.textContent = n + (plain && plain.unit > 0.01 ? 'It rounds interest to ' + (plain.unit === 1 ? 'whole rupees' : '10 paise') + ', so the exact interest is used.' : m[0].worst <= 0.02 ? 'Matches the calculator to the paisa on: ' + E.CONVENTIONS[m[0].conv] + '.' : m[0].worst === Infinity ? 'Its dates differ from the interest dates above, so the table is used as it is.' : 'No day count reproduces it exactly (closest differs by ₹' + inr(m[0].worst) + ' a bond), so the table is used as it is.'); return m[0];
  }

  // ---------- internal revenue: never passed to any client output ----------
  function ir(t) {
    var box = $('irOut'), byPrice = $('buyMode').value === 'price', raw; $('irCopy').hidden = true; $('buyLbl').textContent = byPrice ? 'Your buy price per ₹100' : 'Your buy yield (%)'; $('buyVal').placeholder = byPrice ? '97.5000' : '11.00'; if (!q || !IR || !IR.SHOW) return;
    if (!$('buyVal').value.trim()) { box.innerHTML = '<p>Enter the rate at which you get the bond. The client\'s rate is the one entered at the top.</p>'; return; }
    try { raw = number('buyVal', 'Buy rate'); rev = IR.revenue(t || terms(), deal(), q, { mode: byPrice ? 'price' : 'yield', value: raw }, (data.holidays || {}).dates); } catch (e) { rev = null; box.innerHTML = '<p class="err">' + esc(e.user ? e.message : 'IR could not be calculated.') + '</p>'; return; }
    var loss = rev.ir < 0, gap = Math.abs(rev.spread * 100).toFixed(2) + '%';
    box.innerHTML = '<div class="irBig' + (loss ? ' loss' : '') + '"><span>' + (loss ? 'Loss on this deal' : 'IR on this deal') + '</span><strong>' + money(rev.ir) + '</strong></div><dl>' + irRows().map(function (x) { return '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') + '</dl><p>' + (loss ? 'You are selling at a higher yield than you buy, so the price you get is lower than the price you pay.' : rev.ir === 0 ? 'Both rates are the same, so there is no IR.' : 'A yield gap of ' + gap + ' is not ' + gap + ' of the amount. On this bond it is worth ' + pct(rev.ofFace, 2) + ' of face value, because the gap applies over the remaining life of the bond.') + ' Before stamp duty, tax and other costs, with both legs settling on the same day.</p>'; $('irCopy').hidden = false;
  }
  function irRows() { return [['You buy at', pct(rev.buy.yield) + ', price ' + rev.buy.clean.toFixed(4)], ['Client buys at', pct(q.yield) + ', price ' + q.clean.toFixed(4)], ['Yield gap', (rev.spread * 100).toFixed(2) + '%'], ['Price gap per ₹100', rev.per100.toFixed(4)], ['You pay', money(rev.buy.consideration)], ['Client pays', money(q.consideration)], ['IR per bond', money(rev.perBond)], ['IR on face value', pct(rev.ofFace, 2)]]; }
  function irNote() { run(); if (!rev) return; V.copy('INTERNAL: NOT FOR CLIENTS\n' + [q.terms.issuer, q.terms.isin].filter(Boolean).join(', ') + '\nSettlement: ' + E.fmt(q.settle) + '\nBonds: ' + inr(q.qty, 0) + ' (face value ₹' + inr(q.faceTotal, 0) + ')\n' + irRows().map(function (x) { return x.join(': '); }).join('\n') + '\nIR on this deal: ' + money(rev.ir) + ' (before stamp duty, tax and other costs)', null, 'IR note copied. Internal use only.'); }

  // ---------- terms from an IM, or from the NSDL page ----------
  // Fills only empty or unconfirmed fields. A value that differs from an official one is reported, not swapped in.
  function apply(k, v, text) {
    var cur = valueOf(k), strong = src[k] && src[k].cls !== 'chk'; if (['coupon', 'face', 'maturity', 'freq'].indexOf(k) >= 0) offer(k, v, cap(text)); if (cur && strong) return;
    $('t_' + k).value = v; src[k] = { text: cap(text) + ', please check', cls: 'chk' };
  }
  // A table is put aside when a term under it is changed, and comes back if the change is undone.
  function noteTable() { if ($('t_im').value.trim()) kept2 = { v: $('t_im').value, src: src.im, asks: tbAsks, at: TABLE.map(valueOf) }; }
  function dropTable(why, undo) { if (!undo) kept2 = null; if (!$('t_im').value.trim()) return; $('t_im').value = ''; delete src.im; tbAsks = []; toast(why); }
  function forIsin(id) { if (isin() === id && lastIsin === id) return Promise.resolve(true); if (isin()) return Promise.resolve(false); var kept = !owner && !busy ? stash() : null; $('isin').value = lastIsin = id; im(); return lookup(id).then(function (ok) { if (ok && kept && !refused) unstash(kept); return ok; }); } // the normal lookup always comes first, so its locks apply
  var pdfjs = null;
  function getPdf() { return pdfjs || (pdfjs = import(new URL('vendor/pdf.min.mjs', location.href).href).then(function (l) { l.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', location.href).href; return l; }).catch(function () { pdfjs = null; throw stop('The PDF reader could not be loaded. Check the internet connection and choose the file again.'); })); }
  function readIm(buf) {
    var my = seq, out = $('imOut'), gone = function () { return my !== seq; }; out.textContent = 'Reading the PDF...';
    return getPdf().then(function (l) { return l.getDocument({ data: buf, isEvalSupported: false }).promise; }).then(async function (doc) {
      var pages = []; for (var i = 1; i <= doc.numPages; i++) { if (gone()) return; var pg = await doc.getPage(i), tc = await pg.getTextContent(); pages.push(IM.lines(tc.items)); pg.cleanup(); if (i % 20 === 0) out.textContent = 'Reading page ' + i + ' of ' + doc.numPages + '...'; }
      if (gone()) return; var id = isin(), x = IM.read(pages, E.isinValid(id) ? id : null); if (x.textChars < 400) { out.innerHTML = '<p class="err">This PDF is a scan with no readable text. Type the terms and the cashflow table from it.</p>'; return; }
      if (!id && x.isins.length === 1) { if (!(await forIsin(x.isins[0]))) return; id = x.isins[0]; if (refused) return; }
      dropTable('The earlier IM cashflow table was removed.'); Object.keys(src).forEach(function (k) { if (src[k].im) { delete src[k]; if ($('t_' + k)) $('t_' + k).value = orig[k] ? orig[k].v : ''; if (orig[k] && orig[k].src) src[k] = orig[k].src; } }); Object.keys(offers).forEach(function (k) { offers[k] = offers[k].filter(function (o) { return !/^The IM, /.test(o.by); }); }); imNotes = []; extra.imVariable = extra.imParts = false; // only what an earlier IM added. What NSDL shows is in facts, and stays
      var items = Object.keys(x.fields).map(function (k) { var f = x.fields[k], before = src[k]; if (k === 'recordDays') { $('t_recordDays').value = f.v; src[k] = { text: '', cls: 'chk', im: 1 }; } else { apply(k, f.v, 'the IM, page ' + f.page); if (src[k] !== before) src[k].im = 1; } return '<li>' + esc(label(k)) + ': ' + esc(show(k, f.v)) + ', page ' + f.page + '</li>'; });
      var conf = Object.keys(x.conflicts).map(function (k) { return label(k) + ': ' + x.conflicts[k].map(function (c) { return show(k, c.v) + ' (page ' + c.page + ')'; }).join(' or '); });
      if (x.flags.variable) { extra.imVariable = true; imNotes.push('The coupon entered is the current rate. The IM describes a floating or benchmark-linked coupon.'); } if (x.flags.instalments) extra.imParts = true; pdfIds = x.isins; if (!x.hasIsin) imNotes.push(notInPdf(id)); if (conf.length) imNotes.push('The terms are those of the right series. The IM shows more than one value for ' + Object.keys(x.conflicts).map(function (k) { return label(k).toLowerCase(); }).join(', ') + '.');
      var P = E.parseDate, tb = null, v = { allot: P(valueOf('allot')), maturity: P(valueOf('maturity')), face: N.num(valueOf('face')), coupon: N.num(valueOf('coupon')), freq: +valueOf('freq') || 0, redemption: 100, anchor: src.anchor && src.anchor.cls === 'chk' ? null : P(valueOf('anchor')), holidays: (data.holidays || {}).dates, steps: [] }, got = v.allot && v.maturity && v.face && v.coupon != null;
      if (got && !valueOf('freq')) [12, 4, 2, 1].some(function (f) { var s = IM.table(x, Object.assign({}, v, { freq: f })); if (s && !s.problems.length) { tb = s; var g = s.rows.length > 1 ? P(s.rows[1].date) - P(s.rows[0].date) : 0; if (Math.abs(g - 365 / f) < 8) { v.freq = f; $('t_freq').value = f; src.freq = { text: 'From the gaps in the IM cashflow table, please check', cls: 'chk', im: 1 }; return true; } tb = null; } return false; }); else if (got) tb = IM.table(x, v);
      if (tb && !tb.problems.length) { tbAsks = tableAsks(tb); $('t_im').value = IM.text(tb.rows); src.im = { text: 'Read from page ' + tb.page + ', please check', cls: 'chk', im: 1 }; if (!valueOf('anchor') || (src.anchor && src.anchor.cls === 'chk')) { $('t_anchor').value = tb.rows[0].date; src.anchor = { text: 'IM cashflow table, page ' + tb.page, cls: 'chk', im: 1 }; } var b = match(); if (b && b.worst <= 0.02 && !(src.conv && src.conv.cls === 'good')) { $('t_conv').value = b.conv; src.conv = { text: 'Matched to the IM cashflow table', cls: '', im: 1 }; } }
      out.innerHTML = (x.hasIsin ? '' : '<p class="err">This PDF does not mention ' + esc(id) + '. New-issue documents often leave the ISIN out; make sure it is the right series.</p>') + (conf.length ? '<p class="err">The IM shows more than one value for some terms. Enter these yourself: ' + esc(conf.join('; ')) + '.</p>' : '') + (items.length ? '<ul>' + items.join('') + '</ul>' : '<p class="err">No terms could be read. Fill them in by hand.</p>') + '<p>' + (tb && !tb.problems.length ? tb.rows.length + ' payments read from the cashflow table on page ' + tb.page + (tb.scale > 1 ? ', converted from ' + inr(tb.scale, 0) + ' bonds to one bond' : '') + '.' : tb ? 'A cashflow table on page ' + tb.page + ' could not be read with certainty (' + esc(tb.problems[0]) + ') Paste it below, or amounts are calculated from the terms.' : 'No cashflow table was read, so amounts are calculated from the terms.') + '</p>';
      confirmed = ''; tags(); run();
    }).catch(function (e) { if (gone()) return; if (!e.user) console.error(e); out.innerHTML = '<p class="err">' + esc(e.user ? e.message : 'This file could not be read as a PDF.') + '</p>'; });
  }
  async function readNsdl() {
    var t = $('nsdlText').value, out = $('nsdlOut'); if (!t.trim()) { out.textContent = ''; return; } var o = N.parseNsdl(t), my; if (!o.isin || !T.some(function (k) { return o[k] != null; })) { out.textContent = 'No bond was found in this text. Copy the whole NSDL page, including the ISIN.'; return; }
    if (!E.isinValid(o.isin) || (isin() && o.isin !== isin())) { out.textContent = 'This page is for ' + o.isin + ', not ' + (isin() || 'a valid ISIN') + '.'; return; } if (!(await forIsin(o.isin)) || refused) return; $('nsdlText').value = t;
    if (o.cvt) { refused = 'This is a convertible debenture. It turns into shares, so it has no fixed cashflow to price.'; run(); return; } dropTable('The IM cashflow table was removed, because terms were pasted from NSDL.');
    var ks = T.filter(function (k) { return o[k] != null && !(o.perpetual && k === 'maturity'); }); ks.forEach(function (k) { apply(k, o[k], 'the NSDL page you pasted'); }); if (valueOf('maturity') && !valueOf('anchor') && +valueOf('freq') > 0) { $('t_anchor').value = valueOf('maturity'); src.anchor = { text: 'Taken from maturity date, please check', cls: 'chk' }; }
    if (o.variable) extra.variable = true; if (o.stepped) extra.stepped = true; if (o.rated === false) extra.unrated = true; if (o.perpetual) { extra.perpetual = true; $('toCall').checked = $('toCall').disabled = true; $('more').open = true; } // a paste may add a caution, never remove one
    confirmed = ''; tags(); out.textContent = 'Read from NSDL: ' + ks.map(function (k) { return label(k).toLowerCase(); }).join(', ') + '.'; run();
  }

  // ---------- client outputs ----------
  function exporting() { run(); if (!S) toast('This quotation is not ready to share. See the points above.'); return S; }
  function copyLink() { var x = exporting(); if (!x) return; if (x.link) V.copy(x.link, null, 'Client link copied. It opens a page with this quotation only.'); else toast($('linkNote').textContent || 'The link is being made. Press again in a moment.'); }

  // ---------- bond list and name search ----------
  var sug = [], at = -1, shown = 50;
  function closeSug() { $('sug').hidden = true; $('isin').setAttribute('aria-expanded', 'false'); $('isin').removeAttribute('aria-activedescendant'); sug = []; at = -1; }
  function suggest() {
    var t = $('isin').value.trim(); if (t.length < 2 || isin() || document.activeElement !== $('isin')) return closeSug(); var all = B.search(list, t); sug = all.slice(0, 8); at = -1;
    $('sug').innerHTML = sug.length ? sug.map(function (b, i) { return '<li role="option" id="sug' + i + '" data-i="' + i + '" aria-selected="false"><b>' + esc(b.name) + '</b><span>' + esc([b.coupon ? b.coupon + '%' : b.coupon === 0 ? 'Zero coupon' : b.rates ? b.rates.join('% or ') + '%' : 'Coupon not in the files', b.perpetual ? 'Perpetual' : E.fmt(b.maturity), b.isin, b.note].filter(Boolean).join(', ')) + '</span></li>'; }).join('') + (all.length > 8 ? '<li class="more" role="presentation">' + inr(all.length - 8, 0) + ' more. Type the coupon or year, or browse the list.</li>' : '') : '<li class="more" role="presentation">No bond by this name. Enter the 12-character ISIN instead.</li>'; $('sug').hidden = false; $('isin').setAttribute('aria-expanded', 'true'); $('isin').removeAttribute('aria-activedescendant');
  }
  function move(d) { if (!sug.length) return; at = (at + d + sug.length) % sug.length; Array.prototype.forEach.call($('sug').querySelectorAll('[role=option]'), function (e, i) { e.setAttribute('aria-selected', String(i === at)); if (i === at) e.scrollIntoView({ block: 'nearest' }); }); $('isin').setAttribute('aria-activedescendant', 'sug' + at); }
  function pick(id) { closeSug(); $('isin').value = id; if ($('finder').open) $('finder').close(); isinChanged().then(function () { if (!$('value').value) $('value').focus(); }); }
  function listRows() {
    var r = B.search(list, $('fq').value, { kind: $('fk').value, show: $('fw').value, span: $('fs').value, sort: $('fo').value }), c = r.filter(function (b) { return b.kind === 'corp'; }).length;
    $('fCount').textContent = inr(r.length, 0) + (r.length === list.length ? '' : ' of ' + inr(list.length, 0)) + (list.length === 1 ? ' bond: ' : ' bonds: ') + inr(c, 0) + ' corporate, ' + inr(r.length - c, 0) + ' government.' + ((data.bonds || {}).seed ? ' This is a sample until the daily refresh has run.' : '') + (data.lost.length ? ' Some data files could not be loaded; reload the page.' : '');
    $('fRows').innerHTML = r.slice(0, shown).map(function (b) { return '<tr><td><button type="button" class="link" data-isin="' + b.isin + '">' + esc(b.name) + '</button><small>' + b.isin + (b.note ? ', ' + esc(b.note) : '') + '</small></td><td class="r">' + (b.coupon == null ? (b.rates ? b.rates.join('% or ') + '%' : '-') : b.coupon ? b.coupon + '%' : 'Zero') + '</td><td>' + (b.perpetual ? 'Perpetual' : E.fmt(b.maturity)) + '</td><td class="r opt">' + (b.perpetual ? '-' : b.years.toFixed(1)) + '</td><td class="opt">' + (b.freq == null ? 'See IM' : cap(FREQ[b.freq])) + '</td><td class="r opt">' + (b.face ? inr(b.face, 0) : '-') + '</td><td class="opt wrapc">' + esc(b.rating || (b.rated === false ? 'Unrated' : '-')) + '</td><td class="r opt">' + (b.ltp ? inr(b.ltp) : '-') + '</td></tr>'; }).join(''); $('fMore').hidden = r.length <= shown; $('fNone').hidden = !!r.length;
  }

  // ---------- events ----------
  function labels() { $('valueLbl').textContent = $('priceMode').checked ? 'Clean price per ₹100' : 'Expected yield (%)'; $('value').placeholder = $('priceMode').checked ? '99.5000' : '9.25'; $('qtyLbl').textContent = $('amountMode').checked ? 'Amount to invest (₹)' : 'Number of bonds'; }
  function im() { var i = isin(); $('nsdlLink').href = i ? 'https://www.indiabondinfo.nsdl.com/CBDServices/#/instrumentDetails/' + i : 'https://www.indiabondinfo.nsdl.com/'; $('findIm').href = 'https://www.google.com/search?q=' + encodeURIComponent('"' + (i || 'ISIN') + '" (site:bond.bseindia.com OR site:nse-ebp.com OR site:nsearchives.nseindia.com)'); }
  function isinChanged(again) { // any change of ISIN wipes the old bond first
    var i = isin(); im(); if (i && i === lastIsin && !again) { $('isin').value = i; closeSug(); return Promise.resolve(); }
    var kept = !owner && !busy && i && E.isinValid(i) ? stash() : null; // terms entered before the ISIN are laid over the lookup, not lost. They cannot change facts
    if (again) kept = stash();
    if (lastIsin || busy || owner) { lastIsin = ''; seq++; busy = ''; reset(); } if (!i) { msg(''); run(); return ready.then(suggest); } $('isin').value = i; closeSug();
    if (!E.isinValid(i)) { seq++; msg('This ISIN has a typing error: its check digit does not match.'); run(); return Promise.resolve(); } lastIsin = i; return lookup(i).then(function (ok) { if (ok && kept && !refused) unstash(kept); return ok; });
  }
  // After a failed or partial answer, Get cashflow and the Look up again button ask NSDL once more. What the RM typed is kept.
  function needsLook() { return !busy && !!lastIsin && isin() === lastIsin && asked.failed.length > 0 && liveOn(); }
  function lookAgain() { return isinChanged(true); }
  function notInPdf(id) { return 'The PDF is for this bond. It does not mention ' + (id || 'an ISIN') + '.'; }
  function stash() { var o = { v: {}, notes: imNotes.slice(), extra: Object.assign({}, extra), top: $('value').value, pdf: pdfIds, asks: tbAsks, im: {}, n: 0 }; T.concat(['rating', 'callDate', 'callPrice', 'firstIP', 'redemption', 'recordDays', 'amort', 'steps', 'im', 'conv']).forEach(function (k) { if (src[k] && src[k] !== (orig[k] || {}).src && valueOf(k)) { o.v[k] = valueOf(k); if (src[k].im) o.im[k] = 1; o.n++; } }); return o.n || o.notes.length || Object.keys(o.extra).length ? o : null; }
  function unstash(o) { ['im', 'amort', 'steps', 'conv', 'redemption', 'recordDays', 'rating', 'callDate', 'callPrice', 'firstIP'].concat(T).forEach(function (k) { if (o.v[k] == null) return; var was = src[k]; if (T.indexOf(k) >= 0) apply(k, o.v[k], o.im[k] ? 'the IM, loaded before the ISIN' : 'the terms you entered'); else if (!(src[k] && src[k].cls === 'good')) { $('t_' + k).value = o.v[k]; src[k] = { text: o.im[k] ? 'The IM, loaded before the ISIN' : 'Entered by you', cls: 'chk' }; } if (o.im[k] && src[k] !== was) src[k].im = 1; }); o.notes.forEach(function (n) { if (imNotes.indexOf(n) < 0) imNotes.push(n); }); tbAsks = tbAsks.concat(o.asks); pdfIds = o.pdf; if (pdfIds && pdfIds.indexOf(isin()) < 0) imNotes.push(notInPdf(isin())); Object.assign(extra, o.extra); if (!$('value').value) $('value').value = o.top; if (isPerp()) $('toCall').checked = $('toCall').disabled = true; tags(); run(); }
  function edited(k) { // a term changed by hand must be confirmed, unless it is back to its official value
    var o = orig[k], v = valueOf(k), back = o && (v === o.v || (v !== '' && same(v, o.v))); if (back) { if (o.src) src[k] = o.src; else delete src[k]; } else if (v || (o && o.src)) src[k] = { text: 'Entered by you' + (o && o.src && o.v && ['coupon', 'freq', 'face', 'maturity', 'anchor', 'allot'].indexOf(k) >= 0 ? '. ' + o.src.text + ' shows ' + show(k, o.v) : ''), cls: 'chk' }; else delete src[k];
    if (TABLE.indexOf(k) >= 0) { var all = TABLE.every(function (n) { return !orig[n] || valueOf(n) === orig[n].v || same(valueOf(n), orig[n].v); }); if (all && orig.im && orig.im.v && !valueOf('im')) { $('t_im').value = orig.im.v; src.im = orig.im.src; } else if (!back) dropTable('The IM cashflow table was removed, because you changed the ' + label(k).toLowerCase() + '. It comes back if you undo the change; otherwise paste it again if it still applies.', true); if (!valueOf('im') && kept2 && TABLE.every(function (n, i) { var a = valueOf(n), b = kept2.at[i]; return a === b || same(a, b); })) { $('t_im').value = kept2.v; if (kept2.src) src.im = kept2.src; tbAsks = kept2.asks; } } if (k === 'im') { if (v) noteTable(); else kept2 = null; }
    confirmed = ''; tags(); soon();
  }
  $('t_conv').innerHTML = Object.keys(E.CONVENTIONS).map(function (k) { return '<option value="' + k + '">' + esc(E.CONVENTIONS[k]) + '</option>'; }).join(''); $('disc').textContent = C.disclaimer;
  V.buttons(exporting);
  document.body.classList.add('noshare'); $('isin').addEventListener('input', function () { isinChanged(); }); $('again').addEventListener('click', lookAgain);
  $('ratesPick').addEventListener('click', function (e) { var b = e.target.closest('[data-rate]'); if (!b) return; $('t_coupon').value = b.dataset.rate; src.coupon = { text: 'Chosen by you for this client', cls: 'chk', picked: 1 }; confirmed = ''; tags(); run(); });
  $('earlyPick').addEventListener('click', function (e) { var b = e.target.closest('[data-opt]'); if (b) chooseEnd(b.dataset.opt); });
  $('lastPick').addEventListener('click', function (e) { var b = e.target.closest('[data-basis]'); if (!b) return; $('basis').value = b.dataset.basis; confirmed = ''; run(); });
  $('ticket').addEventListener('submit', function (e) {
    e.preventDefault(); if (sug.length && (at >= 0 || sug.length === 1)) return pick(sug[Math.max(at, 0)].isin); var t = $('isin').value.replace(/\s/g, ''); if (t && !isin()) { msg(/^IN[EF0-9][A-Z0-9]*\d/i.test(t) ? 'An ISIN has 12 characters. This one has ' + t.length + '.' : 'Choose a bond from the list, or enter its ISIN.'); return; } ready.then(function () { return needsLook() ? lookAgain() : isinChanged(); }).then(function () { if (!busy) run(); });
  });
  $('isin').addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (sug.length) { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); } } else if (e.key === 'Escape') closeSug(); }); $('sug').addEventListener('mousedown', function (e) { e.preventDefault(); }); $('sug').addEventListener('click', function (e) { var l = e.target.closest('[data-i]'); if (l) pick(sug[+l.dataset.i].isin); }); $('isin').addEventListener('blur', function () { setTimeout(closeSug, 150); });
  ['value', 'settle', 'qty', 'basis', 'adjust', 'stamp', 'rounding', 'toCall'].forEach(function (k) { $(k).addEventListener('input', soon); }); T.concat(X).forEach(function (k) { $('t_' + k).addEventListener('input', function () { edited(k); }); });
  ['priceMode', 'amountMode'].forEach(function (k) { $(k).addEventListener('change', function () { var old = q; labels(); if (k === 'priceMode') $('value').value = !old ? '' : $('priceMode').checked ? old.clean.toFixed(4) : (old.yield * 100).toFixed(4); else $('qty').value = old ? ($('amountMode').checked ? Math.ceil(old.payable) : old.qty) : ''; run(); }); });
  document.querySelector('[data-try]').addEventListener('click', function (e) { if (!$('value').value) $('value').value = '9.00'; pick(e.target.dataset.try); });
  $('imFile').addEventListener('change', function (e) { var f = e.target.files[0]; if (f) f.arrayBuffer().then(readIm); }); ['dragover', 'dragleave', 'drop'].forEach(function (n) { $('drop').addEventListener(n, function (e) { e.preventDefault(); $('drop').classList.toggle('on', n === 'dragover'); if (n === 'drop' && e.dataTransfer.files[0]) e.dataTransfer.files[0].arrayBuffer().then(readIm); }); });
  $('nsdlText').addEventListener('input', readNsdl); 
  $('link').addEventListener('click', copyLink); $('irCopy').addEventListener('click', irNote); ['buyVal', 'buyMode'].forEach(function (k) { $(k).addEventListener('input', function (e) { if (k === 'buyMode') $('buyVal').value = rev ? (e.target.value === 'price' ? rev.buy.clean.toFixed(4) : (rev.buy.yield * 100).toFixed(4)) : ''; rev = null; ir(); }); });
  $('browse').addEventListener('click', function () { if (!data.nsdlMap) msg('The bond list is loading. It will open in a moment.'); ready.then(function () { if (/^The bond list is loading/.test($('isinMsg').textContent)) msg(''); shown = 50; listRows(); if (!$('finder').open) $('finder').showModal(); $('fq').focus(); }); }); ['fq', 'fk', 'fw', 'fs', 'fo'].forEach(function (k) { $(k).addEventListener('input', function () { shown = 50; listRows(); }); }); $('fMore').addEventListener('click', function () { shown += 50; listRows(); }); $('fClose').addEventListener('click', function () { $('finder').close(); }); $('fRows').addEventListener('click', function (e) { var b = e.target.closest('[data-isin]'); if (b) pick(b.dataset.isin); });
  $('saveTerms').addEventListener('click', function () {
    run(); if (!q || !isin() || (!S && !$('confirmBox').hidden)) { msg(!isin() ? 'Enter a valid ISIN first.' : !q ? 'Complete the bond terms first.' : 'Tick the confirmation before saving, so that only checked terms are kept.'); return; }
    try { var o = {}, t = terms(); T.concat(['rating', 'conv', 'recordDays', 'redemption', 'callDate', 'callPrice', 'firstIP', 'eom', 'stopOnPay', 'amort', 'steps']).forEach(function (k) { if (src[k] && t[k] !== '' && !(facts.perpetual && k === 'maturity')) o[k] = k === 'rating' ? valueOf(k) : t[k]; }); if (t.imRows.length) o.imRows = t.imRows; localStorage.setItem('bond2:' + isin(), JSON.stringify({ on: E.fmt(today()), t: o })); msg('Terms saved on this device for ' + isin() + '. They are used for 30 days, and you check them again for each quotation.'); } catch (e) { msg('This browser does not allow saving.'); }
  });
  $('startAgain').addEventListener('click', function () { seq++; busy = ''; lastIsin = ''; $('isin').value = ''; $('value').value = ''; reset(); msg(''); run(); $('isin').focus(); });
  $('clearTerms').addEventListener('click', function () {
    var i = isin(), has = false; try { has = !!localStorage.getItem('bond2:' + i); } catch (e) { /* storage blocked */ } if (!i || !has) { msg(i ? 'No terms are saved on this device for ' + i + '.' : 'Enter an ISIN first.'); return; }
    if (!confirm('Delete the terms saved on this device for ' + i + '? This cannot be undone.')) return; try { localStorage.removeItem('bond2:' + i); } catch (e) { /* storage blocked */ } lookAgain().then(function () { msg('The saved terms for ' + i + ' were deleted.'); });
  });
  addEventListener('beforeprint', run);
  im(); labels(); run(); ready.then(function () { var i = new URLSearchParams(location.search).get('isin'); if (i) { $('isin').value = i.slice(0, 40); isinChanged(); } });
  window.bondReady = true; // index.html shows a message if this line is never reached
})();
