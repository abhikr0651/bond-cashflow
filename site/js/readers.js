/* Readers for NSDL and NSE text and tables, shared by the page, the daily job and the live lookup. Pure functions.
   Rule throughout: read a value only when its meaning is certain. Anything else stays empty, so that the RM is asked. */
(function (root, factory) { var api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.BondRecords = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var M = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  // Two-letter months in NSDL short descriptions. JN is January and JU is June: checked against NSDL maturity dates.
  var M2 = { JN: 1, FB: 2, MR: 3, AP: 4, MY: 5, JU: 6, JL: 7, AG: 8, SP: 9, OT: 10, OC: 10, NV: 11, DC: 12 };
  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(y, m, d) { return y >= 1990 && y <= 2150 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() ? y + '-' + pad(m) + '-' + pad(d) : ''; }
  function isoDate(v) {
    var t = String(v == null ? '' : v).trim(), m, yy = function (s) { return s.length === 2 ? 2000 + +s : +s; };
    if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/))) return ymd(+m[1], +m[2], +m[3]);
    if ((m = t.match(/^(\d{1,2})[-\s\/.]([A-Za-z]{3})[A-Za-z]*[-\s\/.,]+(\d{4}|\d{2})(?!\d)/)) && M[m[2].toLowerCase()]) return ymd(yy(m[3]), M[m[2].toLowerCase()], +m[1]);
    if ((m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})(?!\d)/))) return ymd(yy(m[3]), +m[2], +m[1]);
    return '';
  }
  function num(v) { // Indian or Western grouping; "9,5" is not a number
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v == null ? '' : v).replace(/^\s*(?:₹|rs\.?|inr)\s*/i, '').replace(/[\s%]+$/, '').trim();
    return /^\d+(\.\d+)?$/.test(s) || /^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(s) ? +s.replace(/,/g, '') : null;
  }
  // Payments a year from words. Returns null when the words are unclear or name more than one frequency.
  // "Every year" beside named dates counts the dates: "30 June and 31 December every year" is twice a year.
  var MN = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)', DN = '\\d{1,2}(?:st|nd|rd|th)?', DM = '(?:' + DN + '(?: of)? ' + MN + '|' + MN + ' ' + DN + ')';
  var PLAIN = {
    1: 'annual|annually|yearly|once a year|once in a year', 2: 'half ?yearly|semi ?annual|semi ?annually|twice a year|every (?:six|6) months|(?:six|6) monthly',
    4: 'quarterly|every quarter|every (?:three|3) months|(?:three|3) monthly|four times a year|once a quarter|once in a quarter|last day of (?:every|each) quarter', 12: 'monthly|every month|once a month|twelve times a year'
  }, AT_END = /^(?:(?:interest )?(?:is |will be )?(?:payable |paid )?(?:on|at) (?:maturity|redemption)|cumulative|cumulative interest payment at the end of maturity(?: or buyback(?: as applicable)?)?|zero coupon|bullet)$/;
  // True only when the whole phrase is one of a few plain sentences. Any other wording may be read, but the RM is asked to confirm it.
  function plainFreq(s, k) {
    var t = String(s == null ? '' : s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); if (!k) return AT_END.test(t);
    var m = new RegExp('^(?:(?:the )?(?:interest|coupon)(?: is| will be| to be)?(?: payable| paid| payment)? |payable |paid )?(?:on )?(?:an? )?(?:' + PLAIN[k] + ')(?: basis)?(?: interest| coupon)?(?: payable| payments?)?(?: in arrears?)?(?: (?:on )?(?:the )?(' + DM + '(?: (?:and )?' + DM + ')*' + (k === 12 ? '|' + DN : '') + '))?(?: (?:of |in )?(?:every|each) ' + (k === 12 ? '(?:year|month)' : 'year') + ')?(?: from (?:the )?(?:deemed )?date of allotment)?(?: and (?:on|at) (?:maturity|redemption))?$').exec(t); if (!m) return false;
    var seen = {}; (m[1] || '').replace(new RegExp(MN, 'g'), function (w) { seen[M[w.slice(0, 3)]] = 1; }); var v = Object.keys(seen).map(Number).sort(function (x, y) { return x - y; }), n = v.length; return n < 2 || (n === k && v.every(function (x, i) { return !i || x - v[i - 1] === 12 / k; })); // half yearly dates must be six months apart
  }
  function freqOf(s, how) { // how.unsure is set unless the wording is plain, such as "Quarterly" or "Half yearly on 30 Sep and 31 Mar"; the RM is then asked
    var raw = ' ' + String(s == null ? '' : s).toLowerCase() + ' ', f = {}, dates = {}, m, re = /\b(?:\d{1,2}(?:st|nd|rd|th)?[\s\-\/.]*(?:of\s)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s\d{1,2}(?:st|nd|rd|th)?(?!\d)|\d{1,2}[\/.\-](\d{1,2})(?![\/.\-]?\d))/g;
    var stop = raw.search(/\b(maturity|redemption|first|start|commenc|from|till|until|up ?to|w\.?e\.?f)/), late = 0, other = {}; // a maturity or first date is not a yearly date
    while ((m = re.exec(raw))) { if (stop >= 0 && m.index > stop) late++; else dates[m[1] || m[2] || Object.keys(M)[+m[3] - 1]] = 1; }
    raw.replace(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/g, function (z, w, i) { var k = w.slice(0, 3); if (stop < 0 || i < stop) dates[k] = 1; else if (!dates[k]) other[k] = 1; }); // months named without a day count too
    var t = raw.replace(/[^a-z0-9]+/g, ' '), has = function (re) { var h = re.test(t); if (h) t = t.replace(re, '  '); return h; }, n = Object.keys(dates).length;
    t = t.replace(/ /g, '  '); re = null; var W = function (x) { return new RegExp(' (?:' + x.replace(/ (\??)/g, function (z, q) { return q ? ' *' : ' +'; }) + ')(?= )', 'g'); };
    has(W('non cumulative'));
    if (W('compound(?:ed|ing)?').test(t)) { if (how) how.unsure = true; return W('on maturity|at maturity|on redemption|at redemption|end of maturity|cumulative').test(t) ? 0 : null; }
    if (has(W('bi ?annual(?:ly)?|biennial(?:ly)?|bi ?monthly|every (?:two|2) (?:years?|months?)|once in (?:two|2|three|3) years|thrice(?: a| per)? year|(?:12|twelve) monthly|three times(?: a| per)? year|irregular|(?:five|5|six|6) times(?: a| per)? year|other'))) return null;
    if (has(W('half ?year(?:ly)?|half ?yrly|semi ?annual(?:ly)?|(?:once |every )?(?:in )?(?:six|6) month(?:s|ly)?|twice(?: a| per| every| in a)? year|(?:two|2) times(?: a| per| in a)? year'))) f[2] = 1;
    if (has(W('quarterly|quarter|qtrly|(?:once |every )?(?:in )?(?:three|3) month(?:s|ly)?|(?:four|4) times(?: a| per| in a)? year'))) f[4] = 1;
    if (has(W('monthly|(?:every|each) month|once(?: a| per| every| in a)? month|per month|(?:twelve|12) times(?: a| per| in a)? year|(?:1|one) month'))) f[12] = 1;
    var each = has(W('(?:every|each|in a|per) (?:year|annum)|p a')); if (has(W('annual(?:ly)?|yearly|once(?: a| per| every| in a)? year|(?:1|one|12|twelve) (?:year|months?)|(?:1|one) time(?: a| per)? year')) || (has(W('once')) && each)) f[1] = 1;
    var k = Object.keys(f), byDates = { 1: 1, 2: 2, 4: 4, 12: 12 }[n]; if (k.length > 1) return null;
    if (how) how.unsure = !plainFreq(s, k.length === 1 ? +k[0] : 0);
    if (k.length === 1) return n > 1 && byDates !== +k[0] ? null : +k[0]; // words and dates disagree
    if (each) { late = Math.max(late, Object.keys(other).length); return n ? byDates || null : late > 1 ? null : 1; }
    if (W('cumulative|on maturity|at maturity|end of maturity|on redemption|at redemption|along with redemption|zero coupon|bullet').test(t)) return 0;
    return null;
  }
  // "9.50% p.a." -> 9.5. A benchmark, a step or any other wording -> variable. "9,5" -> nothing.
  function couponOf(v) {
    if (typeof v === 'number') return v >= 0 && v <= 40 ? { coupon: v } : {};
    var t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(), m; if (/^(zero|nil|zero coupon( bond)?s?|zcb)$/i.test(t)) return { coupon: 0 }; if (/^\d{1,2}\.\d{7,}$/.test(t)) return couponOf(+(+t).toFixed(6)); if (/^(as per|refer(?!ence)|not (available|disclosed|mentioned)|to be|tb[ad]|nil|-)/i.test(t)) return {}; m = t.replace(/^(coupon|fixed|@)[\s:@-]*(?=\d)/i, '').match(/^(\d{1,2}(?:\.\d{1,6})?)\s*(?:%|per ?cent)?\s*(?:\(?fixed\)?)?\s*(?:p\.?\s?a\.?(?:\s?p\.?\s?[mqsa]\.?)?|per annum|annually|annual)?\s*(?:\(?fixed(?: rate)?\)?)?\s*(?:\(?payable (?:monthly|quarterly|half[- ]?yearly|semi[- ]?annually|annually|yearly|every (?:month|quarter|half[- ]?year|year))\)?)?\.?$/i);
    if (m) return +m[1] <= 40 ? { coupon: +m[1] } : {}; var h = holder(t); if (h) return h;
    return /[a-z]{3}|\+|\//i.test(t) && !/^(na|n\.a\.?|nil|not applicable)$/i.test(t) ? { variable: true } : {};
  }
  // "8.12% for Category I and II, 8.32% for Category III", "7.53% (if held by RII, else 7.28%)": a fixed coupon that depends on the holder.
  // Returns { rates, cond } with NSDL's own wording, and a coupon only when one rate is named. Null when the text is something else.
  var WHO = /\bCAT(?:[AE]GOR(?:Y|IES)|G)?\b|\bRI{1,2}s?\b|\bRETAIL\b|\bINDIVIDUALS?\b|\bHNIS?\b|\bQIBS?\b|\bHELD BY\b|\bELSE\b|REFER REMARK/i, FLOATS = /RESET|LINKED|MIBOR|MCLR|REPO|BASE RATE|BENCHMARK|T-?\s?BILL|NIFTY|SENSEX|INDEX|LENDER|BPS|BASIS/i;
  function holder(v, name) {
    var t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(), r = [], m, re = /(^|[^\w.])(\d{1,2}(?:\.\d{1,4})?)\s?(%|per ?cent|(?=\s(?:for )?cat))/gi; if (!WHO.test(t) || FLOATS.test(t)) return null; t = t.replace(/([IV]+)\s*-\s*(?=\d)/gi, '$1 '); // "Cat-III-8.32%"
    while ((m = re.exec(t))) { var x = +m[2]; if (r.length && x < 1.5 && /addi|extra|more/i.test(t)) x = Math.round((r[0] + x) * 1e4) / 1e4; if (x >= 1.5 && x <= 25 && r.indexOf(x) < 0) r.push(x); }
    if ((m = /(?:^|\s)(\d{1,2}(?:\.\d{1,4})?)\s?\/\s?(\d{1,2}(?:\.\d{1,4})?) (?:BD|NCD|LOA|DB)\b/i.exec(name || ''))) [+m[1], +m[2]].forEach(function (x) { if (x >= 1.5 && x <= 25 && r.indexOf(x) < 0) r.push(x); });
    if (!r.length) return null; var o = { rates: r, cond: condition(String(v).replace(/\s+/g, ' ').trim(), r[0]) }; if (r.length === 1) o.coupon = r[0]; return o;
  }
  // The part of a long bond description that says who gets which rate, in NSDL's own words.
  function condition(t, rate) {
    if (t.length <= 110 && !/REDEEMABLE|DEBENTURE/i.test(t)) return t; var m = /\(([^()]{3,200})\)/g, x; while ((x = m.exec(t))) if (WHO.test(x[1])) return rate + '% (' + x[1].trim() + ')';
    x = /\bCAT(?:[AE]GOR(?:Y|IES)|G)?\b[\s.\-]*[IVX]+(?:\s*(?:,|&|AND|TO|\/)\s*[IVX]+)*(?![A-Z])/i.exec(t); return x ? rate + '% (' + x[0].trim() + ')' : t.slice(0, 160);
  }
  // Only a grade in the rating scale counts as rated. D is default.
  var NAME = /\b(?:SUB[- ]?)?(?:CLASS|SERIES|TRANCHE|OPTION|GROUP|STRPP|NCD)\s*-?\s*[A-Z0-9]{1,3}(?:\s*[-\/]\s*[A-Z0-9]{1,3})?(?:(?:\s*,\s*[A-Z0-9]{1,3})*\s*(?:&|AND|TO)\s*[A-Z0-9]{1,3})?\b/g; // Class D, Series IV-D, Series A, B and D
  // A letter after Class or Series is a name, not a grade: "AA+ (Class D)". Where that reading drops a D, check says so and the RM is asked.
  function judge(v) {
    var t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(), U = t.toUpperCase();
    if (!t || /^[-–.\s]+$/.test(t)) return {};
    U = U.replace(/\b(NO|NOT IN|NIL|WITHOUT( ANY)?|RISK OF)\s+DEFAULT\b/g, ' '); var noName = U.replace(NAME, ' '), D1 = /(?:^|[^A-Z])D(?=$|[^A-Z0-9])/, ANY = /(?:^|[^A-Z])(AAA|AA|A|BBB|BB|B|C|D)\s?[+\-]?(?=$|[^A-Z0-9])/;
    if (/DEFAULT|(?:^|[^A-Z0-9])(SD|RD|LD)(?=$|[^A-Z0-9])|MLD[\s\-\]]*(?:\[?ICRA\]?\s*)?D(?:EMR|R)?(?=$|[^A-Z0-9])|(CRISIL|CARE|ICRA|\bIND|BWR|BRICKWORK|ACUITE|IVR|INFOMERICS)\]?D(?=$|[^A-Z0-9])/.test(U) || D1.test(ANY.test(noName) ? noName : U)) return { rated: !/WITHDRAWN|SUSPENDED/.test(U), rating: t, def: true }; // kept even beside withdrawn, unrated or pending
    var o = gradeOf(t, U); if (D1.test(U)) o.check = true; return o;
  }
  function gradeOf(t, U) {
    var none = /^(NR|NA|N\.A\.?|N\/A|NIL|NONE|NO|NOT APPLICABLE)$/.test(U) || /NOT RATED|UNRATED|UN-RATED|NOT A RATED/.test(U), g = [], re = /(?:^|[^A-Z])(AAA|AA|A|BBB|BB|B|C|D)\s?[+\-]?(?=$|[^A-Z0-9])/g, m, named = U.replace(NAME, ' '), live = (/(?:^|[^A-Z])(AAA|AA|A|BBB|BB|B|C|D)\s?[+\-]?(?=$|[^A-Z0-9])/.test(named) ? named : U).replace(/\((CE|SO|FA|R)\)/g, '').replace(/\([^)]*WITHDRAWN[^)]*\)/g, '');
    if (/\bD\b[^,;]*WITHDRAWN/.test(U) && !/[^A-Z](AAA|AA|A|BBB|BB|B)[+\-]?(?=$|[^A-Z0-9])/.test(live)) return { rated: false, def: true };
    if (/WITHDRAWN|SUSPENDED/.test(live)) return { rated: false }; while ((m = re.exec(live))) g.push(m[1]);
    if (/AWAITED|PENDING|CATEGORY|UNDER PROCESS/.test(live) || (none && !g.some(function (x) { return x.length > 1; }))) return none ? { rated: false } : {}; if (!g.length) return {};
    return g.indexOf('D') >= 0 ? { rated: true, rating: t, def: true } : { rated: true, rating: t };
  }
  // Each agency's line is judged alone; a withdrawn one is dropped. "Unrated" only when none is left and something said withdrawn or unrated.
  // Reads "CRISIL AAA/Stable, CARE WITHDRAWN", NSDL's "ICRA A+/Positive (16-12-2026)" and NSE's "AA/Stable/, AA/Stable/ | CRISIL, ICRA".
  var AGENCY = [['CRISIL', /\bCRISIL\b/i], ['ICRA', /\bICRA\b/i], ['CARE', /\bCARE\b/], ['India Ratings', /\bIRRPL\b|\bINDIA RATINGS?\b|\bIND\b/i], ['Infomerics', /\bIVR(?:PL)?\b|\bINFOMERICS\b/i], ['Acuite', /\bACUITE\b/i], ['SMERA', /\bSMERA\b/i], ['Brickwork', /\bBWR\b|\bBRICKWORKS?\b/i], ['Fitch', /\bFI?T?CH\b/i]];
  function agencyOf(s) { for (var i = 0; i < AGENCY.length; i++) if (AGENCY[i][1].test(s)) return AGENCY[i][0]; return ''; }
  function cut(s) { var o = [''], d = 0; String(s).split('').forEach(function (c) { if (c === '(') d++; else if (c === ')') d = Math.max(0, d - 1); if (!d && (c === ',' || c === ';')) o.push(''); else o[o.length - 1] += c; }); return o.map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(Boolean); }
  function ratingOf(v) {
    var t = String(v == null ? '' : v).replace(/\s+/g, ' ').replace(/(MLD)(?=(?:AAA|AA|A|BBB|BB|B|C)[+\-]?(?:[^a-z]|$))/gi, '$1 ').trim(), bar = t.lastIndexOf('|'), who = bar >= 0 ? cut(t.slice(bar + 1)) : [], list = bar >= 0 ? t.slice(0, bar).trim() : t, out = { lines: [], grades: [] }, none = false; if (!list) return {};
    var series = (list.toUpperCase().match(NAME) || []).some(function (x) { return /,/.test(x); }), items = series ? [list] : cut(list); // "Series A, B and D" is one name
    items.forEach(function (x, i) {
      var j = judge(x), agency = agencyOf(x) || (who.length ? agencyOf(who[who.length === items.length ? i : 0]) || who[who.length === items.length ? i : 0] : ''); if (j.check) out.check = true; if (j.def) out.def = true; if (j.rated === false && !j.def) { none = true; return; } if (!j.rating) return;
      var on = /\((\d{1,2}[-\/.](?:\d{1,2}|[a-z]{3})[-\/.]\d{4})\)/i.exec(x), day = on ? isoDate(on[1]) : '', a = AGENCY.filter(function (z) { return z[0] === agency; })[0];
      var s = x.replace(on ? on[0] : /$^/, ' ').replace(/\(\s*\)/g, ' ').replace(/\b(?:CREDIT )?RATINGS? (?:AND RESEARCH |INDIA )?(?:LIMITED|LTD\.?|PRIVATE LIMITED|PVT\.? LTD\.?)/gi, ' ').replace(/\(ISSUER NOT COOPERATING\*?\)/gi, '(issuer not cooperating)').replace(/\/\s*(?:No Outlook|-)?\s*(?=$|[(,])/gi, ' ').replace(/(\/[a-z ]+?)\s*\1\b/gi, '$1').replace(/\/\s*(stable|positive|negative|developing)\b/gi, function (z, w) { return '/' + w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); });
      if (a && a[1].test(s)) s = s.replace(a[1], ' '); s = s.replace(/^[\s\[\]\-:]+|[\s\-:]+$/g, '').replace(/^\]\s*/, '').replace(/\s+/g, ' ').trim(); var pro = /\bprovisional\b/i.test(s); if (pro) s = s.replace(/\bprovisional\b/i, ' ').replace(/\s+/g, ' ').trim();
      var g = /(?:^|[^A-Z])(AAA|AA|A|BBB|BB|B|C|D)\s?([+\-]?)(?=$|[^A-Z0-9])/.exec((s.toUpperCase().replace(NAME, ' ') + ' ').replace(/PP[- ]?MLD/g, ' ')), show = [pro ? 'Provisional' : '', agency, s].filter(Boolean).join(' ') + (day ? ' (' + pad(+day.slice(8)) + '-' + Object.keys(M)[+day.slice(5, 7) - 1].replace(/^./, function (c) { return c.toUpperCase(); }) + '-' + day.slice(0, 4) + ')' : '');
      if (out.lines.some(function (l) { return l.show === show; })) return; out.lines.push({ agency: agency, grade: g ? g[1] + g[2] : '', on: day, show: show }); if (g && out.grades.indexOf(g[1] + g[2]) < 0) out.grades.push(g[1] + g[2]);
    });
    if (out.lines.length) { out.rated = true; out.rating = out.lines.map(function (l) { return l.show; }).join(', '); } else if (none) out.rated = false; else if (!out.def) return out.check ? { check: true } : {}; return out;
  }
  // The heading matters: "Yes" under "Unlisted (Y/N)" means unlisted.
  function listedOf(v, heading) {
    var h = String(heading || '').toLowerCase(), t = String(v == null ? '' : v).toLowerCase().replace(/[^a-z ]/g, '').trim(); if (/^(unlisted|un listed|non ?listed|not listed|delisted|de ?listed)\b/.test(t)) return false; if (/propos|delist|date|to be/.test(h)) return null;
    var pos = /^(l|listed)$/.test(t), neg = /^(u|ul|unlisted|not listed)$/.test(t), yes = /^(y|yes)$/.test(t), no = /^(n|no)$/.test(t), inv = /unlisted/.test(h) && !/listed\s*\/\s*unlisted|unlisted\s*\/\s*listed|listed or unlisted/.test(h);
    if (pos) return true; if (neg) return false; if ((yes || no) && /listed/.test(h) && !/\//.test(h.replace(/y\s*\/\s*n|yes\s*\/\s*no/g, ''))) return inv ? no : yes; return null;
  }
  function clean(o) { for (var k in o) if (o[k] == null || o[k] === '' || o[k] === '-' || o[k] === 'NA' || o[k] === 'N.A.') delete o[k]; return o; }
  function isBond(isin) { return /^INE[A-Z0-9]{4}(?:0[789]|[A-Z][78]|11|24)[A-Z0-9]{2}\d$/.test(isin); } // 07, 08, 09, A7, B7, C7 and so on are debentures and bonds, 24 municipal bonds; 14 is CP, 16 is CD, 01 is equity
  var CONV = 'conver[a-z]{0,5}ble', NONCONV = new RegExp('\\bnon(?:&[nm]dash;|[\\s\\-\\u2010-\\u2015_.])*[a-z]?' + CONV, 'gi'); // NSDL's own spellings include "convertable", "convertiable" and "non oconvertible"
  function nonConvertible(s) { return String(s || '').search(NONCONV) >= 0; }
  function isConvertible(s) { var t = String(s || '').replace(NONCONV, ' '); return new RegExp('\\b(CCD|OCD|PCD|FCD|OFCD|OPCD|FCCB|CCB|OCB)S?\\b|' + CONV, 'i').test(t); }
  // UNLISTED, UN-LISTED, NOT LISTED -> false; LISTED -> true; neither -> null.
  function listedWord(s) { s = String(s || ''); return /unlisted|\b(?:un|non)[\s-]*listed\b|\bnot\s+(?:to be\s+)?listed\b/i.test(s) ? false : /\blisted\b/i.test(s) ? true : null; }
  // 31-12-9999, 2999 or 2100 stands for "no maturity date".
  function farOff(raw, from) { var y = (String(raw == null ? '' : raw).match(/(?:^|\D)(\d{4})(?:$|\D)/) || [])[1], f = +String(from || '').slice(0, 4) || new Date().getUTCFullYear(); return !!y && +y > f + 60; }
  // A bond is issued with a round face value. 6,92,307.68 or 99,250 is what is left after a part repayment.
  function oddFace(x) { return x > 0 && (x % 1 !== 0 || (x >= 1000 && x % 500 !== 0)); }

  // "... SR-III 8.05 NCD 24JL32 FVRS1000": coupon, maturity and face value written into the NSDL short name.
  function decode(desc) {
    var t = String(desc || '').toUpperCase().replace(/\s+/g, ' ').trim(), o = {}, KIND = '(?:NCDS?|BDS?|LOA|DB|DEB)';
    var c = t.match(new RegExp('(\\S+ )?(?:^|\\b)(\\d{1,2}(?:\\.\\d{1,4})?)%? ' + KIND + '\\b')), d = t.match(new RegExp(KIND + '\\s*(\\d{2})([A-Z]{2})(\\d{2})(?!\\d)')), f = t.match(/FV\s?RS\.?\s?(\d+(?:,\d{2,3})*(?:\.\d+)?)\s?(LACS?|LAKHS?|CR\b|L(?=LOA|\b))?/);
    if (c) { var before = t.slice(0, t.indexOf(c[0]) + c[0].length).replace(new RegExp('(\\d{1,2}(?:\\.\\d{1,4})?)%? ' + KIND + '$'), '').trim(); if (+c[2] >= 1 && +c[2] < 30 && !/(^|[\s-])(SR|SER|SERIES|TR|TRANCHE|TRNCH|OPT|OPTION|CAT|CATG|CTG|CATEGORY|NO|STRPP|TIER|ISSUE)\.?-?$|[\/+&,-]$/.test(before)) o.coupon = +c[2]; }
    if (d && M2[d[2]]) { var i = ymd(2000 + +d[3], M2[d[2]], +d[1]); if (i) o.maturity = i; }
    if (f) { var x = +f[1].replace(/,/g, '') * (/^CR/.test(f[2] || '') ? 1e7 : f[2] ? 1e5 : 1); if (x >= 10 && x <= 1e8) o.face = x; }
    return o;
  }

  // One table row -> bond. Columns are found by heading, the ISIN by its shape, so a moved column does not matter.
  var COL = [['isin', /^isin( ?(no|number|code)\.?)?$/], ['skip0', /issuer.*(type|nature|address|former|category)|(type|nature|category) of issuer|temporary/], ['skip', /(part|partial|early|first|call|put|opening|closing|record).*(redemption|date)|proposed|delist/], ['agency', /rating agency|agency name/], ['ratingDate', /date of rating|rating date/], ['rating', /rating/], ['freq', /frequency/], ['allot', /allotment|issue date/], ['skip2', /(redemption|conversion).*(amount|amt|premium|price|value|ratio|type)|residual/], ['maturity', /maturity|redemption|conversion/], ['listed', /listed|listing status/], ['temp', /temporary/], ['price', /issue price/], ['size', /size|amount|quantity/], ['face', /face ?value/], ['basis', /coupon (basis|type)|interest rate type/], ['coupon', /^coupon( rate)?( ?\(.*\)| ?%| ?\/ ?type( ?\(.*\))?)?$|rate of interest|^interest rate(?! type)/], ['mode', /mode/], ['issuer', /issuer|name of.*company|company name|^company$|^name$/], ['desc', /description|instrument name|security name/], ['status', /status/]];
  function columns(cells) {
    var m = { heads: [] };
    cells.forEach(function (h, i) {
      h = String(h == null ? '' : h).split(' / Primary').pop().replace(/^.*Primary Issuance Data for[^/]*\/ /i, '').replace(/\s+/g, ' ').trim().toLowerCase(); m.heads[i] = h;
      if (/(first|next) interest/.test(h)) { if (m.anchor == null) m.anchor = i; return; }
      for (var k = 0; k < COL.length; k++) if (COL[k][1].test(h)) { if (m[COL[k][0]] == null) m[COL[k][0]] = i; break; }
    });
    m.width = cells.length; m.unit = /crore|\bcrs?\b/.test(m.heads[m.face] || '') ? 1e7 : /lakh|lac/.test(m.heads[m.face] || '') ? 1e5 : 1; return m;
  }
  function table(rows) {
    var out = {}, cols = null, used = null; rows = rows || [];
    var idAt = function (r) { return r.findIndex(function (x) { return /^IN[A-Z0-9]{9}\d$/.test(String(x == null ? '' : x).trim()); }); };
    rows.forEach(function (r) {
      var at = cols && cols.isin != null && /^IN[A-Z0-9]{9}\d$/.test(String(r[cols.isin] == null ? '' : r[cols.isin]).trim()) ? cols.isin : idAt(r);
      if (at < 0) { if (r.length > 3 && r.some(function (x) { return /(^|\/ )\s*isin\b/i.test(String(x == null ? '' : x).trim()); })) { cols = columns(r); cols.us = {}; } return; }
      if (!cols || r.length !== cols.width) return; // a row of another length has shifted columns
      var id = String(r[at]).trim(), raw = function (k) { return cols[k] == null || cols[k] === at ? '' : r[cols[k]]; }, v = function (k) { var x = raw(k); return String(x == null ? '' : x).replace(/\s+/g, ' ').trim(); };
      if (!isBond(id) || /redeem|matured|extinguish|delet|cancel/i.test(v('status'))) return;
      ['maturity', 'allot'].forEach(function (k) { var x = cols.us[k] = cols.us[k] || { us: 0, eg: '' }; if (/^\d{1,2}[\/-](1[3-9]|2\d|3[01])[\/-]\d{2,4}/.test(v(k))) { x.us++; x.eg = v(k); } x.n = (x.n || 0) + 1; }); used = cols;
      var dd = decode(v('desc')), cp = couponOf(typeof raw('coupon') === 'number' ? raw('coupon') : v('coupon')), chk = [], how = {}, face = num(raw('face')), rt = cols.rating == null ? {} : ratingOf(v('rating'));
      var o = { issuer: v('issuer'), desc: v('desc'), coupon: cp.coupon, variable: cp.variable, maturity: isoDate(v('maturity')), allot: isoDate(v('allot')), face: face ? face * cols.unit : null, rates: cp.rates, cond: cp.cond, freq: freqOf(v('freq'), how), anchor: isoDate(v('anchor')), rated: rt.rated, rating: rt.rating, def: rt.def };
      if (o.rating && v('agency') && !/^(na|n\.a\.?|nil|-)$/i.test(v('agency'))) o.rating += ' | ' + v('agency');
      if (cp.rates) { var hr = holder(cp.cond, v('desc')); o.rates = hr.rates; o.coupon = hr.coupon; }
      if (/variable|float|mibor|linked|step/i.test(v('basis')) || /\b(?:RR|BR|VR) ?(?:NCDS?|BDS?|LOA|DB)\b/.test(v('desc').toUpperCase())) o.variable = true; // reset rate, benchmark rate, variable rate
      if (farOff(v('maturity'), o.allot)) { o.maturity = ''; if (!dd.maturity || farOff(dd.maturity, o.allot)) o.perpetual = true; } // a date in the name wins over the placeholder
      if (o.coupon == null && !o.variable && !o.rates && !v('coupon') && dd.coupon != null) { o.coupon = dd.coupon; chk.push('coupon'); }
      if (!o.maturity && dd.maturity && !o.perpetual) { o.maturity = dd.maturity; chk.push('maturity'); }
      if (!o.face && dd.face) { o.face = dd.face; chk.push('face'); } if (!o.face && num(v('price')) >= 100) { o.face = num(v('price')); chk.push('face'); }
      if (cols.listed != null) o.listed = listedOf(v('listed'), cols.heads[cols.listed]);
      if (isConvertible(v('desc'))) o.cvt = true; if (!o.maturity && /perpetual|\bPERPT?\b|\bPDI\b|additional tier|\bAT[ -]?1\b/i.test(v('desc') + ' ' + v('maturity'))) o.perpetual = true;
      if (o.freq != null && how.unsure) chk.push('freq'); if (chk.length) o.chk = chk; clean(o); var e = out[id];
      if (!e) { out[id] = o; return; }
      ['coupon', 'maturity', 'face'].forEach(function (k) { if (e[k] == null) { if (o[k] != null) e[k] = o[k]; } else if (o[k] != null && o[k] !== e[k]) { delete e[k]; e.dup = (e.dup || []).concat(k); } }); (e.dup || []).forEach(function (k) { delete e[k]; }); // two rows that disagree: leave it to the RM
      if (e.freq == null && o.freq != null && (o.chk || []).indexOf('freq') >= 0) e.chk = (e.chk || []).concat('freq'); if (o.rating && o.rating !== e.rating) { e.rating = e.rating ? e.rating + ', ' + o.rating : o.rating; e.rated = true; } if (o.def) e.def = true; if (o.variable) e.variable = true; if (o.cvt) e.cvt = true;
      if (o.listed != null && e.listed != null && o.listed !== e.listed) delete e.listed; else if (e.listed == null && o.listed != null) e.listed = o.listed; ['issuer', 'allot', 'freq', 'anchor'].forEach(function (k) { if (e[k] == null && o[k] != null) e[k] = o[k]; });
    });
    if (used) Object.keys(used.us).forEach(function (k) { var x = used.us[k]; if (x.us / x.n > 0.25) throw new Error('dates in "' + used.heads[used[k]] + '" look month-first, for example ' + x.eg); });
    Object.keys(out).forEach(function (k) { delete out[k].dup; }); return out;
  }
  // A whole file that looks wrong is refused, and yesterday's file stays.
  function sane(map, prev, known, reread) { // known: the fields this file should hold. reread: the reader was corrected, so values may differ, but a column may still not go missing
    var ks = Object.keys(map), cs = ks.map(function (k) { return map[k].coupon; }).filter(function (c) { return c > 0; }).sort(function (a, b) { return a - b; }), mid = cs[Math.floor(cs.length / 2)];
    if (cs.length > 20 && (mid < 2 || mid > 20)) throw new Error('coupons look wrong: the middle value is ' + mid + '%');
    if (!reread) ['coupon', 'maturity', 'face'].forEach(function (f) { var n = 0, d = 0; ks.forEach(function (k) { if (prev && prev[k] && prev[k][f] != null && map[k][f] != null) { n++; if (f === 'face' ? map[k][f] > prev[k][f] || map[k][f] <= prev[k][f] * 0.2 : prev[k][f] !== map[k][f]) d++; } }); if (n > 50 && d / n > 0.05) throw new Error(f + ' changed for ' + d + ' of ' + n + ' bonds'); });
    (known || ['issuer', 'coupon', 'maturity', 'face', 'rating', 'listed', 'freq', 'allot', 'cvt', 'perpetual', 'variable']).forEach(function (f) { var n = 0, d = 0; ks.forEach(function (k) { if (prev && prev[k] && prev[k][f] != null) { n++; if (map[k][f] == null && !(f === 'coupon' && (map[k].variable || map[k].rates)) && !(f === 'maturity' && map[k].perpetual) && !(f === 'rating' && map[k].rated === false)) d++; } }); if (n > 50 && d / n > (reread ? 0.2 : 0.05)) throw new Error(f + ' is now empty for ' + d + ' of ' + n + ' bonds; a column may have changed'); });
    return map;
  }
  function htmlRows(html) {
    var dec = function (s) { return s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim(); };
    return (String(html).match(/<tr[\s>][\s\S]*?(?=<tr[\s>]|<\/table|$)/gi) || []).map(function (tr) { return (tr.match(/<t[dh][\s>][\s\S]*?(?=<t[dh][\s>]|<\/tr|$)/gi) || []).map(dec); }).filter(function (r) { return r.length; });
  }
  // NSDL India Bond Info page, as HTML or as text copied from the browser.
  function parseNsdl(body) {
    var t = String(body).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' '), g = function (re) { var m = t.match(re); return m ? m[1].trim() : ''; };
    if (!/Coupon Rate/i.test(t)) return {};
    var d = '(\\d{1,2}[-\\/](?:[A-Za-z]{3}|\\d{1,2})[-\\/]\\d{4})', fr = g(/Frequency of (?:the )?Interest Payment(?: with specified dates)?\W*(.{3,120}?)(?=\s+(?:Scheduled|Put Option|Call Option|Date of|Tenure|Actual|Issue|Mode of|Type of|Whether|Indicate|Coupon|Redemption|Day Count)\b|\s*$)/i), sh = g(/Instrument Description\s*\(short\)\W*(.+?)\s*ISIN\b/i), basis = g(/Coupon Basis\W*([A-Za-z0-9 \-]+?)\s*(?:Whether|Coupon Rate|Coupon Type)/i), rt = g(/instrument is rated\W*(Yes|No)\b/i), dd = decode(sh), chk = [], how = {};
    var cp = couponOf(g(/Coupon Rate\s*:*\s*(.{1,120}?)\s*(?=Details of Variable|Seniority|Day Count|Step up|Redemption|Date of|Frequency|Whether|Face Value|Tenure|Tenor|Issue|Coupon|Type of|Instrument|Put|Call|Mode|Indicate|$)/i)), face = num(g(/Face Value \(per instrument\)\W*([\d,.]+\d)/i));
    var o = { isin: g(/\bISIN\W*(IN[A-Z0-9]{9}\d)\b/), issuer: g(/Issuer Name\W*(.+?)\s*Issuer Former Name/i), face: face, coupon: cp.coupon, variable: cp.variable, desc: sh,
      maturity: isoDate(g(new RegExp('Redemption Date\\s*\\/\\s*Last Conversion Date\\W*' + d, 'i'))) || isoDate(g(new RegExp('Date of Maturity\\W*' + d, 'i'))), allot: isoDate(g(new RegExp('Date of Allotment\\W*' + d, 'i'))), freq: freqOf(fr, how) };
    if (!o.face && dd.face) { o.face = dd.face; chk.push('face'); } if (!o.maturity && dd.maturity) { o.maturity = dd.maturity; chk.push('maturity'); }
    if (/zero/i.test(basis)) { o.coupon = 0; o.freq = 0; delete o.variable; } else if (basis && !/^fixed/i.test(basis)) o.variable = true;
    if (/Step up \/ Step down coupon basis\W*Step (Up|Down)\b(?!\s*\/)/i.test(t)) o.stepped = true;
    if (/perpetual in nature\W*Yes/i.test(t)) o.perpetual = true; if (rt) o.rated = /yes/i.test(rt); if (isConvertible(sh) || /Type of Convertibility[^:]{0,60}:+\s*(Fully|Partly|Optionally|Compulsorily)/i.test(t)) o.cvt = true;
    if (o.freq != null && how.unsure) chk.push('freq'); if (chk.length) o.chk = chk; return clean(o);
  }

  // Compact storage, one bond a line, so that Git keeps only the lines that change.
  var F = ['issuer', 'coupon', 'maturity', 'face', 'freq', 'allot', 'anchor', 'rating', 'rated', 'listed', 'def', 'variable', 'stepped', 'cvt', 'perpetual', 'chk', 'first', 'rates', 'cond'];
  function pack(map) { return { fields: F, rows: Object.keys(map).sort().map(function (k) { var o = map[k], r = [k].concat(F.map(function (f) { var v = o[f]; return v == null ? 0 : v === false ? -1 : v === 0 ? '0' : v; })); while (r[r.length - 1] === 0) r.pop(); return r; }) }; }
  function unpack(p) { var out = {}; if (!p || !p.fields || p.names) return out; (p.rows || []).forEach(function (r) { var o = {}; p.fields.forEach(function (f, i) { var v = r[i + 1]; if (v === undefined || v === 0) return; o[f] = v === '0' ? 0 : v === -1 ? false : v; }); out[r[0]] = o; }); return out; }
  return { isoDate: isoDate, num: num, agencyOf: agencyOf, freqOf: freqOf, couponOf: couponOf, ratingOf: ratingOf, holder: holder, listedWord: listedWord, nonConvertible: nonConvertible, farOff: farOff, oddFace: oddFace, listedOf: listedOf, clean: clean, isBond: isBond, isConvertible: isConvertible, decode: decode, table: table, sane: sane, htmlRows: htmlRows, parseNsdl: parseNsdl, pack: pack, unpack: unpack };
});
