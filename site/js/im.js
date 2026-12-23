/* Reads bond terms and the cashflow table out of IM / KID text, or out of a pasted table. Input: pages -> array of text lines.
   A value is filled only when the document gives one clear answer. Two answers, or a table that does not add up, are reported instead. */
(function (root, factory) { var api = factory(typeof module === 'object' && module.exports ? require('./engine.js') : root.BondEngine); if (typeof module === 'object' && module.exports) module.exports = api; else root.ImReader = api; })(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  var MO = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  var DATE = new RegExp('\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2}\\s?(?:st|nd|rd|th)?[\\s\\-\\/.,]*' + MO + '[\\s\\-\\/.,]*(?:\\d{4}|\\d{2}(?!,?\\s+20\\d\\d\\b(?![,.]\\d)))\\b|\\b' + MO + '\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b|\\b\\d{1,2}[\\/\\-.]\\d{1,2}[\\/\\-.](?:\\d{4}|\\d{2})\\b', 'gi');
  function dates(s) { var out = []; (String(s).match(DATE) || []).forEach(function (x) { var d = E.parseDate(x); if (d != null) out.push({ raw: x, d: d }); }); return out; }
  function bare(s) { // drops "1st Coupon", "Coupon 12", "Sr. No. 3", when real numbers remain
    var t = String(s).replace(DATE, ' '), u = t.replace(/\b\d{1,3}\s?(?:st|nd|rd|th)\b/gi, ' ').replace(/\b(?:coupon|instal+ment|payment|sr|s|no|row|cash ?flow)s?\b\.?\s*(?:no\b\.?\s*)?[-#:]?\s*\d{1,3}(?![\d,.]*\d)/gi, ' '); return /\d/.test(u) ? u : t;
  }
  function nums(s) { return (bare(s).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(function (x) { return +x.replace(/,/g, ''); }).filter(isFinite); }
  function money(x) { return Number(x).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }

  var NOT = /default|penal|overdue|additional interest|further interest|early|accelerat|prepay|call|put option|pay[\s-]?in|opening|closing|bid|step|effective yield|record/i;
  var LABELS = [/coupon(?:\s*\/\s*dividend)?\s*rate|rate of interest|interest\s*rate/i, /date\s*of\s*allotment/i, /(?:maturity|redemption)\s*date|date\s*of\s*(?:maturity|redemption)/i, /face\s*value/i, /payment\s*frequency/i, /\bisin\b/i, /tenor|tenure/i, /amount/i];
  function read(pages, wantIsin) {
    var L = []; pages.forEach(function (p, i) { p.forEach(function (t) { L.push({ t: t.replace(/\s+/g, ' ').trim(), p: i + 1 }); }); });
    // A line holding several labels is the heading of a table of other issues, not a term of this one.
    L.forEach(function (l) { l.head = LABELS.filter(function (r) { return r.test(l.t); }).length > 2; });
    var fields = {}, conflicts = {}, flags = {};
    // value(text) returns { all: [values], bad } for the words after the label
    function find(k, label, value, span) {
      var hits = [];
      L.forEach(function (l, i) {
        if (l.head) return; var m = l.t.match(label); if (!m || NOT.test(l.t.slice(Math.max(0, m.index - 30), m.index + m[0].length))) return;
        var txt = l.t.slice(m.index + m[0].length), v = value(txt);
        for (var j = 1; !v.length && j <= (span || 2) && L[i + j] && !L[i + j].head; j++) { if (LABELS.some(function (r) { return r.test(L[i + j].t); })) break; txt += ' ' + L[i + j].t; v = value(txt); }
        v.filter(function (x, n) { return v.indexOf(x) === n; }).forEach(function (x) { hits.push({ v: x, page: l.p }); });
      });
      var c = {}, o = []; hits.forEach(function (h) { var e = c[h.v]; if (!e) { e = c[h.v] = { v: h.v, page: h.page, n: 0 }; o.push(e); } e.n++; }); o.sort(function (a, b) { return b.n - a.n; });
      if (!o.length) return; if (o[1] && o[1].n * 2 > o[0].n) conflicts[k] = o.slice(0, 4); else fields[k] = { v: o[0].v, page: o[0].page };
    }
    var someDates = function (n) { return function (s) { var out = [], m, re = new RegExp(DATE.source, 'gi'); while ((m = re.exec(s.slice(0, n + 40))) && m.index < n) { var d = E.parseDate(m[0]); if (d != null) out.push(E.iso(d)); } return out; }; }; // a date that starts inside the limit is read whole
    var FLOAT = /t[\s-]?bills?|mibor|mclr|repo\b|benchmark|reference rate|spread|floating|variable|reset|linked/i;
    find('coupon', /coupon(?:\s*\/\s*dividend)?\s*rate|rate of interest|interest\s*rate/i, function (s) {
      var t = s.slice(0, 130), out = [], re = /(\d{1,2}(?:\.\d{1,4})?)\s*(?:%|per\s?cent)/gi, m; if (FLOAT.test(t.slice(0, 100)) && !/fixed/i.test(t.slice(0, 40)) && /\d/.test(t)) { flags.variable = true; return []; }
      while ((m = re.exec(t))) if (+m[1] > 0 && +m[1] < 40) out.push(+m[1]); return out;
    });
    find('freq', /(?:coupon|interest)(?:\s*\/\s*dividend)?\s*payment\s*frequency|frequency\s*of\s*(?:the\s*)?interest\s*payment/i, function (s) {
      s = s.slice(0, 70); var c = [[2, /half[\s-]*year\w*|semi[\s-]*annual\w*/i], [4, /\bquarterly\b/i], [12, /\bmonthly\b/i], [1, /\bannual(?:ly)?\b|\byearly\b/i]], o = [];
      c.forEach(function (x) { if (x[1].test(s)) { o.push(x[0]); s = s.replace(x[1], ' '); } }); return o;
    });
    find('allot', /deemed\s*date\s*of\s*allotment|date\s*of\s*allotment/i, someDates(70));
    find('maturity', /(?:maturity|redemption)\s*date|date\s*of\s*(?:maturity|redemption)/i, function (s) { return someDates(60)(s).filter(function (v) { return !fields.allot || E.parseDate(v) > E.parseDate(fields.allot.v) + 6; }); });
    find('face', /face\s*value/i, function (s) { var m = s.slice(0, 90).match(/(?:rs\.?|inr|₹)\s*([\d,]+)(?!\s*(?:lakh|lac|crore|cr\b))/i), v = m && +m[1].replace(/,/g, ''); return v >= 10 ? [v] : []; });
    L.forEach(function (l) { // record date sits among the words NOT excludes, so it is read on its own
      if (fields.recordDays || !/record\s*date/i.test(l.t)) return; var m = l.t.match(/(\d{1,2})\s*(?:\([a-z\s-]+\)\s*)?(?:calendar\s*)?days?\s*(?:prior|before|preceding)/i); if (m) fields.recordDays = { v: +m[1], page: l.p };
    });
    var all = L.map(function (l) { return l.t; }).join(' '), isins = {};
    if (/(?:redeem|repa[iy]|redemption|amorti[sz])[^.]{0,80}\b(?:equal|\d+|two|three|four|five|six|eight|ten|twelve)\b[^.]{0,30}instal/i.test(all) || /amorti[sz]ing (?:bond|debenture|ncd)|staggered redemption(?!\s*:?\s*(?:not applicable|n\.?a|nil))/i.test(all)) flags.instalments = true;
    (all.match(/\bIN[A-Z0-9]{9}\d\b/g) || []).forEach(function (x) { if (E.isinValid(x) && E.kindOf(x) === 'corp') isins[x] = (isins[x] || 0) + 1; });
    return { fields: fields, conflicts: conflicts, flags: flags, isins: Object.keys(isins).sort(function (a, b) { return isins[b] - isins[a]; }), hasIsin: !wantIsin || !!isins[wantIsin], pages: pages.length, textChars: all.length, lines: L };
  }

  // The serial number at the start of a line, if there is one. "8 October 2027" starts with a day, "1 October 8, 2027" with a serial number.
  var MDY = new RegExp('^' + MO + '\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b', 'i'), MON1 = new RegExp('^(?:st|nd|rd|th)?[\\s\\-\\/.,]*' + MO + '\\b', 'i');
  function serial(l) { var m = String(l).match(/^\s*(\d{1,3})(?:[\s.)|]+|$)/), rest = m ? l.slice(m[0].length) : ''; return m && (MDY.test(rest) || !MON1.test(rest)) ? +m[1] : null; }

  /* Works out what each number in a cashflow table is, from the bond's own terms.
     t: { allot, maturity, face, coupon, freq, steps, redemption, anchor, firstIP, holidays }
     Every sensible reading is tried: one bond or the whole issue; due dates or payment dates. A reading counts only if each number is explained
     (interest, principal, total, days, balance), each interest amount fits the coupon, and the principal comes to exactly the face value. */
  function structure(raw, t) {
    var a = t.allot, m = t.maturity, face = t.face, step = t.freq ? 365 / t.freq : 0, cal = E.makeCalendar(t.holidays), steps = t.steps || [], problems = [], best = null;
    var T = { coupon: t.coupon, steps: steps }, rate = function (d) { var c = t.coupon; steps.forEach(function (s) { if (s.from <= d) c = s.rate; }); return c; };
    var L = []; raw.forEach(function (r) {
      var ds = r.dates.slice(), before = L.length ? L[L.length - 1].d : a; while (ds.length > 1 && (ds[1] - ds[0] > 10 || (ds[0] === before && ds[1] > ds[0]))) ds.shift(); // "from, to" columns, or a record date first
      var at = ds[0]; ds = ds.filter(function (x) { if (Math.abs(x - at) > 10) return false; at = x; return true; }); if (ds[0] <= a) return; if (ds[0] > m + 10) { problems.push('"' + r.text.slice(0, 60) + '" is after the maturity date.'); return; } L.push({ d: ds[0], ds: ds, r: r });
    });
    if (!L.length) return { rows: [], scale: 1, problems: problems.concat('No payment dates after allotment were found.') };

    // ways of reading the dates
    var ways = [], seen = {}, add = function (B, f, last) { var g = [], by = {}; B.forEach(function (x) { var y = f(x), e = by[y.d]; if (!e) { e = by[y.d] = { d: y.d, pay: null, pays: [], lines: [], other: null, odd: null }; g.push(e); } if (y.pay != null) e.pay = y.pay; e.pays.push(y.pay); if (x.other != null && x.other !== y.d) e.other = x.other; var od = y.odd != null ? y.odd : x.odd; if (od != null && od !== y.d) e.odd = od; e.lines.push(x.r); }); g.sort(function (x, y) { return x.d - y.d; }); var k = g.map(function (x) { return x.d + ':' + x.pay; }).join(); if (!seen[k]) { seen[k] = 1; g.last = last; ways.push(g); } };
    var shut = function (d) { return !cal.isWorking(d) || E.afterWeekend(d) !== d; }, moved = function (due, d) { return due === d || (shut(due) && (d > due ? cal.next(due) === d || E.afterWeekend(due) === d : cal.prev(due) === d || E.beforeWeekend(due) === d)); };
    var atEndAny = L.some(function (x) { return x.ds.indexOf(m) >= 0; }), widest = L.reduce(function (n, x) { return Math.max(n, x.ds.length); }, 1);
    // Judged on the whole column, because our holiday list ends with the current year and cannot explain every later date:
    // a payment date equals the due date on most working days, is never a weekend, and may fall after the due date. A record date is always earlier and never equal.
    var paidIn = function (j, c) { var open = 0, eq = 0, hit = 0, all = 0, n = 0, known = 0, after = 0, bad = false; L.forEach(function (x, i) { if (x.ds.length <= j) return; var d = x.ds[j], z = c < x.ds.length ? x.ds[c] : d; n++; // a line with no second date is paid when due
      if (!shut(d)) open++; if (z === d) { known++; all++; if (c < x.ds.length) hit++; if (!shut(d)) eq++; return; } if (z > d) after++; if (E.afterWeekend(z) !== z) bad = true; if (moved(d, z) && (z > d || i === L.length - 1)) known++; }); return n > 0 && !bad && (after > 0 || (hit > 0 && all / n >= 0.5) || (open ? eq / open >= 0.5 : known === n)); };
    var column = function (j) { var P = [], O = []; for (var c = 0; c < widest; c++) if (c !== j) (paidIn(j, c) ? P : O).push(c); return L.map(function (x) { var d = x.ds[Math.min(j, x.ds.length - 1)], pay = null, other = null; P.forEach(function (c) { var z = x.ds[c]; if (z != null && (pay == null || pay === d)) pay = z; }); if (!P.length) O.forEach(function (c) { if (x.ds[c] != null && x.ds[c] !== d) other = x.ds[c]; }); if (pay === d && shut(d)) pay = null; return { d: d, pay: pay, other: other, odd: pay != null && !moved(d, pay) ? pay : null, r: x.r }; }); };
    var atEnd = L.some(function (x) { return x.d === m; }), due = function (an, loose) { return function (x) { // a payment date is taken back to the interest date it stands for
      if (x.pay != null || !step) return x; if (x.d < m && m - x.d <= 6 && !atEnd && moved(m, x.d)) return { d: m, pay: x.d }; if (loose && x.d < m && m - x.d <= 4 && !atEnd) return { d: m, pay: x.d, odd: x.d }; var k = Math.round((x.d - an) / 30.4375 / (12 / t.freq)) * 12 / t.freq, s = E.addMonths(an, k, false);
      if (s > x.d) s = E.addMonths(an, k - 12 / t.freq, false); if (t.firstIP != null && t.firstIP <= x.d && x.d - t.firstIP <= 6) s = t.firstIP; return s > a && s < x.d && x.d - s <= 6 && !L.some(function (y) { return y.d === s; }) && (moved(s, x.d) || (loose && x.d - s <= 4)) ? { d: s, pay: x.d, odd: moved(s, x.d) ? null : x.d } : x; }; }; // loose: a holiday our list does not have; the RM is asked
    var same = function (x) { return x; }, days = {}; L.forEach(function (x) { var q = E.parts(x.d).d; days[q] = (days[q] || 0) + 1; }); var usual = +Object.keys(days).sort(function (x, y) { return days[y] - days[x]; })[0], mode = L.filter(function (x) { return E.parts(x.d).d === usual; })[0].d;
    var C = column(0), an = t.anchor != null ? E.cycle({ anchor: t.anchor, allot: a, maturity: m, firstIP: t.firstIP, freq: t.freq }) : null; if (an != null) add(C, due(an)); add(C, same); [mode, a, m].forEach(function (z) { add(C, due(z)); }); (an != null ? [an] : [mode, a, m]).forEach(function (z) { add(C, due(z, true)); }); for (var j = 1; j < widest; j++) add(column(j), same); for (var j2 = 0; j2 < widest; j2++) add(column(j2), function (x) { return x.pay != null ? { d: x.pay, pay: null } : x; }, true); // interest counted up to the day it is paid: only when the amounts fit nothing else

    // numbers in the table, and the scales they could be in
    var toks = function (g) { var o = []; g.lines.forEach(function (l) { l.nums.forEach(function (n, i) { if (n && !(i === 0 && l.nums.length > 1 && l.first === n)) o.push(n); }); }); return o; };
    // Interest and principal of one due date may stand on separate lines with separate payment dates.
    var paidOn = function (g, x) { for (var i = 0; i < g.lines.length; i++) if (g.pays[i] != null && g.lines[i].nums.indexOf(x) >= 0) return g.pays[i]; return g.pay; };
    function scales(G) {
      var votes = {}, p = a, bal = face, list = [1], nice = function (x) { for (var s = 1; s < 8; s++) { var f = Math.pow(10, Math.floor(Math.log10(x)) + 1 - s), n = Math.round(x / f) * f; if (Math.abs(n / x - 1) < 0.004) return Math.round(n); } return Math.round(x); };
      G.slice(0, 40).forEach(function (g, gi) { var ex = bal * rate(p) * (g.d - p) / 36500, even = step && Math.abs(g.d - p - step) < 4 ? bal * rate(p) / t.freq / 100 : ex, one = {}; if (ex > 0) toks(g).forEach(function (n) { if (n / ex < 1.5) return; [nice(n / ex), Math.round(n / ex), Math.round(n / even)].forEach(function (k) { if (!one[k]) { one[k] = 1; votes[k] = (votes[k] || 0) + (gi ? 1 : 9); } }); }); p = g.d; }); // nothing has been repaid before the first payment, so it is the best guide
      G.forEach(function (g) { toks(g).forEach(function (n) { var k = n / face; if (k >= 2 && k === Math.floor(k)) votes[k] = (votes[k] || 0) + 1.5; }); });
      var round = function (n) { var z = 0; while (n % 10 === 0 && z < 12) { n /= 10; z++; } return z; }, sum = 0; G.forEach(function (g) { sum += toks(g).filter(function (n) { return n * 100 / face >= 1 && n * 100 % face === 0; }).sort(function (x, y) { return round(y) - round(x); })[0] || 0; }); if (sum / face > 1 && sum % face === 0) votes[sum / face] = (votes[sum / face] || 0) + 8; // staged repayments that add up to the whole issue
      return list.concat(Object.keys(votes).map(Number).filter(function (k) { return k > 1 && k < 1e8; }).sort(function (x, y) { return votes[y] - votes[x]; }).slice(0, 12));
    }

    function parse(G, k) {
      var all = []; G.forEach(function (g) { all = all.concat(toks(g)); }); var whole = all.every(function (n) { return Math.abs(n / k - Math.round(n / k)) < 1e-6; }), near = whole ? 0.51 : 0.011, unit = 0.011 * k + 0.011;
      var S = [{ bal: face, prevI: a, prev: a, seg: [], miss: 0, pen: 0, rows: [], paid: 0 }];
      for (var gi = 0; gi < G.length; gi++) {
        var g = G[gi], last = gi === G.length - 1, N = toks(g), uniq = N.filter(function (n, i) { return N.indexOf(n) === i; }), next = [];
        S.forEach(function (s) {
          var seg = s.seg.concat(E.spans(T, s.prev, g.d, s.bal)), n = g.d - s.prevI, c = rate(s.prevI), full = E.weigh(seg, Infinity), about = full / 36500, left = s.bal * k, fin = last ? left + k * face * ((t.redemption || 100) - 100) / 100 : left, ptol = unit * (s.paid + 1);
          var ends = [g.d]; if (last) { if (g.pay != null && g.pay < g.d) ends.push(g.pay); ends.push(cal.prev(g.d), E.beforeWeekend(g.d)); }
          var off = function (x) { return Math.min.apply(null, ends.map(function (e) { return E.misfit(x, seg, s.prevI, e, t.freq, g.d); })); }, ok = function (x) { return off(x) <= near + E.SLACK * about; };
          var earns = step && full > 0, gap = s.prevI === a ? step * 1.9 + 1 : last ? step * 1.6 : step * 1.25, I = [];
          if (earns) { if (n <= gap || (s.prevI === a && g.d === t.firstIP)) { uniq.forEach(function (x) { if (ok(x / k)) I.push(x); }); if (last) uniq.forEach(function (x) { if (x > fin && ok((x - fin) / k)) I.push(x - fin); }); } var none = last && ends.some(function (e) { return e <= s.prevI; }); if (!I.length && !none && (last || n >= step * 1.25)) return; if (none || (!last && (!I.length || n < step * 0.75) && G[gi + 1].d - s.prevI <= gap)) I.push(0); if (!I.length) return; }
          else { I.push(0); if (last) uniq.forEach(function (x) { if (Math.abs(x - fin) > unit) I.push(x > fin ? x - fin : x); }); }
          var perOne = last && k >= 100 && !s.paid && uniq.some(function (x) { return Math.abs(x - fin / k) < 0.011; }); // interest for the whole issue beside principal for one bond, as in the Vivriti Capital KID of Oct-2026
          I.forEach(function (i) {
            var P = [0]; uniq.forEach(function (x) { if (x <= fin + ptol && x !== i && x >= face * k / 1000 && P.indexOf(x) < 0) P.push(x); }); if (last && P.every(function (x) { return Math.abs(x - fin) > ptol; }) && (uniq.some(function (x) { return Math.abs(x - fin - i) <= ptol; }) || perOne)) P.push(fin);
            P.forEach(function (p) {
              var end = last && Math.abs(p - fin) <= ptol, pen = 0, one = false; if (last && !end && (p || s.paid)) return; if (!i && earns && p && ok(p / k)) return; if (!last && p && p > left - unit) return;
              var fits = uniq.every(function (x) {
                if (Math.abs(x - i) <= unit * 0.6 || (p && Math.abs(x - p) <= unit * 0.6) || Math.abs(x - i - p) <= 2 * unit) return true; if (Math.abs(x - t.coupon) < 1e-9 || Math.abs(x - c) < 1e-9) return true;
                if (x === Math.floor(x) && x < 40000) { var q = Math.min(Math.abs(x - n), Math.abs(x - g.d + s.prev), Math.abs(x - g.d + a), g.pay != null ? Math.abs(x - g.pay + s.prevI) : 99); if (last) ends.forEach(function (e) { q = Math.min(q, Math.abs(x - e + s.prevI)); }); if (q <= 6) { pen += q ? 0.2 + q / 10 : 0; return true; } }
                if (perOne && Math.abs(x - fin / k) < 0.011) { pen += 0.5; one = true; return true; } if (Math.abs(x - left) <= ptol || Math.abs(x - left + p) <= ptol || Math.abs(x - s.bal) < 0.011) { pen += 0.1; return true; } return false;
              });
              if (!fits) return; var lump = last && end && k > 1 && !one && !uniq.some(function (x) { return Math.abs(x - p) <= unit * 0.6; }); // only interest plus principal is printed, so the number of bonds is worked out, not read
              if (!last && p) pen += 0.5; if (last && !end) pen += 3; if (!i && earns) pen += 0.5; var mi = i && earns ? Math.max(0, off(i / k) - (whole ? 0.51 : 0.011)) : 0;
              next.push({ bal: end ? 0 : s.bal - p / k, prevI: i ? g.d : s.prevI, prev: g.d, seg: i ? [] : seg, miss: Math.max(s.miss, about > 0 ? mi / about : 0), pen: s.pen + pen, paid: s.paid + (p ? 1 : 0), one: one, lump: lump, rows: s.rows.concat({ date: g.d, pay: i ? paidOn(g, i) : p ? paidOn(g, p) : g.pay, payP: i && p ? paidOn(g, p) : null, interest: i / k, principal: p / k }) });
            });
          });
        });
        if (!next.length) return { k: k, at: gi, G: G, s: S[0], score: 1e6 - gi * 100 + (k > 1 ? 50 : 0) };
        next.sort(function (x, y) { return x.miss * 1000 + x.pen - y.miss * 1000 - y.pen; }); S = next.slice(0, 16);
      }
      return { k: k, at: G.length, G: G, s: S[0], score: S[0].miss * 1000 + S[0].pen };
    }
    function why(b) { // the first line that could not be explained, in words
      var g = b.G[b.at], s = b.s, k = b.k, n = g.d - s.prevI, last = b.at === b.G.length - 1, N = toks(g), about = E.weigh(s.seg.concat(E.spans(T, s.prev, g.d, s.bal)), Infinity) / 36500 * k, left = s.bal * k, text = g.lines[0].text;
      if (step && n > (s.prevI === a ? step * 1.9 + 1 : step * (last ? 1.6 : 1.25))) return 'A line seems to be missing between ' + E.fmt(s.prevI) + ' and ' + E.fmt(g.d) + '.' + (s.prevI === a ? ' If the first interest really is paid on ' + E.fmt(g.d) + ', enter it as the first interest date.' : '');
      if (g.lines.length === 1 && (text.match(/[a-z]{3,}/gi) || []).length > 5) return 'This line is not a payment: "' + text.slice(0, 70) + '". Remove it.';
      var close = N.filter(function (x) { return about > 0 && Math.abs(x / about - 1) < 0.25; })[0]; if (close != null && step && E.misfit(close / k, s.seg.concat(E.spans(T, s.prev, g.d, s.bal)), s.prevI, g.d, t.freq) > 0.02) return E.fmt(g.d) + ': interest is ' + money(close / k) + ' a bond, but ' + n + ' days at ' + rate(s.prevI) + '% is about ' + money(about / k) + '.';
      var rest = N.filter(function (x, i) { return N.indexOf(x) === i && x !== close && !(x === Math.floor(x) && Math.abs(x - n) <= 6); });
      if (last && close != null) return rest.length ? E.fmt(g.d) + ': principal of ' + money(left / k) + ' a bond should be repaid here, but the line shows ' + rest.map(function (x) { return money(x / k); }).join(', ') + '.' : 'Principal in the table does not add up to the face value of ' + money(face) + ' a bond.';
      if (close != null && rest.length) return E.fmt(g.d) + ': could not tell what ' + rest.map(function (x) { return money(x); }).join(', ') + ' is.'; return E.fmt(g.d) + ': no amount matches ' + n + ' days of interest at ' + rate(s.prevI) + '%.';
    }
    // of two readings that fit equally well, the one whose interest falls on the same day each time is right
    var uneven = function (G) { var Q = G.slice(0, -1).map(function (g) { return { q: E.parts(g.d).d, e: E.isMonthEnd(g.d) }; }); return Q.length ? Math.min.apply(null, Q.map(function (z) { return Q.filter(function (x) { return x.q !== z.q && !(x.q < z.q && x.e); }).length; })) : 0; }; // 30-Jun, 31-Dec counts as the same day, the month-end
    ways.forEach(function (G, w) { var u = uneven(G) * 0.02; scales(G).forEach(function (k) { var r = parse(G, k); r.score += u + (G.last ? 0.5 : 0) + G.reduce(function (z, g) { return z + (g.other != null ? 0.03 : 0) + (g.odd != null ? 0.01 : 0); }, 0) + (G[G.length - 1].d !== m && atEndAny ? 0.05 : 0) + w * 0.001 + (k > 1 ? 0.01 : 0); if (!best || r.score < best.score) best = r; }); });
    var out = { rows: [], scale: best.k, problems: problems, assumed: false, end: L.reduce(function (x, y) { return Math.max(x, y.d); }, 0), count: best.G.length, read: best.at }; if (best.at < best.G.length) { problems.push(why(best)); return out; }
    out.rows = best.s.rows.map(function (x) { var o = { date: E.iso(x.date), pay: x.pay != null ? E.iso(x.pay) : null, interest: x.interest, principal: x.principal }; if (x.payP != null && x.payP !== x.pay) o.payP = E.iso(x.payP); return o; });
    out.rows = out.rows.filter(function (x, n) { return x.interest || x.principal || n === out.rows.length - 1; }); // a call or put date on which nothing is paid
    out.mixed = !!best.s.one; out.lump = !!best.s.lump; var o2 = best.G.filter(function (g) { return g.other != null; })[0]; if (o2) out.other = { date: E.iso(o2.d), second: E.iso(o2.other) }; var o3 = best.G.filter(function (g) { return g.odd != null; }); if (o3.length) out.odd = { date: E.iso(o3[0].d), second: E.iso(o3[0].odd), more: o3.length - 1 };
    if (best.s.bal > 0 && !best.s.paid) { // interest-only table
      if (best.k > 1) problems.push(toks(best.G[best.G.length - 1]).some(function (x) { return Math.abs(x - face) < 0.011; }) ? 'The interest in the table is ' + best.k + ' times what a coupon of ' + t.coupon + '% gives on one bond. Check the coupon and the face value above.' : 'The table is for more than one bond but shows no principal. Add the line with the principal, so that the amounts can be converted to one bond.'); else { out.rows[out.rows.length - 1].principal = face * (t.redemption || 100) / 100; out.assumed = true; }
    }
    return out;
  }
  // Finds the table in a document: stretches of lines that each hold a date and an amount.
  function table(doc, t) {
    var runs = [], run = null, gap = 0, best = null;
    doc.lines.forEach(function (l) {
      var ds = dates(l.t).map(function (x) { return x.d; }).filter(function (d) { return d >= t.allot && d <= t.maturity + 10; }), ns = nums(l.t);
      if (ds.length && ns.some(function (n) { return n >= 1; })) { var first = ds[ds.length - 1] - ds[0] > 10 ? ds[ds.length - 1] : ds[0]; if (!run || gap > 6 || first < run.at) { run = []; run.page = l.p; runs.push(run); } run.at = first; run.push({ dates: ds, nums: ns, text: l.t, first: serial(l.t) }); gap = 0; } else gap++;
    });
    runs.forEach(function (rn) { var s = structure(rn, t); s.page = rn.page; s.whole = Math.abs((s.end || 0) - t.maturity) <= 10; if (!s.whole || (rn.length < 2 && s.problems.length)) return; if (!best || (!s.problems.length && best.problems.length) || (!s.problems.length === !best.problems.length && s.count > best.count)) best = s; });
    return best;
  }
  // Text typed or pasted by the user. Every line with a number must be understood, or it is named.
  function pasted(text, t) {
    var raw = [], problems = [];
    String(text || '').split(/\n/).forEach(function (l) {
      l = l.trim(); if (!l || !/\d/.test(l) || /^\W*page\s*\d+(\s*(of|\/)\s*\d+)?\W*$/i.test(l)) return; var d = dates(l).map(function (x) { return x.d; });
      if (!d.length) { if (!/^\W*(sub[\s-]?|grand )?total/i.test(l)) problems.push('No date could be read in "' + l.slice(0, 60) + '".'); return; }
raw.push({ dates: d, nums: nums(l), text: l, first: serial(l) });
    });
    var s = structure(raw, t); s.problems = problems.concat(s.problems); return s;
  }
  // Rows written the way pasted() reads them back. Principal paid on another day than the interest gets its own line.
  function text(rows) {
    var two = rows.some(function (r) { return (r.pay && r.pay !== r.date) || r.payP; }), f = function (d) { return E.fmt(E.parseDate(d)); }, dec = function (x) { var t = (+x).toFixed(7).replace(/0+$/, ''), i = t.indexOf('.'); return t.length - i - 1 < 2 ? (+x).toFixed(2) : t; }; // full precision, for whole-issue totals
    var line = function (d, p, i, a) { return [f(d)].concat(two ? [f(p || d)] : [], [dec(i), dec(a)]).join('   '); };
    return rows.map(function (r) { return r.payP && r.payP !== (r.pay || r.date) && r.interest && r.principal ? line(r.date, r.pay, r.interest, 0) + '\n' + line(r.date, r.payP, 0, r.principal) : line(r.date, r.interest ? r.pay : r.payP || r.pay, r.interest, r.principal); }).join('\n');
  }
  // pdf.js text items -> lines
  function lines(items) {
    var it = items.filter(function (x) { return x.str && x.str.trim(); }).map(function (x) { return { s: x.str, x: x.transform[4], y: x.transform[5], w: x.width || 0 }; }).sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var rows = [], cur = null; it.forEach(function (t) { if (!cur || Math.abs(cur.y - t.y) > 3) { cur = { y: t.y, c: [] }; rows.push(cur); } cur.c.push(t); });
    return rows.map(function (r) { r.c.sort(function (a, b) { return a.x - b.x; }); var s = '', e = null; r.c.forEach(function (t) { s += e == null ? t.s : (t.x - e > 1.2 ? ' ' : '') + t.s; e = t.x + t.w; }); return s; });
  }
  return { read: read, table: table, pasted: pasted, text: text, serial: serial, structure: structure, lines: lines, dates: dates };
});
