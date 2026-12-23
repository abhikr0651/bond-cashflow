'use strict';
/* Looks at site/data before it is published. Run: npm run check, or node jobs/check.js <folder with the data as it was before the refresh>.
   Exit code 1, with the reasons, when something is missing. Nothing is then published and the page keeps its last good data. */
const fs = require('fs'), path = require('path'), N = require('../site/js/readers.js'), E = require('../site/js/engine.js'), FILES = ['bonds', 'nsdl', 'defaults', 'locked', 'holidays', 'payouts', 'desk-terms', 'status'];
function check(dir, oldDir) {
  const bad = [], D = {}, read = (d, n) => JSON.parse(fs.readFileSync(path.join(d, n + '.json'), 'utf8')), day = s => typeof s === 'string' && E.parseDate(s.slice(0, 10)) != null; FILES.forEach(n => { try { D[n] = read(dir, n); } catch (e) { bad.push(n + '.json cannot be read'); } }); if (bad.length) return bad;
  if (D.status.running) bad.push('the refresh did not finish'); ['bonds', 'nsdl', 'defaults', 'holidays'].forEach(n => { if (!day(D[n].asOf)) bad.push(n + '.json has no date'); });
  const nsdl = N.unpack(D.nsdl), nse = D.bonds.bonds || {}, never = new Set(D.locked.never || []), out = D.locked.released || {};
  const share = (map, what, floor, rules) => { const k = Object.keys(map); if (k.length < floor) bad.push('only ' + k.length + ' bonds in ' + what); if (k.some(x => !E.isinValid(x))) bad.push('a wrong ISIN in ' + what); rules.forEach(([name, least, f]) => { const n = k.filter(x => f(map[x])).length; if (n < k.length * least) bad.push(what + ': only ' + n + ' of ' + k.length + ' bonds have ' + name); }); };
  share(nsdl, 'the NSDL file', 15000, [['an issuer', 0.99, o => o.issuer], ['a maturity date', 0.97, o => o.maturity || o.perpetual], ['a face value', 0.97, o => o.face > 0], ['a coupon', 0.85, o => o.coupon != null || o.variable || o.rates], ['a frequency', 0.6, o => o.freq != null], ['an allotment date', 0.95, o => o.allot]]);
  share(nse, 'the NSE file', 3000, [['an issuer', 0.99, o => o.issuer], ['a maturity date', 0.99, o => o.maturity], ['a face value', 0.95, o => o.face > 0 || o.part], ['a coupon', 0.85, o => o.coupon != null]]);
  if ((D.defaults.isins || []).length < 150) bad.push('too few defaulted bonds'); if (!Array.isArray(D.defaults.suspended)) bad.push('no list of suspended bonds'); if ((D.holidays.dates || []).length < 8 || !D.holidays.dates.every(day)) bad.push('the holiday list is damaged');
  const free = [...(D.defaults.isins || []), ...(D.defaults.suspended || []), ...Object.keys(nsdl).filter(k => nsdl[k].def), ...Object.keys(nse).filter(k => nse[k].def)].filter(k => !never.has(k)); if (free.length) bad.push(free.length + ' defaulted, D-rated or suspended bonds are not locked, for example ' + free[0]);
  if (oldDir) { let was = []; try { was = read(oldDir, 'locked').never || []; } catch (e) { /* first run */ } const lost = was.filter(k => !never.has(k) && !out[k]); if (lost.length) bad.push(lost.length + ' locked bonds were released without a reason, for example ' + lost[0]); }
  Object.keys(D['desk-terms']).filter(k => k[0] !== '_').forEach(k => { try { if (!E.isinValid(k)) throw new Error('wrong ISIN'); E.checkTerms(Object.assign({ isin: k, kind: E.kindOf(k), conv: 'SEBI' }, D['desk-terms'][k])); } catch (e) { bad.push('desk-terms.json, ' + k + ': ' + e.message); } });
  return bad;
}
module.exports = { check };
if (require.main === module) { const bad = check(process.env.BOND_DATA_DIR || path.join(__dirname, '../site/data'), process.argv[2]); console.log(bad.length ? 'Not fit to publish:\n- ' + bad.join('\n- ') : 'The data are complete.'); process.exitCode = bad.length ? 1 : 0; }
