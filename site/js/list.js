/* Bond list: search by name, ISIN, coupon, year or rating. Pure functions, no page access. */
(function (root, factory) { var node = typeof module === 'object' && module.exports, api = node ? factory(require('./engine.js'), require('./readers.js')) : factory(root.BondEngine, root.BondRecords); if (typeof module === 'object' && module.exports) module.exports = api; else root.BondFinder = api; })(typeof self !== 'undefined' ? self : this, function (E, N) {
  'use strict';
  // Sovereign Gold Bonds redeem at the gold price, so a fixed cashflow would be wrong.
  function isGold(o) { return /^SGB/i.test(o.symbol || '') || /^GB$/i.test(o.series || '') || /sovereign gold/i.test(o.issuer || ''); }
  function typeName(isin) { var k = E.kindOf(isin); return k === 'tbill' ? 'Treasury bill' : k === 'corp' ? 'Corporate bond' : /^IN00/.test(isin) ? 'Government security' : 'State government loan'; }
  // Status of a bond from the evidence. Silence is never taken as an answer. Terms typed, pasted or saved by an RM never reach this function,
  // so nothing done on the page can remove a lock, an instalment stop or a warning that is found here.
  // e: { desk, nse, nsdl, live: [{ name, fields }], bad, parts }
  function facts(isin, e) {
    var desk = e.desk || null, nse = e.nse || null, file = e.nsdl || null, live = (e.live || []).map(function (x) { return x.fields; })[0] || null, L = live || {}, D = desk || {}, all = [desk, live, file, nse].filter(Boolean), corp = E.kindOf(isin) === 'corp';
    var any = function (k) { return D[k] != null ? !!D[k] : all.some(function (o) { return o[k]; }); }, first = function (k) { for (var i = 0; i < all.length; i++) if (all[i][k] != null) return all[i][k]; return null; };
    var f = { nse: !!nse, symbol: (nse || {}).symbol || '', ltp: (nse || {}).ltp || null, gold: all.some(isGold) };
    f.bad = !!e.bad || all.some(function (o) { return o.def; }); // nobody can switch this off, not even the desk list
    listing(f, corp, D, L, file, nse); ratings(f, corp, desk, live, file, nse);
    f.variable = D.variable != null ? !!D.variable : L.fixed ? false : any('variable'); f.stepped = !!any('stepped') && !(D.steps && D.steps.length); f.stepText = f.stepped ? first('stepText') || '' : '';
    // NSDL's record decides whether a bond converts into shares. If its record and its description disagree, neither is believed.
    f.cvtDoubt = D.cvt == null && L.cvtDoubt ? L.cvtDoubt : ''; f.cvt = !f.cvtDoubt && (L.nonCvt && D.cvt == null ? !!L.cvt : any('cvt')); f.perpetual = any('perpetual');
    f.instal = corp ? instalments(D, live, file, nse, e.parts, f) : ''; f.needRedemption = !!L.needRedemption && D.redemption == null;
    var r = D.coupon != null ? null : [live, file].filter(function (o) { return o && o.rates; })[0]; f.rates = r ? r.rates : null; f.cond = r ? r.cond : D.cond || ''; if (r) f.variable = false;
    // Call and put dates: the desk's own, else NSDL's. optionText: NSDL shows an option, in these words. parts: NSDL's repayment dates, for a bond that repays in parts.
    f.options = D.callDate ? [{ kind: D.option || 'call', date: D.callDate, price: D.callPrice == null ? 100 : +D.callPrice }] : L.options || []; f.optionText = D.callDate ? '' : L.optionText || '';
    f.parts = f.instal && L.parts ? L.parts : null; f.origFace = f.parts && L.origFace ? L.origFace : null; f.origFor = L.face; f.premiumText = D.redemption == null ? L.premiumText || '' : '';
    return f;
  }
  // listed: true, false, or null when nothing proves it. tick: the RM may confirm it on the exchange's site. text: what a client may be told.
  function listing(f, corp, D, L, file, nse) {
    f.tick = false; f.listText = ''; if (!corp) { f.listed = true; return; }
    f.listed = D.listed != null ? !!D.listed : L.listed != null ? !!L.listed : (file || {}).listed === false ? false : null;
    f.tick = f.listed == null && !!(nse || L.saysListed || (file || {}).saysListed); f.listText = f.listed === false ? 'Unlisted' : nse ? 'Listed on NSE' : f.listed ? 'Listed' : 'Not confirmed by NSDL';
  }
  // Order: desk, NSDL live, NSDL file, NSE. Different grades are never settled here: they are listed, and the RM is asked.
  function ratings(f, corp, desk, live, file, nse) {
    f.rated = null; f.rating = ''; f.ratingFrom = ''; f.ratingAsk = ''; f.ratingCheck = false; if (!corp) return;
    var has = function (o) { return o && (o.rating || o.rated === false); }, src = [['the desk list', desk], ['NSDL', has(live) ? live : file], ['NSE', nse]].filter(function (x) { return has(x[1]); }); if (!src.length) return;
    var read = src.map(function (x) { var g = x[1].rated === false ? null : N.ratingOf(x[1].rating); return { by: x[0], show: g ? g.rating || x[1].rating : 'Unrated', grades: g ? g.grades || [] : ['unrated'], check: !!(g && g.check) }; }), own = read[0];
    f.rated = src[0][1].rated !== false; f.rating = f.rated ? own.show : ''; f.ratingFrom = own.by; f.ratingCheck = own.check;
    var differ = function (a, b) { return a.some(function (x) { return b.indexOf(x) < 0; }) || b.some(function (x) { return a.indexOf(x) < 0; }); }, other = read.slice(1).filter(function (x) { return x.grades.length && differ(own.grades, x.grades); });
    if (other.length) f.ratingAsk = 'The rating ' + own.show + ' from ' + own.by + ' is current. ' + cap(other[0].by) + ' shows ' + other[0].show + '.'; else if (own.grades.length > 1) f.ratingAsk = 'The agencies differ, and the client knows this: ' + own.show + '.';
  }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  // Why the principal may be repaid in parts, in words, or ''. Cleared only by a schedule from the desk, or one from NSDL that agrees with every other term.
  function instalments(D, live, file, nse, parts, f) {
    if (D.amort || D.imRows || D.part === false) return ''; var L = live || {}; if (L.instal) return L.instal; var proved = L.imRows ? L.imRows.filter(function (r) { return r.principal; }).length : L.amort ? L.amort.length + 1 : 0; if (proved > 1) return '';
    if ((nse || {}).part) return 'NSE shows a paid-up value below the face value.'; if (parts) return 'NSE\'s interest filings show part of the principal repaid.';
    var face = L.face || (file || {}).face || (nse || {}).face, zero = [L, file || {}, nse || {}].some(function (o) { return o.coupon === 0; }); return !proved && !zero && N.oddFace(face) ? 'Its face value, ₹' + Number(face).toLocaleString('en-IN') + ', is not a round amount.' : '';
  }
  // Live bonds only: matured, gold-linked and convertible ones are left out.
  function index(desk, bonds, freqOf, today, nsdl, defaults, suspended) {
    var out = [], ids = {}, bad = {}, off = {}; (defaults || []).forEach(function (x) { bad[x] = 1; }); (suspended || []).forEach(function (x) { off[x] = 1; }); bonds = bonds || {}; nsdl = nsdl || {}; desk = desk || {};
    [bonds, nsdl, desk].forEach(function (m) { Object.keys(m).forEach(function (k) { if (/^IN[A-Z0-9]{9}\d$/.test(k)) ids[k] = 1; }); });
    Object.keys(ids).forEach(function (k) {
      var o = Object.assign({}, nsdl[k], bonds[k], desk[k]), f = facts(k, { desk: desk[k], nse: bonds[k], nsdl: nsdl[k], bad: bad[k] }), m = E.parseDate(o.maturity), kind = E.kindOf(k);
      if (f.perpetual) m = E.addMonths(today, 1200, false); if (m == null || m <= today || f.gold || f.cvt) return;
      var b = { isin: k, name: o.issuer || o.symbol || k, symbol: o.symbol || '', kind: kind, type: typeName(k), coupon: o.coupon == null ? null : +o.coupon, freq: o.freq != null ? +o.freq : kind === 'gsec' ? 2 : kind === 'tbill' ? 0 : freqOf ? freqOf(k) : null, maturity: m, years: (m - today) / 365.25, face: o.face || null, rating: f.rating, ltp: f.ltp, desk: !!desk[k], perpetual: f.perpetual, listed: f.listed, nse: f.nse, rated: f.rated, bad: f.bad, off: !!off[k], rates: f.rates && f.rates.length > 1 ? f.rates : null };
      var since = E.parseDate(o.first || (o.allot && !bonds[k] ? o.allot : null)); b.isNew = since != null && today - since <= 30 && today >= since;
      b.note = [b.desk ? 'desk-checked' : '', b.bad ? 'defaulted' : '', b.off ? 'suspended' : '', b.listed === false ? 'unlisted' : b.listed == null && !b.nse ? 'listing not confirmed' : '', b.isNew ? 'new' : ''].filter(Boolean).join(', ');
      b.text = [b.name, b.symbol, k, b.coupon == null ? (b.rates || []).map(function (x) { return x + '%'; }).join(' ') : b.coupon + '%', b.perpetual ? 'perpetual' : E.fmt(m).replace(/-/g, ' '), b.rating, b.rated === false ? 'unrated' : '', b.type].join(' ').toLowerCase();
      out.push(b);
    });
    return out;
  }
  var SPAN = { '': [-1, 999], '1': [-1, 1], '3': [1, 3], '5': [3, 5], '10': [5, 10], '99': [10, 999] };
  var SORT = { maturity: function (a, b) { return a.maturity - b.maturity; }, coupon: function (a, b) { return (b.coupon || 0) - (a.coupon || 0); }, name: function (a, b) { return a.name.localeCompare(b.name) || a.maturity - b.maturity; } };
  var SHOW = { new: function (b) { return b.isNew; }, listed: function (b) { return b.listed === true || (b.nse && b.listed == null); }, unlisted: function (b) { return b.listed === false; }, unknown: function (b) { return b.listed == null && !b.nse; }, unrated: function (b) { return b.rated === false; } };
  function search(list, query, f) {
    f = f || {}; var words = String(query || '').toLowerCase().split(/[\s,]+/).filter(Boolean), s = SPAN[f.span || ''];
    var hit = list.filter(function (b) { return (!f.show || SHOW[f.show](b)) && (!f.kind || (f.kind === 'corp') === (b.kind === 'corp')) && b.years > s[0] && b.years <= s[1] && words.every(function (w) { return b.text.indexOf(w) >= 0; }); });
    var by = SORT[f.sort || 'maturity'], w0 = words[0];
    return hit.sort(function (a, b) { // names that start with the typed word come first
      if (w0 && !f.sort) { var d = (b.name.toLowerCase().indexOf(w0) === 0) - (a.name.toLowerCase().indexOf(w0) === 0); if (d) return d; }
      return by(a, b);
    });
  }
  return { index: index, search: search, facts: facts, isGold: isGold, typeName: typeName };
});
