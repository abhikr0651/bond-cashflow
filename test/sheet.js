'use strict';
// Works out the formulas of a finished workbook, as Excel would, after some cells have been changed. Covers only the functions that our file uses.
const DAY = 86400000, raw = v => (v instanceof Date ? v.getTime() / DAY : v);
function xirr(a, t) { const f = r => a.reduce((s, x, i) => s + x / Math.pow(1 + r, (t[i] - t[0]) / 365), 0); let lo = -0.99, hi = 10; for (let i = 0; i < 300; i++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; } return (lo + hi) / 2; }
const FN = { ROUND: (x, d) => { const k = Math.pow(10, d); return Math.sign(x) * Math.round(Number((Math.abs(x) * k).toPrecision(15))) / k; }, SUM: a => a.reduce((s, x) => s + (x || 0), 0), XIRR: xirr, TEXT: (x, f) => { if (!/;#,##0$/.test(f)) throw new Error('format ' + f); return Math.round(x).toLocaleString('en-IN'); }, IF: (c, a, b) => (c ? a : b) };
module.exports = function sheet(wb, change) { // change: { 'Quotation!H6': 20 }
  const seen = {}, get = (s, a) => { const k = s + '!' + a; if (k in seen) return seen[k]; if (change && k in change) return (seen[k] = change[k]); const v = wb.getWorksheet(s).getCell(a).value; return (seen[k] = v && typeof v === 'object' && 'formula' in v ? work(s, v.formula) : raw(v)); };
  const area = (s, a, b) => { const p = x => [x.replace(/\d/g, ''), +x.replace(/\D/g, '')], [c, r0] = p(a), [d, r1] = p(b), o = []; if (c !== d) throw new Error('one column only'); for (let r = r0; r <= r1; r++) o.push(get(s, c + r)); return o; };
  function work(s, f) {
    const js = f.match(/"[^"]*"|(?:\w+!)?\$?[A-Z]{1,2}\$?\d+(?::\$?[A-Z]{1,2}\$?\d+)?(?![\w(])|[A-Z]+(?=\()|\d+(?:\.\d+)?(?:e-?\d+)?|[-+*/^&(),=<>]/gi); if (js.join('') !== f.replace(/ (?=(?:[^"]*"[^"]*")*[^"]*$)/g, '')) throw new Error('cannot read ' + f);
    const code = js.map((t, i) => { if (/^"/.test(t)) return t; if (/^[A-Z]+$/i.test(t) && js[i + 1] === '(') { if (!FN[t]) throw new Error('function ' + t); return 'FN.' + t; } if (/^(?:\w+!)?\$?[A-Z]{1,2}\$?\d/.test(t)) { const [n, a] = t.includes('!') ? t.split('!') : [s, t], c = a.replace(/\$/g, '').split(':'); return c[1] ? 'area("' + n + '","' + c[0] + '","' + c[1] + '")' : 'get("' + n + '","' + c[0] + '")'; } return t === '^' ? '**' : t === '=' ? '==' : t === '&' ? '+""+' : t; }).join(' ');
    return new Function('FN', 'get', 'area', 'return ' + code.replace(/^ *- /, '-1 * '))(FN, get, area);
  }
  return get;
};
