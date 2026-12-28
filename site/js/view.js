/* What a client can receive or open: the quotation on screen, Excel, copied table, shared text, PDF and client link.
   Shared by index.html (the RM's calculator) and quote.html (the client's page). Nothing internal belongs in this file.
   A quotation is { q, m }: q is the engine's result, m the facts about the bond that go with the numbers. */
(function (root, factory) { var node = typeof module === 'object' && module.exports, api = node ? factory(require('./engine.js'), require('./readers.js'), require('./list.js'), globalThis) : factory(root.BondEngine, root.BondRecords, root.BondFinder, root); if (node) module.exports = api; else root.BondView = api; })(typeof self !== 'undefined' ? self : this, function (E, N, B, W) {
  'use strict';
  var FREQ = { 0: 'at maturity', 1: 'yearly', 2: 'half-yearly', 4: 'quarterly', 12: 'monthly' }, C = W.BOND_CONFIG || {};
  var LIMIT = { yieldLow: 3, yieldHigh: 20, askDays: C.askAfterDays || 5, lockDays: C.lockAfterDays || 15 };
  var $ = function (id) { return W.document.getElementById(id); };

  // ---------- small helpers ----------
  function esc(s) { return String(s).replace(/[&<>"'`]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function inr(x, d) { d = d == null ? 2 : d; return Number(x).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function money(x, d) { return (x < 0 ? '-₹' : '₹') + inr(Math.abs(x), d); }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 4 : d) + '%'; }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function today() { var p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; }); return E.ser(+p.year, +p.month, +p.day); }
  function toast(t) { $('toast').textContent = t; clearTimeout(toast.t); toast.t = setTimeout(function () { $('toast').textContent = ''; }, 6000); }
  function hidden(sel, v) { W.document.querySelectorAll(sel).forEach(function (x) { x.hidden = v; }); }

  // ---------- data files ----------
  function load(name) {
    var ac = new AbortController(), id = setTimeout(function () { ac.abort(); }, name === 'nsdl' ? 40000 : 20000);
    return W.fetch('data/' + name + '.json', { cache: 'no-cache', signal: ac.signal }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).catch(function () { return { missing: true }; }).finally(function () { clearTimeout(id); });
  }
  function loadAll(names) { var data = {}; return Promise.all(names.map(function (n) { return load(n).then(function (d) { data[n] = d || {}; }); })).then(function () { data.nsdlMap = N.unpack(data.nsdl || {}); data.bad = {}; ((data.defaults || {}).isins || []).forEach(function (x) { data.bad[x] = 1; }); return data; }); }
  // How old are the two files that show defaults? Each source is judged by its own date, not by the day on which it was fetched.
  // The default list has no fixed timetable, so its age counts from the day we last saw that NSDL has no newer one. A list that is itself over
  // 45 days old is asked about all the same. Every corporate bond's default status is also looked up live before it can be shared.
  function age(data, now) {
    return [['NSDL default list', data.defaults], ['NSDL bond file', data.nsdl]].map(function (x) { var f = x[1] || {}, d = E.parseDate(String(f.asOf || '').slice(0, 10)), seen = E.parseDate(String(f.checked || f.asOf || '').slice(0, 10)); return { name: x[0], on: d, days: d == null || seen == null ? Infinity : now - d > 45 ? Math.max(now - seen, LIMIT.askDays + 1) : now - seen }; }).sort(function (a, b) { return b.days - a.days; });
  }
  function factsOf(id, data, live) { return B.facts(id, { desk: (data['desk-terms'] || {})[id], nse: ((data.bonds || {}).bonds || {})[id], nsdl: data.nsdlMap[id], live: live, bad: data.bad[id], parts: (((data.payouts || {}).parts) || {})[id] }); }

  // ---------- words ----------
  function couponText(t, m) { var s = +t.freq || +t.coupon ? +t.coupon + '% ' + (+t.freq ? FREQ[t.freq] : 'paid at maturity') : 'Zero coupon'; if (m.variable) s += ', floating: current rate'; (t.steps || []).forEach(function (x) { s += ', ' + x.rate + '% from ' + E.fmt(x.from); }); return s; }
  function repaid(q) { var a = q.terms.amort || [], n = q.rows.filter(function (r) { return r.principal; }).length; return a.length ? a.map(function (x) { return +x.pct.toFixed(4) + '% on ' + E.fmt(x.date); }).join(', ') : n > 1 ? 'In ' + n + ' parts, as in the table' : ''; }
  function yieldName(q) { return (q.toCall ? 'yield to ' + q.option : 'yield') + ({ periodic: ', nominal', simple: ', simple', annual: ', annualised', compound: ', annualised' })[q.yieldBasis]; }
  function lastYear(q) { return q.yieldBasis === 'simple' && q.terms.kind === 'corp' && q.terms.freq === 1 && !q.toCall; }
  function lines(q, m) {
    var t = q.terms, o = [['Issuer', t.issuer || '-'], ['ISIN', t.isin || '-'], ['Coupon', couponText(t, m)]]; if (m.cond) o.push(['Coupon condition', m.cond]); o.push(['Maturity', m.perpetual ? 'Perpetual' : E.fmt(t.maturity)]); if (q.toCall) o.push(['Priced to ' + q.option + ' on', E.fmt(q.lastDate)]); if (m.early) o.push(['Early repayment', m.early]);
    if (repaid(q)) o.push(['Part-redemptions', repaid(q)]); if (m.rating) o.push(['Rating', m.rating]); if (m.listing) o.push(['Listing', m.listing]);
    return o.concat([['Quote date', E.fmt(m.on)], ['Settlement', E.fmt(q.settle)], ['Bonds', inr(q.qty, 0) + ' (face value ₹' + inr(q.faceTotal, 0) + ')'], [cap(yieldName(q)), pct(q.yield)], ['Clean price', '₹' + q.clean.toFixed(4) + ' per ₹100'], ['Accrued interest', money(q.accruedAmt)], ['Total payable', money(q.payable)]]);
  }
  function notes(q, m) {
    var n = [q.source === 'im' && q.rounded ? 'Interest dates are taken from the bond\'s published cashflow table (IM or NSDL). The table rounds interest to ' + (q.rounded === 1 ? 'whole rupees' : '10 paise') + ', so the exact interest is used.' : q.source === 'im' ? 'Interest amounts are taken from the bond\'s published cashflow table (IM or NSDL).' : q.terms.freq ? 'Interest is calculated on ' + E.CONVENTIONS[q.terms.conv] + '.' : 'All interest is included in the amount paid at maturity.'];
    n.push('Price and yield use the due dates (SEBI rule for RFQ trades). The XIRR on payment dates is shown for information.');
    if (q.toCall && !m.perpetual) n.push('Priced to the ' + q.option + ' date, ' + E.fmt(q.lastDate) + ', not to maturity. ' + (q.option === 'put' ? 'The investor has to ask for repayment, within the notice period in the offer document.' : 'If the bond is not repaid then, the yield will be different.')); else if (m.early && !q.toCall) n.push('This bond can be repaid before maturity. The yield shown is to maturity.');
    if (lastYear(q)) n.push('One yearly payment is left, due within a year, so the yield is simple interest, as the market quotes it.');
    if (q.cleanOnFace != null) n.push('Part of the principal has been repaid. The clean price is per ₹100 of the principal still outstanding; per ₹100 of original face value it is ' + q.cleanOnFace.toFixed(4) + '.');
    if (m.variable) n.push('The coupon is floating. Future interest is shown at the current rate and will change.'); if (m.stepped) n.push('NSDL shows a step-up or step-down clause: the coupon can change, for example after a change in rating.'); if (m.perpetual) n.push('Perpetual bond: the issuer may choose not to redeem it on the call date.'); if (q.exInterest) n.push('Settlement is after the record date, so the next interest goes to the seller and accrued interest is negative.');
    n.push('Cashflows are before tax and TDS. Indicative; price and availability are confirmed at the time of the deal.'); if (q.adjusted && q.holidaysTo && E.parts(q.rows[q.rows.length - 1].pay).y > q.holidaysTo) n.push('The holiday list is published up to ' + q.holidaysTo + '. Later dates are adjusted only for weekends and fixed national holidays.'); if (!q.adjusted) n.push('Payment dates are not adjusted for weekends and holidays.'); return n;
  }
  function sums(q) { return ['interest', 'principal', 'total'].map(function (k) { return E.round(q.rows.reduce(function (a, o) { return a + o[k]; }, 0), 2); }); }

  // ---------- on screen and in print ----------
  function dl(D) { return D.map(function (x) { return '<div class="' + (x[2] || '') + '"><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join(''); }
  // t: the terms to describe. q is null while the yield is still missing. more: extra lines for the RM, marked 'int' so that they never print.
  function drawCard(q, t, m, more) {
    var D = [], left = t.maturity != null ? (t.maturity - (q ? q.settle : t.from)) / 365.25 : null; $('qName').textContent = t.issuer || t.isin || 'Bond'; $('qSub').textContent = [t.isin, t.isin ? B.typeName(t.isin) : ''].filter(Boolean).join(', ');
    if (t.coupon !== '' && t.coupon != null) D.push(['Coupon', t.freq === '' || t.freq == null ? (+t.coupon ? +t.coupon + '%' : 'Zero coupon') + (m.variable ? ', floating' : '') : cap(couponText(t, m))]); if (m.cond) D.push(['Coupon condition', m.cond]); D.push(t.freq === '' || t.freq == null ? ['Interest paid', 'Not in the files', 'int'] : ['Interest paid', cap(FREQ[t.freq])]);
    if (m.perpetual) D.push(['Maturity', 'Perpetual']); else if (t.maturity != null) D.push(['Maturity', E.fmt(t.maturity)], ['Time left', left <= 0 ? 'Matured' : left < 1 ? Math.round(left * 365.25) + ' days' : left.toFixed(1) + ' years']); if (q && q.toCall) D.push(['Priced to ' + q.option + ' on', E.fmt(q.lastDate)]); if (m.early) D.push(['Early repayment', m.early]); else if (t.callDate != null && !(q && q.toCall)) D.push(['Call date', E.fmt(t.callDate)]); if (t.face) D.push(['Face value per bond', '₹' + inr(t.face, t.face % 1 ? 2 : 0)]);
    if (q && repaid(q)) D.push(['Part-redemptions', repaid(q)]); if (m.rating) D.push(['Rating', m.rating]); if (m.listing) D.push(['Listing', m.listing]); if (q) D.push(['Quote date', E.fmt(m.on)]); $('details').innerHTML = dl(D.concat(more || []));
  }
  function drawQuote(q, m, byPrice) {
    var t = q.terms, yn = yieldName(q); $('bigLbl').textContent = byPrice ? cap(yn) : 'Clean price per ₹100'; $('bigVal').textContent = byPrice ? pct(q.yield) : q.clean.toFixed(4); $('bigSub').textContent = byPrice ? 'at clean price ' + q.clean.toFixed(4) : pct(q.yield) + ' ' + yn;
    var D = [['Settlement', E.fmt(q.settle)], ['Bonds', inr(q.qty, 0)], ['Face value', money(q.faceTotal)], ['Principal amount', money(q.principalAmt)], ['Accrued interest, ' + q.accruedDays + (Math.abs(q.accruedDays) === 1 ? ' day' : ' days'), money(q.accruedAmt)], ['Consideration', money(q.consideration)], ['Stamp duty', money(q.stamp)], ['Total payable', money(q.payable), 't'], ['Total receivable', money(q.inflow)]];
    if (/^(annual|compound)$/.test(q.yieldBasis) && t.freq > 1) D.push(['Nominal yield, ' + FREQ[t.freq], pct(q.nominalYield)]); if (!/^(annual|compound)$/.test(q.yieldBasis)) D.push(['Annualised yield', pct(q.annualYield)]); if (q.cleanOnFace != null) D.push(['Price per ₹100 of original face', q.cleanOnFace.toFixed(4)]); D.push(['XIRR on payment dates', pct(q.payYield)], ['Modified duration', q.modified.toFixed(2) + ' years']);
    $('deal').innerHTML = dl(D); $('cfTitle').textContent = 'Cashflows for ' + inr(q.qty, 0) + (q.qty === 1 ? ' bond' : ' bonds') + ', before tax';
    $('cf').tBodies[0].innerHTML = q.rows.map(function (o) { return '<tr><td>' + o.n + '</td><td>' + E.fmt(o.pay) + ' <small>' + E.weekday(o.pay) + '</small></td><td class="opt">' + E.fmt(o.due) + '</td><td class="opt r">' + (o.days == null ? '' : o.days) + '</td><td class="r">' + (o.interest ? inr(o.interest) : '-') + '</td><td class="r">' + (o.principal ? inr(o.principal) : '-') + '</td><td class="r tot">' + inr(o.total) + '</td></tr>'; }).join('');
    var s = sums(q); $('cf').tFoot.innerHTML = '<tr><td></td><td>Total</td><td class="opt"></td><td class="opt"></td><td class="r">' + inr(s[0]) + '</td><td class="r">' + inr(s[1]) + '</td><td class="r tot">' + inr(s[2]) + '</td></tr>'; $('notes').textContent = notes(q, m).join(' ');
  }

  // ---------- outputs ----------
  function fileName(q, ext) { return ('Bond quotation ' + (q.terms.isin || 'bond') + ' ' + E.iso(q.settle)).replace(/[^\w .-]/g, '') + ext; }
  function script(url) { return new Promise(function (ok, no) { if (W.ExcelJS) return ok(); var s = W.document.createElement('script'); s.src = url; s.onload = ok; s.onerror = no; W.document.head.appendChild(s); }); }
  function workbook(ExcelJS, x) { var t = x.q.terms; return W.BondExcel.build(ExcelJS, x.q, { rating: x.m.rating, listing: x.m.listing, coupon: x.m.variable || (t.steps && t.steps.length) ? couponText(t, x.m) : '', cond: x.m.cond, early: x.m.early, repaid: repaid(x.q), perpetual: x.m.perpetual, today: x.m.on, stampPct: x.q.stampPct, notes: notes(x.q, x.m).filter(function (n) { return !/^Cashflows are before|not adjusted/.test(n); }), disclaimer: C.disclaimer }); }
  function excel(x) { // x is the quote as it was at the click; a later change of bond cannot alter it
    return script('vendor/exceljs.min.js').then(function () { return workbook(W.ExcelJS, x).xlsx.writeBuffer(); }).then(function (buf) {
      var a = W.document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = fileName(x.q, '.xlsx'); W.document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000); toast('Excel downloaded.');
    }).catch(function (e) { console.error(e); toast('Excel could not be created. Use Copy table instead.'); });
  }
  function copy(text, html, done) {
    var nav = W.navigator, manual = function () { $('copyText').value = text; $('copyBox').showModal(); $('copyText').focus(); $('copyText').select(); }, fb = function () { var a = W.document.createElement('textarea'); a.value = text; a.style.cssText = 'position:fixed;opacity:0'; W.document.body.appendChild(a); a.select(); var ok = false; try { ok = W.document.execCommand('copy'); } catch (e) { /* blocked */ } a.remove(); if (ok) toast(done); else manual(); };
    try { if (html && W.ClipboardItem) nav.clipboard.write([new W.ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]).then(function () { toast(done); }, fb); else nav.clipboard.writeText(text).then(function () { toast(done); }, fb); } catch (e) { fb(); }
  }
  function tableText(x) {
    var q = x.q, H = ['No.', 'Due date', 'Payment date', 'Days', 'Interest (Rs)', 'Principal (Rs)', 'Total (Rs)'], R = q.rows.map(function (o) { return [o.n, E.fmt(o.due), E.fmt(o.pay), o.days == null ? '' : o.days, o.interest.toFixed(2), o.principal.toFixed(2), o.total.toFixed(2)]; }), s = sums(q); R.push(['', 'Total', '', '', s[0].toFixed(2), s[1].toFixed(2), s[2].toFixed(2)]);
    var hd = lines(q, x.m), foot = notes(q, x.m).join(' ') + ' ' + C.disclaimer, cell = 'style="border:1px solid #D9DAE8;padding:5px 9px;font-family:Aptos,Segoe UI,Arial;font-size:13px', num = function (i) { return i > 2 ? ';text-align:right' : ''; };
    var html = '<table style="border-collapse:collapse">' + hd.map(function (h) { return '<tr><td ' + cell + '">' + esc(h[0]) + '</td><td ' + cell + ';font-weight:bold">' + esc(h[1]) + '</td></tr>'; }).join('') + '</table><br><table style="border-collapse:collapse"><tr>' + H.map(function (h, i) { return '<th ' + cell + ';background:#2E3192;color:#fff' + num(i) + '">' + h + '</th>'; }).join('') + '</tr>' + R.map(function (r, k) { return '<tr>' + r.map(function (c, i) { return '<td ' + cell + num(i) + (k === R.length - 1 ? ';font-weight:bold' : '') + '">' + (i > 3 ? inr(c) : esc(c)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table><p style="font-size:12px">' + esc(foot) + '</p>';
    return { text: hd.map(function (h) { return h.join('\t'); }).join('\n') + '\n\n' + [H].concat(R).map(function (r) { return r.join('\t'); }).join('\n') + '\n\n' + foot, html: html };
  }
  function shareText(x) { var r = x.q.rows, few = r.length <= 12 ? r : r.slice(0, 6), line = function (o) { return E.fmt(o.pay) + ': ₹' + inr(o.total); }; return '*Bond quotation*\n' + lines(x.q, x.m).map(function (h) { return h[0] + ': ' + (/payable|yield/i.test(h[0]) ? '*' + h[1] + '*' : h[1]); }).join('\n') + '\n\n*Cashflows (before tax)*\n' + few.map(line).join('\n') + (r.length > 12 ? '\n(' + (r.length - 7) + ' more payments)\n' + line(r[r.length - 1]) : '') + '\n\n' + notes(x.q, x.m).slice(1).join(' ') + '\n' + C.disclaimer; }
  function send(t) { var nav = W.navigator; if (nav.share && /Mobi|Android|iPhone|iPad/i.test(nav.userAgent)) nav.share({ text: t }).catch(function (e) { if (e.name !== 'AbortError') copy(t, null, 'Quotation text copied.'); }); else copy(t, null, 'Quotation text copied. Paste into WhatsApp or email.'); }
  function printIt(x) { var d = W.document, old = d.title; d.title = fileName(x.q, ''); var back = function () { d.title = old; W.removeEventListener('afterprint', back); }; W.addEventListener('afterprint', back); W.print(); }
  // get() returns the quotation that may be sent at this moment, or null.
  function buttons(get) {
    var on = function (id, f) { $(id).addEventListener('click', function () { var x = get(); if (x) f(x); }); };
    on('xls', function (x) { var b = $('xls'); b.disabled = true; excel(x).finally(function () { b.disabled = $('copy').disabled; }); }); on('copy', function (x) { var t = tableText(x); copy(t.text, t.html, 'Quotation and table copied. Paste into email, Word or Excel.'); }); on('wa', function (x) { send(shareText(x)); }); on('pdf', printIt); $('cClose').addEventListener('click', function () { $('copyBox').close(); });
  }

  // ---------- client link ----------
  // The link carries the terms and the deal, never a rating, a name or any other text. The client's page checks the terms against the bond files,
  // works the quotation out again and compares it with the price in the link. A static page cannot prove who made a link, so the page also asks
  // the client to confirm the price with the relationship manager.
  var DATES = ['allot', 'anchor', 'firstIP', 'callDate'], BASES = ['annual', 'compound', 'periodic', 'simple'], bad = function (w) { throw new Error('link: ' + w); };
  function pack(x, terms, deal) { // terms and deal: what the engine was given
    var q = x.q, t = {}, day = function (d) { var s = E.parseDate(d); return s == null ? undefined : E.iso(s); }; ['isin', 'coupon', 'freq', 'face', 'conv', 'redemption', 'callPrice', 'recordDays'].forEach(function (k) { if (terms[k] !== '' && terms[k] != null) t[k] = k === 'isin' || k === 'conv' ? terms[k] : +terms[k]; }); DATES.concat('maturity').forEach(function (k) { if (day(terms[k])) t[k] = day(terms[k]); }); ['eom', 'stopOnPay'].forEach(function (k) { if (terms[k]) t[k] = true; }); if (q.toCall && q.option !== 'call') t.option = q.option;
    if ((terms.steps || []).length) t.steps = terms.steps.map(function (s) { return { from: day(s.from), rate: +s.rate }; }); if ((terms.amort || []).length) t.amort = terms.amort.map(function (s) { return { date: day(s.date), pct: +s.pct }; });
    if ((terms.imRows || []).length) t.imRows = terms.imRows.map(function (r) { var o = { date: day(r.date), pay: day(r.pay || r.date), interest: +r.interest, principal: +r.principal }; if (r.payP) o.payP = day(r.payP); return o; });
    if (q.nextDue && q.nextDue.given) t.records = [{ date: E.iso(q.nextDue.due), record: E.iso(q.nextDue.record) }];
    return { v: 3, t: t, d: { settle: E.iso(q.settle), qty: q.qty, yield: q.yield * 100, basis: q.yieldBasis, to: q.toCall ? 'call' : 'maturity', adjust: !!q.adjusted, stampPct: q.stampPct, rounding: deal.rounding || 'paise' }, m: { on: E.iso(x.m.on), variable: !!x.m.variable, perpetual: !!x.m.perpetual, stepped: !!x.m.stepped }, n: { clean: q.clean, payable: q.payable, inflow: q.inflow } };
  }
  async function squeeze(b, how) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(how)).arrayBuffer()); }
  async function encode(p) { // short ones are left as they are, so that older phones can open them
    var b = new TextEncoder().encode(JSON.stringify(p)), z = 'j', s = ''; if (b.length > 900 && W.CompressionStream) { b = await squeeze(b, new W.CompressionStream('deflate-raw')); z = 'z'; } b.forEach(function (c) { s += String.fromCharCode(c); }); return z + W.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // Reads a link. Every field is copied by name, type and range; anything else makes the link unreadable.
  async function decode(s) {
    if (!/^[zj][\w-]+$/.test(s)) bad('letters'); if (s[0] === 'z' && !W.DecompressionStream) throw Object.assign(new Error('old browser'), { old: true }); var b = Uint8Array.from(W.atob(s.slice(1).replace(/-/g, '+').replace(/_/g, '/')), function (c) { return c.charCodeAt(0); }); if (b.length > 60000) bad('size'); if (s[0] === 'z') b = await squeeze(b, new W.DecompressionStream('deflate-raw')); if (b.length > 400000) bad('size');
    var o = JSON.parse(new TextDecoder().decode(b)); if (o && o.v === 2) throw Object.assign(new Error('old link'), { oldLink: true }); if (!o || o.v !== 3) bad('version'); return clean(o);
  }
  function clean(o) {
    var num = function (v, lo, hi, whole) { if (typeof v !== 'number' || !isFinite(v) || v < lo || v > hi || (whole && v !== Math.floor(v))) bad('number'); return v; }, date = function (v) { if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) || E.parseDate(v) == null) bad('date'); return v; }, one = function (v, list) { if (list.indexOf(v) < 0) bad('choice'); return v; }, yes = function (v) { if (typeof v !== 'boolean') bad('yes or no'); return v; };
    var arr = function (v, max, f) { if (v == null) return []; if (!Array.isArray(v) || v.length > max) bad('list'); return v.map(f); }, T = o.t || {}, D = o.d || {}, M = o.m || {}, R = o.n || {}, t = { isin: E.isinValid(T.isin) && typeof T.isin === 'string' && /^IN[A-Z0-9]{9}\d$/.test(T.isin) ? T.isin : bad('isin') };
    t.kind = E.kindOf(t.isin); t.coupon = num(T.coupon, 0, 40); t.freq = one(T.freq, [0, 1, 2, 4, 12]); t.face = num(T.face, 1, 1e9); t.maturity = date(T.maturity); t.conv = one(T.conv, Object.keys(E.CONVENTIONS)); t.redemption = T.redemption == null ? 100 : num(T.redemption, 1, 2000); t.callPrice = T.callPrice == null ? 100 : num(T.callPrice, 1, 2000); t.recordDays = T.recordDays == null ? 15 : num(T.recordDays, 0, 60, true);
    DATES.forEach(function (k) { if (T[k] != null) t[k] = date(T[k]); }); ['eom', 'stopOnPay'].forEach(function (k) { if (T[k] != null) t[k] = yes(T[k]); });
    if (T.option != null) t.option = one(T.option, ['call', 'put', 'call/put']); t.steps = arr(T.steps, 60, function (s) { return { from: date(s.from), rate: num(s.rate, 0, 40) }; }); t.amort = arr(T.amort, 400, function (s) { return { date: date(s.date), pct: num(s.pct, 0, 100) }; }); t.records = arr(T.records, 1, function (s) { return { date: date(s.date), record: date(s.record) }; });
    t.imRows = arr(T.imRows, 700, function (r) { var x = { date: date(r.date), pay: date(r.pay), interest: num(r.interest, 0, 1e10), principal: num(r.principal, 0, 1e10) }; if (r.payP != null) x.payP = date(r.payP); return x; });
    return { v: 3, t: t, d: { settle: date(D.settle), qty: num(D.qty, 1, 1e9, true), yield: num(D.yield, -50, 500), basis: one(D.basis, BASES), to: one(D.to, ['maturity', 'call']), adjust: yes(D.adjust), stampPct: num(D.stampPct, 0, 0.01), rounding: one(D.rounding, ['paise', 'rupee']) }, m: { on: date(M.on), variable: yes(M.variable), perpetual: yes(M.perpetual), stepped: yes(M.stepped) }, n: { clean: num(R.clean, 0, 1000), payable: num(R.payable, 0, 1e15), inflow: num(R.inflow, 0, 1e15) } };
  }
  // Works the quotation out again from a checked link. Throws when the numbers in the link are not the ones that its own terms give.
  function requote(p, holidays, issuer) {
    var q = E.quote(Object.assign({}, p.t, { issuer: issuer || '' }), { settle: p.d.settle, qty: p.d.qty, mode: 'yield', value: p.d.yield, basis: p.d.basis, to: p.d.to, adjust: p.d.adjust, stampPct: p.d.stampPct, rounding: p.d.rounding }, holidays);
    if (Math.abs(q.clean - p.n.clean) > 0.00011 || Math.abs(q.payable - p.n.payable) > 0.011 + q.faceTotal * 1.1e-6 || Math.abs(q.inflow - p.n.inflow) > 0.011) bad('amounts'); return q;
  }
  // May this quotation be a client link? '' when it may. Used when a link is made and again when it is opened, with the bond files of that moment.
  // gone: the bond itself is barred. Any other answer means that the terms cannot be proved from the files.
  function linkProblem(p, data, now) {
    var no = function (why, gone) { return { why: why, gone: !!gone }; }, t = p.t, id = t.isin, corp = t.kind === 'corp', desk = (data['desk-terms'] || {})[id], nse = ((data.bonds || {}).bonds || {})[id], file = data.nsdlMap[id], f = factsOf(id, data), D = desk || {}, d = (data.defaults || {});
    if (['desk-terms', 'bonds', 'nsdl', 'defaults', 'holidays', 'locked'].some(function (n) { return !data[n] || data[n].missing; })) return no('some bond files could not be loaded'); if (corp && !(age(data, now)[0].days <= LIMIT.lockDays)) return no('the bond files are too old');
    if (corp && (f.bad || (data.locked.never || []).indexOf(id) >= 0 || (d.suspended || []).indexOf(id) >= 0 || f.cvt || f.cvtDoubt)) return no('the bond is defaulted, suspended or convertible', true); if (f.gold) return no('it is a gold bond', true); if (corp && (f.listed === false || (D.listed == null && (data.locked.unlisted || []).indexOf(id) >= 0))) return no('the bond is unlisted', true);
    if (corp && !N.isBond(id)) return no('this ISIN is not a bond'); if (!desk && !nse && !file) return no('the bond is not in the bond files'); if (f.rates && f.rates.length > 1) return no('the coupon depends on who holds the bond'); if (f.instal) return no('its principal is repaid in parts'); if (f.perpetual && !(desk && D.callDate)) return no('it is a perpetual bond');
    var src = desk ? [desk] : [file, nse].filter(Boolean), kind = t.kind, std = kind === 'corp' ? (src.some(function (o) { return o.coupon === 0; }) ? { freq: 0 } : {}) : kind === 'tbill' ? { coupon: 0, freq: 0, face: 100 } : { freq: 2, face: 100 }, wrong = '';
    [['coupon', 'coupon'], ['freq', 'interest frequency'], ['face', 'face value'], ['maturity', 'maturity date']].forEach(function (k) {
      if (wrong || (k[0] === 'maturity' && f.perpetual)) return; var got = src.filter(function (o) { return o[k[0]] != null && (o.chk || []).indexOf(k[0]) < 0; }).map(function (o) { return o[k[0]]; }); if (!got.length && std[k[0]] != null) got = [std[k[0]]];
      if (!got.length) wrong = 'the bond files do not show its ' + k[1]; else if (got.some(function (v) { return k[0] === 'maturity' ? E.parseDate(v) !== E.parseDate(t.maturity) : Math.abs(+v - t[k[0]]) > 1e-9; })) wrong = 'its ' + k[1] + ' differs from the bond files';
    });
    if (wrong) return no(wrong); if (kind !== 'corp' && t.conv !== 'T30') return no('its day count is not the standard one'); var allot = (src.filter(function (o) { return o.allot; })[0] || {}).allot; if (t.allot && E.parseDate(allot) !== E.parseDate(t.allot)) return no('its allotment date is not in the bond files');
    var list = function (a, k, v) { return JSON.stringify((a || []).map(function (x) { return [E.parseDate(x[k]), +x[v]]; })); }, day = function (x) { return x == null || x === '' ? null : E.parseDate(x); };
    if (list(t.steps, 'from', 'rate') !== list(D.steps, 'from', 'rate')) return no('it has coupon changes that the desk has not checked'); if (list(t.amort, 'date', 'pct') !== list(D.amort, 'date', 'pct') || (!desk && t.imRows.filter(function (r) { return r.principal > 0; }).length > 1)) return no('it has part-redemptions that the desk has not checked');
    if (Math.abs(t.redemption - (D.redemption == null ? 100 : +D.redemption)) > 1e-9) return no('its redemption value has not been checked by the desk'); if (p.d.to === 'call' && (day(t.callDate) !== day(D.callDate) || (t.option || 'call') !== (D.option || 'call') || Math.abs(t.callPrice - (D.callPrice == null ? 100 : +D.callPrice)) > 1e-9)) return no('its call date has not been checked by the desk'); if (t.firstIP && !t.imRows.length && day(t.firstIP) !== day(D.firstIP)) return no('its first interest date has not been checked by the desk');
    wrong = kind === 'corp' ? datesProblem(t, D, src, allot, data) : ''; if (wrong) return no(wrong);
    if (!(p.d.yield >= LIMIT.yieldLow && p.d.yield <= LIMIT.yieldHigh)) return no('the yield is outside ' + LIMIT.yieldLow + '% to ' + LIMIT.yieldHigh + '%'); var on = E.parseDate(p.m.on), settle = E.parseDate(p.d.settle); if (on > now || settle < on || settle - on > 60) return no('its dates are not usual');
    return null;
  }
  // Interest dates and a cashflow table must be the desk's own, or the ones that the bond's allotment or maturity date, coupon and face value lead to.
  function datesProblem(t, D, src, allot, data) {
    var P = E.parseDate, day = function (s) { return s == null || s === '' ? null : P(s); }, R = t.imRows, table = function (a) { return JSON.stringify((a || []).map(function (r) { return [P(r.date), day(r.pay || r.date), day(r.payP), +r.interest, +r.principal]; })); };
    if (D.imRows) return table(R) === table(D.imRows) ? '' : 'its cashflow table differs from the one that the desk checked'; if (R.some(function (r) { return Math.abs(P(r.pay) - P(r.date)) > 10 || (r.payP && Math.abs(P(r.payP) - P(r.date)) > 10); })) return 'its payment dates are not usual';
    var total = R.reduce(function (s, r) { return s + r.principal + (t.coupon ? 0 : r.interest); }, 0); if (R.length && Math.abs(total - t.face * t.redemption / 100) > 0.011) return 'its redemption value has not been checked by the desk'; if (!t.freq) return '';
    var own = src.map(function (o) { return o.anchor; }).filter(Boolean), at = P(R.length ? (R.filter(function (r) { return r.interest; })[0] || R[0]).date : t.anchor || t.maturity), step = 12 / t.freq, on = function (s) { var x = day(s), a, b; if (x == null) return false; a = E.parts(at); b = E.parts(x); return ((a.y - b.y) * 12 + a.m - b.m) % step === 0 && (a.d === b.d || (E.isMonthEnd(at) && E.isMonthEnd(x))); };
    if (!(own.length ? own : [t.maturity, allot]).some(on)) return 'its interest dates are not in the bond files'; if (!R.length) return '';
    var m = allot ? E.matchConvention(t, R, (data.holidays || {}).dates)[0] : null, whole = R.every(function (r) { return r.interest % 1 === 0; }); return m && m.worst <= (whole ? 0.51 : 0.021) ? '' : 'its cashflow table differs from the calculated amounts';
  }
  // Everything the client's page shows comes from here: numbers from the engine, name, rating and listing from the bond files.
  function fromLink(p, data) {
    var id = p.t.isin, corp = p.t.kind === 'corp', f = factsOf(id, data), one = function (k) { return ((data['desk-terms'][id] || {})[k]) || (((data.bonds || {}).bonds || {})[id] || {})[k] || (data.nsdlMap[id] || {})[k] || ''; };
    return { q: requote(p, (data.holidays || {}).dates, one('issuer')), m: { rating: !corp ? '' : f.rated === false ? 'Unrated' : f.rating || 'Ask your relationship manager', listing: !corp ? '' : f.nse || f.listed ? f.listText : 'Not in NSE\'s file. Ask your relationship manager.', cond: f.cond, variable: p.m.variable || f.variable, perpetual: p.m.perpetual || f.perpetual, stepped: p.m.stepped || f.stepped, on: E.parseDate(p.m.on) } };
  }
  return { FREQ: FREQ, LIMIT: LIMIT, C: C, esc: esc, inr: inr, money: money, pct: pct, cap: cap, today: today, toast: toast, hidden: hidden, load: load, loadAll: loadAll, age: age, factsOf: factsOf, couponText: couponText, yieldName: yieldName, lines: lines, notes: notes, sums: sums, repaid: repaid, dl: dl, drawCard: drawCard, drawQuote: drawQuote, fileName: fileName, workbook: workbook, copy: copy, tableText: tableText, shareText: shareText, buttons: buttons, pack: pack, encode: encode, decode: decode, clean: clean, requote: requote, linkProblem: linkProblem, fromLink: fromLink };
});
