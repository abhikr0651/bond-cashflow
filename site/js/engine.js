/* Bond cashflow engine. Pure functions, no network, no page access.
   Dates are whole-day serial numbers (days since 1970-01-01), so time zones can never shift a cashflow.
   Runs in the browser as window.BondEngine and in Node through require(). */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BondEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- dates ----------
  var DAY = 86400000;
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function ser(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / DAY); }
  function parts(s) { var x = new Date(s * DAY); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; }
  function dim(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function weekday(s) { return new Date(s * DAY).getUTCDay(); }
  function iso(s) { var p = parts(s); return p.y + '-' + String(p.m).padStart(2, '0') + '-' + String(p.d).padStart(2, '0'); }
  function fmt(s) { var p = parts(s); return String(p.d).padStart(2, '0') + '-' + MON[p.m - 1] + '-' + p.y; }
  function valid(y, m, d) { return y >= 1950 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= dim(y, m); }

  // Accepts 2028-06-24, 24-Jun-2028, 24 June 2028, June 24, 2028, 24/06/2028 (day first), 08-Oct-27.
  function parseDate(v) {
    if (v == null) return null;
    if (typeof v === 'number') return isFinite(v) ? Math.floor(v) : null;
    var t = String(v).trim().replace(/(\d)(st|nd|rd|th)\b/gi, '$1');
    var m, y, mo;
    if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return valid(+m[1], +m[2], +m[3]) ? ser(+m[1], +m[2], +m[3]) : null;
    if ((m = t.match(/^(\d{1,2})[\s\-\/.,]*([A-Za-z]{3,9})[\s\-\/.,]*(\d{4}|\d{2})(?!\d)/))) {
      mo = monthNo(m[2]); y = yr(m[3]);
      return mo && valid(y, mo, +m[1]) ? ser(y, mo, +m[1]) : null;
    }
    if ((m = t.match(/^([A-Za-z]{3,9})[\s\-.]*(\d{1,2})[\s,\-]+(\d{4})/))) {
      mo = monthNo(m[1]);
      return mo && valid(+m[3], mo, +m[2]) ? ser(+m[3], mo, +m[2]) : null;
    }
    if ((m = t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})(?!\d)/))) {
      y = yr(m[3]);
      return valid(y, +m[2], +m[1]) ? ser(y, +m[2], +m[1]) : null;
    }
    return null;
  }
  function yr(s) { return s.length === 2 ? 2000 + +s : +s; }
  function monthNo(s) {
    var full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    s = s.toLowerCase(); if (s === 'sept') return 9;
    for (var i = 0; i < 12; i++) if (s === full[i] || s === full[i].slice(0, 3)) return i + 1;
    return 0;
  }
  function addMonths(s, n, eom) {
    var p = parts(s), t = p.y * 12 + (p.m - 1) + n, y = Math.floor(t / 12), m = t - y * 12 + 1, last = dim(y, m);
    return ser(y, m, eom ? last : Math.min(p.d, last));
  }
  function isMonthEnd(s) { var p = parts(s); return p.d === dim(p.y, p.m); }

  // Feb 29 inside [a, b): interest runs from day a up to, not including, day b.
  function hasLeapDay(a, b) {
    for (var y = parts(a).y; y <= parts(b).y; y++) if (isLeap(y)) { var f = ser(y, 2, 29); if (f >= a && f < b) return true; }
    return false;
  }
  function d30e(a, b) {
    var p = parts(a), q = parts(b);
    return (q.y - p.y) * 360 + (q.m - p.m) * 30 + (Math.min(q.d, 30) - Math.min(p.d, 30));
  }

  // ---------- working days ----------
  // Years covered by the exchange list use that list. Later years use weekends plus holidays fixed by date.
  var FIXED = [[1, 26], [4, 1], [4, 14], [5, 1], [8, 15], [10, 2], [12, 25]];
  function makeCalendar(list) {
    var set = {}, years = {};
    (list || []).forEach(function (d) { var s = parseDate(d); if (s != null) { set[s] = 1; years[parts(s).y] = 1; } });
    function isWorking(s) {
      var w = weekday(s); if (w === 0 || w === 6) return false;
      if (set[s]) return false;
      var p = parts(s);
      if (!years[p.y]) for (var i = 0; i < FIXED.length; i++) if (FIXED[i][0] === p.m && FIXED[i][1] === p.d) return false;
      return true;
    }
    return {
      isWorking: isWorking,
      next: function (s) { while (!isWorking(s)) s++; return s; },
      prev: function (s) { while (!isWorking(s)) s--; return s; },
      addWorking: function (s, n) { while (n > 0) { s++; if (isWorking(s)) n--; } return s; },
      lastYear: Object.keys(years).length ? Math.max.apply(null, Object.keys(years).map(Number)) : 0
    };
  }

  // ---------- interest ----------
  var CONVENTIONS = {
    SEBI: 'Actual/Actual, SEBI rule (366 for the whole interest year with 29 Feb)',
    PERIOD: 'Actual/Actual, 366 only for the interest period with 29 Feb',
    START: 'Actual/Actual, by calendar year in which the period starts',
    CAL: 'Actual/Actual, days split by calendar year',
    A365: 'Actual/365 fixed',
    EQ: 'Equal instalments (annual coupon / frequency)',
    T30: '30/360 (government securities)'
  };

  // Fraction of a year's coupon earned from p.start to `to`. cs and ce are the ends of the whole interest period p belongs to:
  // a part-redemption can split a period, and the split must not change its denominator.
  function yearFraction(p, to, conv, freq) {
    var n = to - p.start, cs = p.cs == null ? p.start : p.cs, ce = p.ce == null ? p.end : p.ce;
    if (n <= 0) return 0;
    switch (conv) {
      case 'A365': return n / 365;
      case 'T30': // a full regular period pays exactly the annual rate divided by the frequency, whatever the month lengths
        if (p.regular && freq && p.start === cs && to === ce) return 1 / freq;
        return (d30e(cs, to) - d30e(cs, p.start)) / 360;
      case 'START': return n / (isLeap(parts(cs).y) ? 366 : 365);
      case 'PERIOD': return n / (hasLeapDay(cs, ce) ? 366 : 365);
      case 'EQ': return p.regular && freq ? (n / (ce - cs)) / freq : n / 365;
      case 'CAL': // first day excluded, last day included, as in the Piramal Finance KID of Oct-2026
        var f = 0, y1 = parts(p.start).y, y2 = parts(to).y;
        for (var y = y1; y <= y2; y++) {
          var a = Math.max(p.start, ser(y - 1, 12, 31)), b = Math.min(to, ser(y, 12, 31));
          if (b > a) f += (b - a) / (isLeap(y) ? 366 : 365);
        }
        return f;
      default: // SEBI: each interest year has its own 365 or 366, so a long period is split where the interest year ends
        var g = 0, from = p.start;
        p.years.forEach(function (x) { var e = Math.min(x.end, to); if (e > from) { g += (e - from) / x.days; from = e; } });
        return g;
    }
  }

  // ---------- schedule ----------
  function fail(msg, field) { var e = new Error(msg); e.field = field; e.user = true; throw e; }

  function money(x) { return Number(x).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
  // Every value is checked: a word where a number belongs must stop the quote, never slip through as zero or NaN.
  function number(v, what, lo, hi, field) {
    var x = typeof v === 'string' ? (v.trim() === '' ? NaN : +v) : v == null ? NaN : +v;
    if (!isFinite(x)) fail(what + ' is not a number.', field);
    if (x < 0) fail(what + ' cannot be negative.', field);
    if (x < lo || x > hi) fail(what + ' should be between ' + money(lo) + ' and ' + money(hi) + '.', field);
    return x;
  }
  function date(v, what, field) { if (v == null || v === '') return null; var d = parseDate(v); if (d == null) fail(what + ' is not a valid date.', field); return d; }
  function blank(v) { return v == null || v === ''; }

  function normTerms(t, cal) {
    if (!(+t.face > 0)) fail('Enter the face value per bond.', 'face');
    if (blank(t.maturity)) fail('Enter the maturity date.', 'maturity');
    if (blank(t.coupon)) fail('Enter the coupon rate.', 'coupon');
    if (blank(t.freq) || [0, 1, 2, 4, 12].indexOf(+t.freq) < 0) fail('Choose how often interest is paid.', 'freq');
    var o = {
      isin: (t.isin || '').toUpperCase(), issuer: t.issuer || '', kind: t.kind || 'corp',
      face: number(t.face, 'Face value', 1, 1e9, 'face'), coupon: number(t.coupon, 'Coupon', 0, 40, 'coupon'), freq: +t.freq,
      allot: date(t.allot, 'Allotment date', 'allot'), maturity: date(t.maturity, 'Maturity date', 'maturity'), anchor: date(t.anchor, 'Interest date', 'anchor'), firstIP: date(t.firstIP, 'First interest date', 'firstIP'),
      eom: !!t.eom, stopOnPay: !!t.stopOnPay, conv: t.conv || (t.kind === 'gsec' ? 'T30' : 'SEBI'),
      redemption: blank(t.redemption) ? 100 : number(t.redemption, 'Redemption per 100', 1, 1000, 'redemption'),
      callDate: date(t.callDate, 'Call date', 'callDate'), callPrice: blank(t.callPrice) ? 100 : number(t.callPrice, 'Call price', 50, 200, 'callPrice'), option: ['put', 'call/put'].indexOf(t.option) >= 0 ? t.option : 'call',
      origFace: blank(t.origFace) ? null : number(t.origFace, 'Original face value', 1, 1e10, 'face'), // set when NSDL has already reduced the face value after part-repayments
      recordDays: blank(t.recordDays) ? 15 : Math.round(number(t.recordDays, 'Record date days', 0, 60, 'recordDays')), perpetual: !!t.perpetual,
      steps: (t.steps || []).map(function (s) { return { from: date(s.from, 'Coupon change date', 'steps'), rate: number(s.rate, 'New coupon', 0, 40, 'steps') }; }).sort(function (a, b) { return a.from - b.from; }),
      amort: [], imRows: [], records: {}
    };
    if (!CONVENTIONS[o.conv]) fail('Choose a day count.', 'conv');
    if (o.allot != null && o.allot >= o.maturity) fail('Allotment date must be before maturity.', 'allot');
    if (o.callDate != null && o.callDate > o.maturity) fail('Call date must be on or before maturity.', 'callDate');
    if (o.firstIP != null) {
      if (o.allot == null) fail('Enter the allotment date as well, so that the first interest period can be measured.', 'allot');
      if (o.firstIP <= o.allot || o.firstIP > o.maturity) fail('First interest date must be after allotment and not after maturity.', 'firstIP');
      if (o.anchor == null) o.anchor = o.firstIP;
    }
    o.steps.forEach(function (s) { if (s.from == null) fail('Each coupon change needs a date and a rate.', 'steps'); });

    var by = {}, tot = 0;
    (t.amort || []).forEach(function (a) {
      var d = date(a.date, 'Part-redemption date', 'amort'), p = number(a.pct, 'Part-redemption', 0.0001, 99.9999, 'amort'); if (d == null) fail('Each part-redemption needs a date and a percentage.', 'amort');
      if (d >= o.maturity) fail('Part-redemptions must fall before maturity; the balance is paid at maturity.', 'amort');
      if (o.allot != null && d <= o.allot) fail('Part-redemption on ' + fmt(d) + ' is not after the allotment date.', 'amort');
      by[d] = (by[d] || 0) + p; tot += p;
    });
    if (tot > 99.99995) fail('Part-redemptions add up to ' + r(tot, 2) + '%. They must total less than 100%; the balance is paid at maturity.', 'amort');
    o.amort = Object.keys(by).map(function (d) { return { date: +d, pct: by[d] }; }).sort(function (a, b) { return a.date - b.date; });

    // record dates published for single payments; every other payment uses the usual number of days
    (Array.isArray(t.records) ? t.records : []).forEach(function (x) { var d = parseDate(x.date), k = parseDate(x.record); if (d != null && k != null && d - k > 0 && d - k <= 60) o.records[d] = k; });

    var im = {};
    (t.imRows || []).forEach(function (x) {
      var d = date(x.date, 'A date in the IM table', 'im'); if (d == null) fail('A line in the IM table has no date.', 'im');
      var e = im[d] || (im[d] = { date: d, pay: null, payP: null, interest: 0, principal: 0 }), p = date(x.pay, 'A payment date in the IM table', 'im'), pp = date(x.payP, 'A payment date in the IM table', 'im'); // payP: principal paid on another day than the interest
      e.interest += number(x.interest || 0, 'Interest in the IM table', 0, 1e12, 'im'); e.principal += number(x.principal || 0, 'Principal in the IM table', 0, 1e12, 'im'); if (p != null) e.pay = p; if (pp != null) e.payP = pp;
    });
    o.imRows = Object.keys(im).map(function (d) { return im[d]; }).sort(function (a, b) { return a.date - b.date; }); o.imRows = o.imRows.filter(function (x, i) { return x.interest || x.principal || i === o.imRows.length - 1; });
    if (o.imRows.length) checkTable(o, cal || makeCalendar([]));
    else if (!o.freq && o.coupon > 0 && o.redemption === 100) fail('This bond pays its ' + o.coupon + '% interest at maturity. Enter the full amount paid at maturity per ₹100 of face value, from the IM.', 'redemption');
    return o;
  }

  // Balance x rate over the days from a to b, split where the coupon changes.
  function spans(t, a, b, bal) {
    var cut = [a].concat(t.steps.map(function (s) { return s.from; }).filter(function (d) { return d > a && d < b; }), [b]), o = [];
    for (var i = 1; i < cut.length; i++) if (cut[i] > cut[i - 1]) o.push({ a: cut[i - 1], b: cut[i], bal: bal, w: bal * rateOn(t, cut[i - 1]) }); return o;
  }
  function weigh(seg, to, key) { return seg.reduce(function (s, x) { return s + x[key || 'w'] * Math.max(0, Math.min(x.b, to) - x.a); }, 0); }
  // How far an interest amount is from what the usual day counts give for the days from `from` to `to`, in a period that is due on `due`.
  function misfit(x, seg, from, to, freq, due) {
    var n = to - from, w = weigh(seg, to); if (!(n > 0)) return Infinity; if (due == null) due = to;
    var leap = isLeap(parts(from).y) || isLeap(parts(to).y) || hasLeapDay(Math.min(from, to - 366), Math.max(to, from + 367)), hi = w / 36500, lo = leap ? w / 36600 : hi, d = x > hi ? x - hi : x < lo ? lo - x : 0;
    if (freq && Math.abs(due - from - 365 / freq) < 4) d = Math.min(d, Math.abs(x - w / (due - from) / freq / 100)); // equal instalments
    return Math.min(d, Math.abs(x - seg.reduce(function (s, z) { return z.a < to ? s + z.w * d30e(z.a, Math.min(z.b, to)) : s; }, 0) / 36000));
  }
  function beforeWeekend(d) { while (weekday(d) % 6 === 0) d--; return d; } function afterWeekend(d) { while (weekday(d) % 6 === 0) d++; return d; }
  var SLACK = 0.002; // beyond the day counts themselves, an amount may differ by this share, and the RM is then asked about it

  // An IM table replaces the calculated cashflows, so an incomplete or misread one must be refused.
  function checkTable(t, cal) {
    var R = t.imRows, last = R[R.length - 1], sum = 0, bal = t.face, step = t.freq ? 365 / t.freq : 0;
    R.forEach(function (x) { sum += x.principal; });
    if (Math.abs(sum - t.face * t.redemption / 100) > Math.max(0.01 * R.length + 0.01, t.face * 1e-6)) fail('Principal in the IM table adds up to ' + money(sum) + ' a bond, but face value is ' + money(t.face) + '. Check for a missing line or a wrong column.', 'im');
    if (last.date > t.maturity || t.maturity - last.date > 6) fail('The IM table ends on ' + fmt(last.date) + ', but the bond matures on ' + fmt(t.maturity) + '.', 'im');
    if (t.allot != null && R[0].date <= t.allot) fail('The IM table starts on or before the allotment date.', 'im');
    R.forEach(function (x) { [x.pay, x.payP].forEach(function (p) { if (p != null && Math.abs(p - x.date) > 10) fail('The IM table shows ' + fmt(x.date) + ' paid on ' + fmt(p) + '. Check the dates.', 'im'); }); });
    var pay = R.filter(function (x) { return x.interest; }); if (!t.freq) return;
    pay.forEach(function (x, i) { // the table must follow the stated frequency; only the first and last periods may be odd
      var g = i ? x.date - pay[i - 1].date : t.allot != null && x.date !== t.firstIP ? x.date - t.allot : step, odd = i === 0 ? g > step * 1.9 + 1 : i === pay.length - 1 ? g > step * 1.6 : g > step * 1.25 || g < step * 0.75;
      if (odd) fail(g > step ? 'The IM table has no interest between ' + fmt(i ? pay[i - 1].date : t.allot) + ' and ' + fmt(x.date) + '. A line may be missing, or the interest frequency above is wrong.' + (i ? '' : ' If the first interest really is paid on ' + fmt(x.date) + ', enter it as the first interest date.') : 'The IM table pays interest on ' + fmt(pay[i - 1].date) + ' and again on ' + fmt(x.date) + ', which does not fit the interest frequency above.', 'im');
    });
    if (pay.length && t.anchor != null) couponDates(t, pay[0].date, last.date).forEach(function (d) { if (last.date - d > 6 && !pay.some(function (x) { return Math.abs(x.date - d) <= 6; })) fail('IM table: no interest is shown for ' + fmt(d) + '. Check for a missing line, or a wrong interest date above.', 'im'); });
    var whole = pay.every(function (x) { return Math.abs(x.interest - Math.round(x.interest)) < 1e-6; }), seg = [], prev = t.allot, at = t.allot;
    R.forEach(function (x) {
      if (at != null) seg = seg.concat(spans(t, at, x.date, bal));
      if (prev != null && (x.interest || x === last)) {
        var ends = [x.date]; if (x.pay != null && x.pay < x.date) ends.push(x.pay); if (x === last) ends.push(cal.prev(x.date), beforeWeekend(x.date));
        var full = weigh(seg, Infinity), about = full / 36500, miss = Math.min.apply(null, ends.map(function (e) { return misfit(x.interest, seg, prev, e, t.freq, x.date); }));
        if (miss > (whole ? 0.51 : 0.011) + SLACK * about) fail('IM table, ' + fmt(x.date) + ': interest is ' + money(x.interest) + ' a bond, but ' + (x.date - prev) + ' days at ' + rateOn(t, prev) + '% is about ' + money(about) + '. Check for a missing line, a wrong column or a different coupon.', 'im');
      }
      if (x.interest) { prev = x.date; seg = []; }
      bal -= x.principal; at = x.date;
    });
  }

  // The date that fixes the interest cycle. A stored date of 30-Jun may be a month-end cut short: if allotment or maturity
  // sits on the same cycle with a later day (31-Mar), that later day is the true one.
  function cycle(t) {
    var a = t.anchor != null ? t.anchor : t.maturity, best = a; if (!t.freq || t.eom) return a;
    if ([t.allot, t.firstIP].some(function (c) { return c != null && c !== a && parts(c).d === parts(a).d && !isMonthEnd(c) && ((parts(a).y - parts(c).y) * 12 + parts(a).m - parts(c).m) % (12 / t.freq) === 0; })) return a; // 28-Nov and 28-Feb: the 28th is meant, not the month-end
    [t.allot, t.firstIP, t.perpetual ? null : t.maturity, t.callDate].forEach(function (c) { if (c == null) return; var p = parts(c), q = parts(a), m = (q.y - p.y) * 12 + q.m - p.m; if (m % (12 / t.freq) === 0 && p.d > parts(best).d && addMonths(c, m, false) === a) best = c; });
    return best;
  }
  function couponDates(t, from, end) {
    if (!t.freq) return [];
    var step = 12 / t.freq, lo = t.firstIP, a = cycle(t), eom = t.eom && isMonthEnd(a);
    var out = [], k = Math.floor((from - a) / 30.5 / step) - 2, d;
    for (var guard = 0; guard < 3000; guard++, k++) {
      d = addMonths(a, k * step, eom);
      if (d >= end) break;
      if (d > from && !(lo != null && d < lo)) out.push(d); // nothing is paid before the stated first interest date
    }
    if (lo != null && lo > from && lo < end && out.indexOf(lo) < 0) { out.push(lo); out.sort(function (x, y) { return x - y; }); }
    return out;
  }

  // Unadjusted interest periods from `from` to `end`.
  function buildPeriods(t, settle, end) {
    var step = t.freq ? 12 / t.freq : 0, a = cycle(t), eom = t.eom && isMonthEnd(a), first;
    if (t.allot != null) first = t.allot;
    else if (t.freq) { // last interest date on or before settlement; go a year further back so rate history is not needed
      var k = Math.ceil((settle - a) / 30.4 / step) + 2;
      while (addMonths(a, k * step, eom) > settle) k--;
      first = addMonths(a, k * step, eom);
    } else first = settle;

    var bounds = {};
    couponDates(t, first, end).forEach(function (d) { bounds[d] = 'c'; });
    t.amort.forEach(function (x) { if (x.date > first && x.date < end && !bounds[x.date]) bounds[x.date] = 'a'; });
    var dates = Object.keys(bounds).map(Number).sort(function (x, y) { return x - y; });
    dates.push(end);

    // Interest years for the SEBI rule: 12-month blocks that start on the allotment date if interest is due on that day of the cycle,
    // else counted back from maturity, else from the interest date. The interest date that happens to be typed must not matter.
    var shift = t.freq ? onCycle(a, t.allot, step, eom) : null; if (shift == null && t.freq) shift = onCycle(a, t.maturity, step, eom); if (shift == null) shift = 0;
    function years(s, e) {
      var j = Math.floor((s - addMonths(a, shift, eom)) / 365.25) - 2, o = [], y0, y1;
      while (addMonths(a, shift + 12 * (j + 1), eom) <= s) j++;
      do { y0 = addMonths(a, shift + 12 * j, eom); y1 = addMonths(a, shift + 12 * (j + 1), eom); o.push({ end: y1, days: hasLeapDay(t.allot != null ? Math.max(y0, t.allot) : y0, Math.min(y1, t.maturity)) ? 366 : 365 }); j++; } while (y1 < e);
      return o;
    }

    var cuts = [first].concat(dates.filter(function (d) { return bounds[d] !== 'a'; })), out = [], s = first;
    dates.forEach(function (e) {
      if (e <= s) return;
      var cs = first, ce = end; cuts.forEach(function (c) { if (c <= s) cs = c; }); for (var q = cuts.length - 1; q >= 0; q--) if (cuts[q] >= e) ce = cuts[q];
      var regular = !!t.freq && addMonths2(a, cs, step, eom) === ce;
      out.push({ start: s, end: e, cs: cs, ce: ce, regular: regular, years: years(s, e), isCoupon: bounds[e] !== 'a' });
      s = e;
    });
    return out;
  }
  // Months from a to d when d is a date of the cycle, else null.
  function onCycle(a, d, step, eom) {
    if (d == null) return null; var k = Math.round((d - a) / 30.4375 / step);
    for (var j = k - 1; j <= k + 1; j++) if (addMonths(a, j * step, eom) === d) return j * step;
    return null;
  }
  // Next cycle date after s, or null when s is itself off the cycle.
  function addMonths2(a, s, step, eom) {
    var k = Math.floor((s - a) / 30.5 / step) - 2;
    while (addMonths(a, k * step, eom) < s) k++;
    return addMonths(a, k * step, eom) === s ? addMonths(a, (k + 1) * step, eom) : null;
  }

  function rateOn(t, d) { var r = t.coupon; t.steps.forEach(function (s) { if (s.from <= d) r = s.rate; }); return r; }

  // Coupon earned per 1 of principal from p.start to `to`, honouring coupon changes inside the period.
  function earned(t, p, to) {
    var cuts = t.steps.filter(function (s) { return s.from > p.start && s.from < to; });
    if (!cuts.length) return rateOn(t, p.start) / 100 * yearFraction(p, to, t.conv, t.freq);
    var sum = 0, prev = p.start, done = 0;
    cuts.map(function (c) { return c.from; }).concat([to]).forEach(function (d) {
      var f = yearFraction(p, d, t.conv, t.freq);
      sum += rateOn(t, prev) / 100 * (f - done); done = f; prev = d;
    });
    return sum;
  }

  // Days shown for a period: 30/360 bonds count 30-day months.
  function dayCount(t, a, b, regular) { return t.conv === 'T30' ? (regular && t.freq ? 360 / t.freq : d30e(a, b)) : b - a; }
  // The holder at the end of this day gets the payment due on `due`. Null: no record date applies.
  function recordOn(t, due) { return t.kind !== 'corp' ? null : t.records[due] != null ? t.records[due] : t.recordDays > 0 ? due - t.recordDays : null; }

  function openingBalance(t, from) { return t.amort.reduce(function (b, x) { return x.date <= from ? b - x.pct / 100 : b; }, 1); }

  // A cashflow table up to a call or put date. The last line takes the option price. When the option falls between two dates of the table, amounts are calculated instead.
  function tableTo(t, end, price) {
    var R = t.imRows.filter(function (x) { return x.date <= end; }), last = R[R.length - 1]; if (R.slice(0, -1).some(function (x) { return x.principal > 0; }) || (last && last.principal > 0 && last.date < end)) fail('This bond repays principal in parts, so it cannot be priced to a call or put date here.', 'callDate');
    if (!last || last.date !== end || !last.interest) return [];
    return R.slice(0, -1).concat({ date: end, pay: null, payP: null, interest: last.interest, principal: t.face * price / 100 });
  }

  // Full cashflow list per bond, unrounded.
  function buildFlows(t, settle, end, endPrice, cal, adjust) {
    var out = [], bal = 1;
    if (t.imRows.length) {
      var prevI = t.allot, prevA = t.allot, seg = [];
      t.imRows.forEach(function (x, i) {
        var last = i === t.imRows.length - 1, pay = !adjust ? x.date : x.pay != null ? x.pay : last || !x.interest ? cal.prev(x.date) : cal.next(x.date), b = bal * t.face, stop = x.date;
        if (prevA != null) seg = seg.concat(spans(t, prevA, x.date, b));
        var paid = x.pay != null ? x.pay : cal.prev(x.date); // did the IM stop interest on the earlier payment date? Its amount shows it
        if (last && paid < x.date && prevI != null && x.interest && t.freq && misfit(x.interest, seg, prevI, paid, t.freq, x.date) < misfit(x.interest, seg, prevI, x.date, t.freq) - 1e-9) stop = paid;
        seg = seg.filter(function (z) { return z.a < stop; }); if (seg.length) seg[seg.length - 1].b = stop;
        // Interest and principal can be paid on different days: as printed, or, where no payment date is printed, interest moves forward and principal back.
        var both = adjust && x.interest > 0 && x.principal > 0, payP = !both ? pay : x.payP != null ? x.payP : x.pay == null && !last ? cal.prev(x.date) : pay, apart = payP !== pay;
        if (!x.interest && adjust && x.payP != null) pay = x.payP;
        if (apart) out.push({ start: prevA, end: x.date, days: null, interest: 0, principal: x.principal, balance: b, pay: payP, isCoupon: false, final: last });
        out.push({ start: x.interest ? prevI : prevA, end: x.date, days: x.interest ? (prevI == null ? null : dayCount(t, prevI, stop)) : null, interest: x.interest, principal: apart ? 0 : x.principal, balance: b, pay: pay, isCoupon: x.interest > 0, final: last, seg: seg });
        bal -= x.principal / t.face; prevA = x.date; if (x.interest) { prevI = x.date; seg = []; }
      });
      return out;
    }
    if (!t.freq) {
      var pz = adjust ? cal.prev(end) : end;
      return [{ start: t.allot != null ? t.allot : null, end: end, days: null, interest: 0, principal: t.face * endPrice / 100, balance: t.face, pay: pz, isCoupon: false, final: true }];
    }
    var ps = buildPeriods(t, settle, end), carry = 0, carryStart = null; bal = openingBalance(t, ps[0].start);
    ps.forEach(function (p, i) {
      var last = i === ps.length - 1, am = null;
      t.amort.forEach(function (x) { if (x.date === p.end) am = x; });
      var payLast = last && adjust ? cal.prev(p.end) : p.end;
      var accTo = last && t.stopOnPay && t.kind !== 'gsec' ? payLast : p.end; // SEBI: only the payment moves, the interest runs to the due date. Some IMs stop it on the payment date
      var amt = bal * t.face * earned(t, p, accTo);
      var pr = last ? bal * t.face * endPrice / 100 : am ? t.face * am.pct / 100 : 0;
      if (!p.isCoupon && !last) { // principal falls between interest dates: interest is carried to the next interest date
        out.push({ start: p.start, end: p.end, days: dayCount(t, p.start, p.end), interest: 0, principal: pr, balance: bal * t.face, pay: adjust ? cal.prev(p.end) : p.end, isCoupon: false });
        carry += amt; if (carryStart == null) carryStart = p.start; bal -= am.pct / 100; return;
      }
      var row = {
        start: carryStart != null ? carryStart : p.start, end: p.end, interest: amt + carry, principal: pr, balance: bal * t.face,
        pay: last ? payLast : adjust ? cal.next(p.end) : p.end, isCoupon: true, final: last, period: p, rate: rateOn(t, p.start)
      };
      row.days = Math.max(0, dayCount(t, row.start, accTo, p.regular && p.start === p.cs && accTo === p.end && carryStart == null));
      if (am && !last && adjust && cal.prev(p.end) !== cal.next(p.end)) { // interest moves forward, principal moves back
        out.push({ start: p.start, end: p.end, days: null, interest: 0, principal: pr, balance: bal * t.face, pay: cal.prev(p.end), isCoupon: false });
        row.principal = 0;
      }
      out.push(row); carry = 0; carryStart = null;
      if (am && !last) bal -= am.pct / 100;
    });
    return out;
  }

  // ---------- yield maths ----------
  function pv(cfs, y) { var s = 0; for (var i = 0; i < cfs.length; i++) s += cfs[i].a * Math.pow(1 + y, -cfs[i].t); return s; }
  function solve(fn, target) { // fn falls as y rises
    var lo = -0.95, hi = 1;
    while (fn(hi) > target && hi < 1e6) hi *= 2;
    if (fn(lo) < target) return NaN;
    for (var i = 0; i < 300; i++) { var m = (lo + hi) / 2; if (fn(m) > target) lo = m; else hi = m; if (hi - lo < 1e-14) break; }
    return (lo + hi) / 2;
  }
  function xirr(cfs, price) { return solve(function (y) { return pv(cfs, y); }, price); }
  function toAnnual(y, m) { return Math.pow(1 + y / m, m) - 1; }
  function toNominal(y, m) { return m * (Math.pow(1 + y, 1 / m) - 1); }
  function r(x, n) { var f = Math.pow(10, n), v = x * f, s = v < 0 ? -1 : 1; return s * Math.round(Math.abs(v) + 1e-7) / f; }

  // ---------- main ----------
  /* basis 'annual' is the market's own rule: compounded once a year, but simple interest when a bond that pays yearly has one payment left, due within
     365 days, and is priced to maturity. Real NSE deals show it: see test/deals.test.js. 'compound' never switches to simple interest.
     to 'call' prices to t.callDate, whether t.option says that it is a call or a put. */
  /* deal: { settle, qty, mode:'yield'|'price', value, basis:'annual'|'compound'|'periodic'|'simple', to:'maturity'|'call',
             adjust:boolean, stampPct:number, rounding:'paise'|'rupee' } */
  function quote(terms, deal, holidays) {
    var cal = makeCalendar(holidays), t = normTerms(terms, cal), settle = parseDate(deal.settle), warn = [];
    var adjust = deal.adjust !== false, qty = +deal.qty;
    if (settle == null) fail('Enter the settlement date.', 'settle');
    if (!(qty > 0) || qty !== Math.floor(qty)) fail('Quantity must be a whole number of bonds.', 'qty');
    if (qty > 1e9) fail('Quantity is too large.', 'qty');
    if (deal.value === '' || deal.value == null || !isFinite(+deal.value)) fail(deal.mode === 'price' ? 'Enter the clean price.' : 'Enter the expected yield.', 'value');
    var toCall = deal.to === 'call';
    if (toCall && t.callDate == null) fail('Enter the call or put date to price to it.', 'callDate');
    var end = toCall ? t.callDate : t.maturity, endPrice = toCall ? t.callPrice : t.redemption;
    if (settle >= end) fail(toCall ? 'Settlement is on or after the ' + t.option + ' date.' : 'This bond has matured by the settlement date.', 'settle');
    if (t.allot != null && settle < t.allot) fail('Settlement is before the allotment date.', 'settle');
    if (!cal.isWorking(settle)) warn.push('Settlement date ' + fmt(settle) + ' is not a working day.');
    var plain = t.kind === 'corp' && t.imRows.length ? tableRounding(terms, t.imRows, holidays) : null; if (plain) t.imRows.forEach(function (x) { if (x.interest && plain.exact[x.date] != null) x.interest = plain.exact[x.date]; });
    if (t.imRows.length && toCall) t.imRows = tableTo(t, end, endPrice);

    var flows = buildFlows(t, settle, end, endPrice, cal, adjust);
    // Principal belongs to the holder on its own record date, and money already paid out cannot be bought.
    flows.forEach(function (f) {
      var rec = recordOn(t, f.end);
      if (f.principal > 0 && f.end > settle && (f.pay <= settle || (rec != null && settle > rec))) fail(f.final ? (rec != null && settle > rec ? 'Settlement is after the record date for the final payment (' + fmt(rec) + ').' : 'The final payment is made on ' + fmt(f.pay) + ', on or before settlement.') + ' The bond cannot be delivered.' : 'Settlement is after the record date of the part-redemption on ' + fmt(f.end) + '. Use a settlement date on or after ' + fmt(Math.max(f.end, f.pay)) + '.', 'settle');
    });

    // current period and buyer's entitlement
    var cur = null; flows.forEach(function (f) { if (!cur && f.isCoupon && f.end > settle) cur = f; });
    var bal = null; flows.forEach(function (f) { if (bal == null && f.end > settle) bal = f.balance; });
    var accrued = 0, ex = false, recordDate = null;
    if (cur) { recordDate = recordOn(t, cur.end); ex = recordDate != null && settle > recordDate; }
    if (cur) {
      if (cur.start == null) fail('Enter the allotment date. Accrued interest cannot be worked out without it.', 'allot');
      if (t.imRows.length) { var key = weigh(cur.seg, Infinity) > 0 ? 'w' : 'bal'; accrued = cur.interest * weigh(cur.seg, settle, key) / weigh(cur.seg, Infinity, key); }
      else accrued = accruedTo(t, flows, cur, settle, end);
      if (ex) {
        if (cur.end >= end) fail('Settlement is after the record date for the final payment (' + fmt(recordDate) + '). The bond cannot be delivered.', 'settle');
        accrued -= cur.interest;
        warn.push('Ex-interest: settlement is after the record date (' + fmt(recordDate) + '), so the ' + fmt(cur.end) + ' interest goes to the seller and accrued interest is negative.');
      }
    }
    var rows = flows.filter(function (f) { return f.pay > settle && f.end > settle && !(ex && f === cur); });
    if (!rows.length) fail('No cashflows remain after the settlement date.', 'settle');

    // price <-> yield
    var w = null, m = t.freq || 1, street = t.kind === 'gsec' && deal.basis === 'periodic' && t.freq === 2 && !t.amort.length && t.conv === 'T30' && !t.steps.length;
    // SEBI (yield to price, in force from 18-Aug-2025): price uses the due dates, not the days on which money is paid.
    var cfs = rows.map(function (f) { return { a: f.interest + f.principal, t: (f.end - settle) / 365 }; });
    var priceAt, basis = deal.basis;
    if (basis === 'annual' && !toCall && t.kind === 'corp' && t.freq === 1 && rows.length === 1 && end - settle <= 365) basis = 'simple';
    if (basis === 'simple') {
      if (rows.length !== 1) fail('Simple yield applies only when a single payment remains.', 'basis');
      priceAt = function (y) { return cfs[0].a / (1 + y * cfs[0].t); };
    } else if (street) {
      w = cur.period && !cur.period.regular ? d30e(settle, cur.end) / 180 : (180 - d30e(cur.start, settle)) / 180;
      priceAt = function (y) {
        if (rows.length === 1) return (rows[0].interest + rows[0].principal) / (1 + w * y / 2);
        return rows.reduce(function (s, f, i) { return s + (f.interest + f.principal) * Math.pow(1 + y / 2, -(i + w)); }, 0);
      };
    } else if (deal.basis === 'periodic') priceAt = function (y) { return pv(cfs, toAnnual(y, m)); };
    else priceAt = function (y) { return pv(cfs, y); };

    var y, dirtyExact, clean;
    if (deal.mode === 'price') {
      clean = r(+deal.value, 4);
      if (!(clean >= 1 && clean <= 1000)) fail('Clean price should be per ₹100 of face value, for example 99.50.', 'value');
      dirtyExact = clean / 100 * bal + accrued;
      y = solve(priceAt, dirtyExact);
      if (!isFinite(y)) fail('No yield fits this price.', 'value');
    } else {
      y = +deal.value / 100;
      if (y <= -0.5 || y >= 5) fail('Yield looks wrong. Enter it as a percentage, for example 9.25.', 'value');
      dirtyExact = priceAt(y);
      clean = r((dirtyExact - accrued) / bal * 100, 4);
    }

    var dp = deal.rounding === 'rupee' ? 0 : 2;
    var principalAmt = r(clean / 100 * bal * qty, 2), accruedAmt = r(accrued * qty, 2), consideration = r(principalAmt + accruedAmt, 2);
    var stampPct = deal.stampPct == null ? 0 : number(deal.stampPct, 'Stamp duty', 0, 1, 'stamp'), stamp = r(consideration * stampPct / 100, 0); // stamp duty is collected in whole rupees
    var out = rows.map(function (f, i) {
      var I = r(f.interest * qty, dp), P = r(f.principal * qty, 2);
      return {
        n: i + 1, start: f.start, due: f.end, pay: f.pay, days: f.days, interest: I, principal: P, total: r(I + P, 2), moved: f.pay !== f.end,
        type: P && I ? 'Interest + principal' : P ? 'Principal' : 'Interest', perBond: f.interest + f.principal, interestOne: f.interest, principalOne: f.principal, balance: f.balance * qty
      };
    });
    var act = out.map(function (o) { return { a: o.total, t: (o.due - settle) / 365 }; }), paid = out.map(function (o) { return { a: o.total, t: (o.pay - settle) / 365 }; });
    var ann = xirr(act, consideration), onPay = xirr(paid, consideration), mac = 0;
    act.forEach(function (c) { mac += c.t * c.a * Math.pow(1 + ann, -c.t); }); mac /= consideration;
    // the change in price for a change in the yield as it is quoted: nominal, simple or annualised
    var modified = basis === 'periodic' ? mac / (1 + y / m) : basis === 'simple' ? mac / (1 + y * cfs[0].t) : mac / (1 + ann);
    var inflow = r(out.reduce(function (s, o) { return s + o.total; }, 0), 2);
    if (![clean, y, ann, onPay, modified, consideration, stamp, inflow, mac].concat(out.map(function (o) { return o.total; })).every(isFinite)) fail('This quote could not be worked out. Check the bond terms.', 'value');
    if (adjust && cal.lastYear && parts(rows[rows.length - 1].pay).y > cal.lastYear) warn.push('Holiday list is published up to ' + cal.lastYear + '. Later dates are adjusted only for weekends and fixed national holidays.');

    return {
      terms: t, settle: settle, qty: qty, rows: out, yield: y, yieldBasis: basis, lastYear: basis !== deal.basis, option: t.option, annualYield: ann, payYield: onPay, // payYield: XIRR on the days on which money is paid
      nominalYield: t.freq > 1 ? toNominal(ann, t.freq) : ann, clean: clean, accruedPer100: accrued / bal * 100, dirty: clean + accrued / bal * 100,
      balancePerBond: bal, cleanOnFace: Math.abs(bal / (t.origFace || t.face) - 1) > 1e-6 ? r(clean * bal / (t.origFace || t.face), 4) : null, faceTotal: r(bal * qty, 2), principalAmt: principalAmt, accruedAmt: accruedAmt,
      accruedDays: cur && cur.start != null ? (t.conv === 'T30' ? (ex ? -d30e(settle, cur.end) : d30e(cur.start, settle)) : ex ? settle - cur.end : settle - cur.start) : 0, streetW: street ? w : null, adjusted: adjust, holidaysTo: cal.lastYear, accruedFrom: cur ? cur.start : null,
      consideration: consideration, stamp: stamp, stampPct: stampPct, rounding: deal.rounding || 'paise', payable: r(consideration + stamp, 2), inflow: inflow, gain: r(inflow - consideration, 2),
      macaulay: mac, modified: modified, exInterest: ex, recordDate: recordDate, nextDue: nextDue(flows, t, settle), nextIP: (rows.filter(function (f) { return f.interest > 0; })[0] || {}).end || null,
      lastDate: end, toCall: toCall, warnings: warn, source: t.imRows.length ? 'im' : 'terms', rounded: plain && plain.unit > 0.01 ? plain.unit : 0 // the published table was rounded to this many rupees, and the exact interest is used
    };
  }

  // The next payment of any kind, its record date, and whether that date was published or only counted back.
  function nextDue(flows, t, settle) { var f = flows.filter(function (x) { return x.end > settle; })[0]; return f && t.kind === 'corp' ? { due: f.end, record: recordOn(t, f.end), given: t.records[f.end] != null } : null; }

  function accruedTo(t, flows, cur, settle, end) {
    // interest since the last interest date, split where principal changed in between
    var ps = buildPeriods(t, settle, end), sum = 0, bal = openingBalance(t, ps[0].start);
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (p.start >= settle) break;
      if (p.start >= cur.start) sum += bal * t.face * earned(t, p, Math.min(p.end, settle));
      t.amort.forEach(function (x) { if (x.date === p.end && p.end <= settle) bal -= x.pct / 100; });
    }
    return sum;
  }

  // Which convention reproduces the IM's own interest amounts? Returns all, best first.
  // Is a cashflow table only a rounding of the bond's own interest? NSDL shows Rs 87 for 8.65% on Rs 1,000, where dealers use Rs 86.50. Real NSE deals agree with
  // the exact amounts (27 to 4). A table that differs by more than its rounding has its own rule, and is used as it is (there the deals agree with the table).
  // Returns { unit, exact: { date: interest } } or null. unit: 1 or 0.1 rupee when that is visible, else 0.01.
  function tableRounding(terms, rows, holidays) {
    var I = rows.map(function (x) { return +x.interest || 0; }).filter(Boolean), whole = function (k) { return I.every(function (v) { return Math.abs(v * k - Math.round(v * k)) < 1e-6; }); };
    if (!I.length || rows.filter(function (x) { return +x.principal > 0; }).length !== 1) return null; // repaid in parts: the table is used as it is
    var unit = whole(1) ? 1 : whole(10) ? 0.1 : 0.01, fit = matchConvention(terms, rows, holidays).filter(function (m) { return m.worst <= (unit === 0.01 ? 0.02 : unit / 2 + 0.001); }); if (!fit.length) return null;
    var best = unit > 0.01 ? fit.filter(function (m) { return m.conv === 'SEBI'; })[0] || fit[0] : fit[0]; return { unit: best.worst <= 0.006 ? 0.01 : unit, conv: best.conv, exact: best.exact };
  }
  function matchConvention(terms, imRows, holidays) {
    var out = [], cal = makeCalendar(holidays);
    Object.keys(CONVENTIONS).forEach(function (c) {
      try {
        var t = normTerms(Object.assign({}, terms, { conv: c, imRows: [] })), rows = imRows.map(function (x) { return { date: parseDate(x.date), interest: +x.interest || 0 }; });
        if (t.allot == null) return;
        var fl = buildFlows(t, t.allot, t.maturity, t.redemption, makeCalendar([]), false).filter(function (f) { return f.interest > 0; });
        var worst = 0, at = null, n = 0, exact = {}, lastD = rows[rows.length - 1].date, stop = buildFlows(Object.assign({}, t, { stopOnPay: true }), t.allot, t.maturity, t.redemption, cal, true).filter(function (f) { return f.final && f.interest > 0; })[0];
        if (lastD < t.maturity && t.maturity - lastD <= 10) fl = buildFlows(Object.assign({}, t, { maturity: lastD }), t.allot, lastD, t.redemption, makeCalendar([]), false).filter(function (f) { return f.interest > 0; }); // table ends on an early payment date
        rows.forEach(function (x) {
          if (!x.interest) return;
          var f = fl.filter(function (g) { return g.end === x.date; })[0];
          if (!f) { worst = Infinity; return; }
          var d = Math.abs(f.interest - x.interest), e = f.interest; if (stop && x.date === stop.end && Math.abs(stop.interest - x.interest) < d) { e = stop.interest; d = Math.abs(e - x.interest); } // the last interest may stop on the earlier working day
          exact[x.date] = e;
          n++; if (d > worst) { worst = d; at = x.date; }
        });
        if (n) out.push({ conv: c, worst: worst === Infinity ? worst : r(worst, 4), at: at, rows: n, exact: exact });
      } catch (e) { /* convention not applicable */ }
    });
    return out.sort(function (a, b) { return a.worst - b.worst; });
  }

  // ---------- ISIN ----------
  function isinValid(s) {
    s = String(s || '').toUpperCase();
    if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(s)) return false;
    var d = ''; for (var i = 0; i < 11; i++) d += parseInt(s[i], 36);
    var sum = 0; for (var j = 0; j < d.length; j++) { var v = +d[d.length - 1 - j]; if (j % 2 === 0) { v *= 2; if (v > 9) v -= 9; } sum += v; }
    return (10 - sum % 10) % 10 === +s[11];
  }
  function kindOf(isin) { return /^IN002\d{3}[XYZ]\d{3}$/.test(isin) ? 'tbill' : /^IN[0-9]/.test(isin) ? 'gsec' : 'corp'; }

  // The interest dates of one year, in words, so that an RM can check them.
  function cycleText(terms) { var t = normTerms(Object.assign({}, terms, { imRows: [], redemption: terms.redemption || 100 })), a = cycle(t), o = []; if (!t.freq) return ''; if (t.freq === 12) return t.eom && isMonthEnd(a) || parts(a).d === 31 ? 'on the last day of every month' : 'on day ' + parts(a).d + ' of every month'; for (var i = 0; i < t.freq; i++) o.push(addMonths(a, i * 12 / t.freq, t.eom && isMonthEnd(a))); return 'every year on ' + o.map(function (d) { return parts(d).m * 100 + parts(d).d; }).sort(function (x, y) { return x - y; }).map(function (x) { return x % 100 + ' ' + MON[Math.floor(x / 100) - 1]; }).join(', ').replace(/, ([^,]+)$/, ' and $1'); }
  // The date an IM table ends on, when that is neither maturity nor the working day before it.
  function endsEarly(terms, holidays) { var m = parseDate(terms.maturity), R = terms.imRows || [], l = Math.max.apply(null, R.map(function (x) { return parseDate(x.date); })); return R.length && l !== m && l !== makeCalendar(holidays).prev(m) && l !== beforeWeekend(m) ? l : null; }
  function cutShort(terms) { var t = normTerms(Object.assign({}, terms, { imRows: [], redemption: terms.redemption || 100 })), a = cycle(t); return t.freq > 1 && !t.eom && isMonthEnd(a) && parts(a).d < 31; }

  function inferred(terms) { var t = normTerms(Object.assign({}, terms, { imRows: [], redemption: terms.redemption || 100 })); return !!t.freq && t.anchor != null && cycle(t) !== t.anchor; } // the interest dates rest on allotment or maturity, not only on the date given

  return {
    cycle: cycle, inferred: inferred, endsEarly: endsEarly, quote: quote, cycleText: cycleText, cutShort: cutShort, checkTerms: normTerms, matchConvention: matchConvention, tableRounding: tableRounding, makeCalendar: makeCalendar, parseDate: parseDate, fmt: fmt, iso: iso, ser: ser, parts: parts,
    addMonths: addMonths, isMonthEnd: isMonthEnd, weekday: function (s) { return WD[weekday(s)]; }, xirr: xirr, toAnnual: toAnnual, toNominal: toNominal, round: r,
    isinValid: isinValid, kindOf: kindOf, CONVENTIONS: CONVENTIONS,
    number: number, misfit: misfit, SLACK: SLACK, spans: spans, weigh: weigh, beforeWeekend: beforeWeekend, afterWeekend: afterWeekend, _flows: function (terms, settle, holidays, adjust) { var c = makeCalendar(holidays), t = normTerms(terms, c); return buildFlows(t, parseDate(settle), t.maturity, t.redemption, c, adjust !== false); }
  };
});
