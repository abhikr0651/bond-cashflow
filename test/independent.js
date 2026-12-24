'use strict';
/* A second bond calculator, written only for the tests, straight from the rules. It must never import anything from site/js.
   SEBI NCS master circular of 15-Oct-2025, Chapter III: interest runs to the due date; only the payment moves (interest to the next
   working day, the last payment to the one before); a year with 29 February counts as 366 days for the whole of that interest year.
   Yield to price: cashflows are discounted from their due dates, compounded once a year. Market practice, seen in NSE deals: a bond that pays
   yearly and has one payment left, due within 365 days, is discounted at simple interest. Interest is added up day by day here, which is slow but hard to get wrong. */
const DAY = 864e5, d = s => Date.parse(s + 'T00:00:00Z') / DAY, ymd = n => { const x = new Date(n * DAY); return [x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()]; };
const monthLength = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const back = (n, months, day) => { const [y, m, dd] = ymd(n), t = new Date(Date.UTC(y, m - months, 1)), Y = t.getUTCFullYear(), M = t.getUTCMonth(); return Date.UTC(Y, M, Math.min(day || dd, monthLength(Y, M))) / DAY; };
const NATIONAL = ['0-26', '3-1', '3-14', '4-1', '7-15', '9-2', '11-25']; // 26 Jan, 1 Apr, 14 Apr, 1 May, 15 Aug, 2 Oct, 25 Dec: used for years NSE has not published yet
const working = (n, hol) => { const x = new Date(n * DAY), w = x.getUTCDay(), years = new Set([...hol].map(h => ymd(h)[0])); return w !== 0 && w !== 6 && !hol.has(n) && (years.has(x.getUTCFullYear()) || !NATIONAL.includes(x.getUTCMonth() + '-' + x.getUTCDate())); };

// Coupon dates counted back from maturity. A bond allotted between two coupon dates has a shorter first period, or a longer one if firstIP is given.
function dueDates(b) { const step = 12 / b.freq, mat = d(b.maturity), from = b.firstIP ? d(b.firstIP) - 1 : d(b.allot), o = []; for (let k = 0; ; k++) { const x = back(mat, k * step); if (x <= from) break; o.unshift(x); } return o; }
// Length of the year in which each day of the bond's life falls. Years are counted from allotment when that is a coupon day, else back from maturity.
function yearLengths(b) {
  const a = d(b.allot), z = d(b.maturity), step = 12 / b.freq; let start = z; for (let k = 0; back(z, k * step) >= a; k++) if (back(z, k * step) === a) start = a;
  const marks = [start]; for (let k = 1; marks[0] > a; k++) marks.unshift(back(start, 12 * k)); for (let k = 1; marks[marks.length - 1] < z; k++) marks.push(back(start, -12 * k));
  const len = new Map(); for (let i = 1; i < marks.length; i++) { const days = []; for (let n = Math.max(marks[i - 1], a); n < Math.min(marks[i], z); n++) days.push(n); const leap = days.some(n => ymd(n)[1] === 1 && ymd(n)[2] === 29); days.forEach(n => len.set(n, leap ? 366 : 365)); }
  return len;
}
function interest(b, len, from, to) { const c = {}; for (let n = from; n < to; n++) c[len.get(n)] = (c[len.get(n)] || 0) + 1; return b.face * b.coupon / 100 * ((c[365] || 0) / 365 + (c[366] || 0) / 366); }
function flows(b, hol) {
  const len = yearLengths(b); let start = d(b.allot);
  return dueDates(b).map((end, i, all) => { const last = i === all.length - 1; let pay = end; while (!working(pay, hol)) pay += last ? -1 : 1; const f = { start, end, pay, interest: interest(b, len, start, end), principal: last ? b.face : 0 }; start = end; return f; });
}
function quote(b, deal, holidays) {
  const hol = new Set(holidays.map(d)), s = d(deal.settle), all = flows(b, hol), cur = all.find(f => f.end > s), ex = b.recordDays > 0 && s > cur.end - b.recordDays, rows = all.filter(f => f.end > s && f.pay > s && !(ex && f === cur));
  const simple = b.freq === 1 && rows.length === 1 && rows[0].end - s <= 365, dirty = rows.reduce((v, f) => v + (f.interest + f.principal) / (simple ? 1 + deal.y / 100 * (f.end - s) / 365 : Math.pow(1 + deal.y / 100, (f.end - s) / 365)), 0), accrued = interest(b, yearLengths(b), cur.start, s) - (ex ? cur.interest : 0);
  const cents = x => (x < 0 ? -1 : 1) * Math.round(Math.abs(x) * 100 + 1e-7) / 100, clean = Math.round((dirty - accrued) / b.face * 1e6) / 1e4, principal = cents(clean / 100 * b.face * deal.qty), acc = cents(accrued * deal.qty), consideration = cents(principal + acc);
  return { rows, clean, principal, accrued: acc, consideration, stamp: Math.floor(consideration * 1e-6 + 0.5) }; // 0.0001%, to the nearest rupee
}
function irr(flowList, price) { let lo = -0.9, hi = 5; for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2, v = flowList.reduce((x, f) => x + f.a / Math.pow(1 + m, f.t), 0); if (v > price) lo = m; else hi = m; } return (lo + hi) / 2; }
module.exports = { flows, quote, irr, d };
