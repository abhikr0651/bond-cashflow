'use strict';
/* Daily refresh of site/data from NSE and NSDL. Each source stands alone: if one fails or looks wrong, its old file stays.
   New files are written to a temporary folder and moved into place together at the end. Until then status.json says "running",
   and jobs/check.js lets nothing be published. Run: npm run refresh, then npm run check.
   Exit code 1 when an important source has been failing for 3 days or more. */
const fs = require('fs'), path = require('path'), X = require('./xlsx.js'), N = require('../site/js/readers.js'), E = require('../site/js/engine.js');
const DATA = process.env.BOND_DATA_DIR || path.join(__dirname, '../site/data'), NEW = DATA.replace(/[\/\\]+$/, '') + '.new', UA = { 'user-agent': 'bond-cashflow-refresh/1.0' };
const NSDL_LIST = 'https://www.indiabondinfo.nsdl.com/bds-service/v1/public/bdsinfo/listofsecurities?type=Active', NSDL_PAGE = 'https://nsdl.com/resources/data/detailed-list-debt-instruments';
const READER = 2; // raise it when site/js/readers.js reads a field differently, so that the first refresh may change many values
const istDay = d => new Date(+d + 19800000).toISOString().slice(0, 10), later = (a, b) => (a > b ? a : b);

function load(name) { try { return JSON.parse(fs.readFileSync(path.join(DATA, name + '.json'), 'utf8')) || {}; } catch (e) { return {}; } }
function stage(name, text) { JSON.parse(text); fs.mkdirSync(NEW, { recursive: true }); fs.writeFileSync(path.join(NEW, name + '.json'), text); }
async function get(url, kind, ms) {
  let last; for (let i = 0; i < 3; i++) {
    if (i) await new Promise(r => setTimeout(r, 4000 * i));
    try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms || 60000) }); if (!r.ok) { last = new Error('HTTP ' + r.status); if (r.status < 500 && r.status !== 429) break; continue; } const at = new Date(r.headers.get('last-modified') || NaN); return { body: kind === 'json' ? await r.json() : kind === 'bin' ? Buffer.from(await r.arrayBuffer()) : await r.text(), on: isNaN(at) ? null : istDay(at) }; } catch (e) { last = e; }
  }
  throw new Error(String((last.cause && last.cause.code) || last.message));
}

// ---------- is a file complete? ----------
// Compared with the bonds of the last good file that have not matured since. If that file is damaged, its last known count is used.
function whole(map, prev, count, floor, what, today) {
  const n = Object.keys(map).length; if (n < floor) throw new Error('only ' + n + ' ' + what);
  const alive = Object.keys(prev).filter(k => !(prev[k].maturity <= today)), gone = alive.filter(k => !map[k]).length;
  if (alive.length > floor) { if (gone > alive.length * 0.04) throw new Error(gone + ' of ' + alive.length + ' ' + what + ' are missing'); } else if (count > floor && n < count * 0.96) throw new Error(what + ' fell from ' + count + ' to ' + n);
}
// Default ratings disappear one by one, not together.
function defaultsStay(map, prev) { const old = Object.keys(prev).filter(k => prev[k].def && map[k]), lost = old.filter(k => !map[k].def).length; if (old.length >= 10 && lost > old.length * 0.3) throw new Error('D ratings are gone for ' + lost + ' of ' + old.length + ' bonds'); }

// ---------- NSE ----------
function nseBonds(csv, watch, nsdl, today) {
  const out = {}, W = {}, dup = {}, near = (a, b) => a > 0 && b > 0 && Math.abs(a - b) < 0.00501, finer = (a, b) => (String(a).length >= String(b).length ? a : b); (watch || []).forEach(w => { if (w.isin) W[w.isin] = w; });
  const lines = csv.trim().split(/\r?\n/).map(l => l.split(',').map(x => x.trim())), H = lines[0].map(h => h.toUpperCase()), at = n => { const i = H.indexOf(n); if (i < 0) throw new Error('column "' + n + '" is missing'); return i; };
  const c = { sym: at('SYMBOL'), name: at('NAME OF COMPANY'), ser: at('SERIES'), face: at('FACE VALUE'), paid: at('PAID UP VALUE'), rate: at('IP RATE'), list: at('DATE OF LISTING'), end: at('REDEMPTION DATE') };
  // Two sources that agree are right about the third: the coupon in NSE's bond file is sometimes cut off, mistyped or missing.
  const coupon = (kind, sym, rate, w, id) => {
    const feed = N.num(w.coupr), own = (nsdl[id] || {}).coupon; if (kind === 'tbill') return null; if (!(rate > 0) && kind === 'corp' && /^0/.test(sym)) return 0;
    if (near(feed, own) && !(near(rate, feed) && near(rate, own))) return finer(own, feed); if (!(rate > 0)) return null;
    const exact = [feed, own].find(v => near(v, rate) && String(v).length > String(rate).length); if (exact) return exact;
    return feed > 0 && !near(feed, rate) && !near(own, rate) ? null : rate; // NSE disagrees with itself and nobody settles it
  };
  const market = (o, w) => { if (w.credit_rating) { const g = N.ratingOf(w.credit_rating + (w.rating_agency ? ' | ' + w.rating_agency : '')); if (g.rating) o.rating = g.rating; if (g.def) o.def = true; } const ltp = N.num(w.ltP); if (ltp > 0) o.ltp = ltp; return o; };
  lines.slice(1).forEach(r => {
    const id = r.find(x => /^IN[A-Z0-9]{9}\d$/.test(x)); if (!id || !E.isinValid(id) || r.length < H.length) return;
    const sym = r[c.sym], end = N.isoDate(r[c.end]), listed = N.isoDate(r[c.list]), w = W[id] || {}, kind = E.kindOf(id); if (!end || end <= today) return;
    if (/^GS\d{6}[CP]$/.test(sym)) return; // stripped government securities: not covered
    const o = { issuer: r[c.name], symbol: sym, series: r[c.ser] }, face = N.num(r[c.face]), paid = N.num(r[c.paid]), rate = N.num(r[c.rate]);
    // NSE writes 0 or nothing where it has no coupon. Only a symbol that starts with 0 is a zero coupon bond.
    o.coupon = coupon(kind, sym, rate, w, id);
    if (face) { o.face = face; if (kind === 'corp' && rate > 0 && paid > 0 && paid < face) { delete o.face; o.part = true; } } // repaid in part, or only partly paid up: NSE does not say which, so the RM has to
    o.maturity = end; market(o, w); if (listed && E.parseDate(today) - E.parseDate(listed) <= 45) o.first = listed; N.clean(o);
    const e = out[id]; if (!e) { out[id] = o; return; }
    const d = dup[id] || (dup[id] = {}); ['coupon', 'face', 'maturity', 'part'].forEach(k => { if (e[k] !== o[k]) d[k] = 1; if (d[k]) delete e[k]; }); if (d.part) e.part = true; // two rows that differ: leave it to the RM
  });
  // Bonds that trade but have no usable row in the bond file: maturity and the rest come from NSDL.
  Object.keys(W).forEach(id => {
    const w = W[id], n = nsdl[id]; if (out[id] || !n || !E.isinValid(id) || !N.isBond(id) || !(n.maturity > today)) return;
    const o = { issuer: n.issuer, symbol: String(w.symbol || '').trim(), series: String(w.series || '').trim(), coupon: coupon('corp', String(w.symbol || ''), null, w, id), maturity: n.maturity }; if (o.coupon == null && n.coupon === 0) o.coupon = 0; out[id] = N.clean(market(o, w));
  });
  return out;
}
// NSE's price feed covers only the bonds that traded. Without the feed, yesterday's values stay. A D rating stays until NSE shows another one.
function carry(map, prev, feed) { Object.keys(map).forEach(k => { const o = prev[k], m = map[k]; if (!o) return; if (!feed) ['rating', 'ltp', 'def'].forEach(f => { if (m[f] == null && o[f] != null) m[f] = o[f]; }); else if (o.def && !m.rating) { m.def = true; if (o.rating) m.rating = o.rating; } }); return map; }

// ---------- NSDL ----------
const OVER = /redeem|matured|extinguish|delet|cancel/i;
function nsdlBonds(rows) {
  const H = rows[0].map(h => String(h).trim()), at = re => { const i = H.findIndex(h => re.test(h)); if (i < 0) throw new Error('column ' + re.source + ' is missing'); return i; };
  // Every heading that the reader needs. Without one of them, convertible or perpetual bonds would look like ordinary ones.
  const id = at(/^ISIN$/i), rt = at(/^Credit Rating$/i), ty = at(/^Coupon Type$/i), st = at(/^Instrument Status$/i), de = at(/^Security Description$/i), se = at(/^Series$/i); [/^Name of Issuer$/i, /^Face Value/i, /^Date of Allotment$/i, /^Date of Redemption/i, /^Coupon Rate/i, /^Frequency of Interest Payment$/i].forEach(at);
  const off = [], comp = {}, un = {}, active = {}; let strange = 0;
  rows.slice(1).forEach(r => {
    const k = String(r[id]).trim(), s = String(r[st]).trim(); if (/^active$/i.test(s)) active[k] = 1; else if (!OVER.test(s)) { off.push(k); if (!/^suspended$/i.test(s)) strange++; } // an unknown word is treated as suspended
    if (/compound/i.test(r[ty])) comp[k] = 1; if (N.listedWord(r[de] + ' ' + r[se]) === false) un[k] = 1;
  });
  if (strange > rows.length * 0.01) throw new Error('the status of ' + strange + ' bonds is not "Active" or "Suspended"');
  const map = N.table([rows[0]].concat(rows.slice(1).map(r => { const q = r.slice(); q[rt] = String(r[rt] || '').replace(/\(\s*\)/g, '').split(';').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).sort().join(', '); return q; }))); // NSDL gives the agencies in a new order every time
  Object.keys(map).forEach(k => { const o = map[k]; if (comp[k] && o.freq > 0) o.chk = [...new Set((o.chk || []).concat('freq'))]; if (un[k]) o.listed = false; delete o.desc; }); // "Compounding" with regular payments: ask
  return { map, active, suspended: [...new Set(off.filter(k => N.isBond(k)))].sort() };
}
// The newest default list on NSDL's page. Its own date is in its name.
function defaultList(html) {
  const l = (html.match(/href="([^"]+\.xlsx)"/gi) || []).map(x => x.slice(6, -1).replace(/&amp;/g, '&')).filter(u => /default/i.test(u)).map(x => { const u = new URL(x, NSDL_PAGE), m = /(\d{2})[.\-_]?(\d{2})[.\-_]?(20\d{2})\.xlsx$/i.exec(u.pathname); return { url: u.href, host: u.hostname, on: m && E.parseDate(m[3] + '-' + m[2] + '-' + m[1]) != null ? m[3] + '-' + m[2] + '-' + m[1] : null }; });
  if (!l.length) throw new Error('the link to the default list was not found'); const x = l.sort((a, b) => ((a.on || '') < (b.on || '') ? 1 : -1))[0]; if (x.host !== 'nsdl.com') throw new Error('the default list is on another site'); return { url: x.url, on: x.on };
}

// ---------- holidays ----------
// The new list replaces a year only when it has at least as many dates for it. A list that holds a year in part is added to it.
function holidays(old, list) { const years = d => d.reduce((o, x) => { (o[x.slice(0, 4)] = o[x.slice(0, 4)] || new Set()).add(x); return o; }, {}), a = years(old), b = years(list); Object.keys(b).forEach(y => { a[y] = a[y] && b[y].size < a[y].size ? new Set([...a[y], ...b[y]]) : b[y]; }); return Object.values(a).flatMap(s => [...s]).sort(); }

// ---------- ISINs that may never be shared ----------
// Once locked, a bond stays locked until a source gives a reason in so many words: matured, or active with a rating above D.
function lockList(old, now, info) {
  const never = new Set(now), released = {}; old.forEach(k => { if (never.has(k)) return; const why = info(k); if (why) released[k] = why; else never.add(k); }); return { never: [...never].sort(), released };
}

async function main() {
  const now = new Date(), today = istDay(now), status = load('status'), S = status.sources || {}, log = [], result = {}, old = { nsdl: load('nsdl'), bonds: load('bonds'), defaults: load('defaults'), locked: load('locked'), holidays: load('holidays') };
  fs.rmSync(NEW, { recursive: true, force: true }); const say = (o, dir) => fs.writeFileSync(path.join(dir || DATA, 'status.json'), JSON.stringify(o, null, 1) + '\n'); say({ at: status.at || null, running: now.toISOString(), sources: S });
  const step = async (name, key, fn) => {
    const s = S[name] || {}; try { const r = await fn(); S[name] = { ok: true, good: now.toISOString(), asOf: r.asOf, count: r.n }; result[key] = true; log.push('ok      ' + name + ': ' + r.n + ', dated ' + r.asOf); } catch (e) { S[name] = { ok: false, good: s.good || null, asOf: s.asOf || null, count: s.count, error: e.message, since: s.ok === false && s.since ? s.since : now.toISOString() }; log.push('FAILED  ' + name + ': ' + e.message + ' (old file kept)'); }
  }, count = n => (S[n] || {}).count || 0;
  const jobs = { list: get(NSDL_LIST, 'bin', 180000), csv: get('https://nsearchives.nseindia.com/content/equities/DEBT.csv', 'text'), watch: get('https://www.nseindia.com/api/liveBonds-traded-on-cm?type=bonds', 'json'), hol: get('https://www.nseindia.com/api/holiday-master?type=trading', 'json'), page: get(NSDL_PAGE, 'text') };
  Object.values(jobs).forEach(p => p.catch(() => {})); // each failure is reported by its own step

  let nsdl = N.unpack(old.nsdl), suspended = old.defaults.suspended || [], active = {}, watch = null, nse = old.bonds.bonds || {}, isins = old.defaults.isins || []; const before = nsdl;
  await step('NSDL bond list', 'nsdl', async () => {
    const f = await jobs.list, r = nsdlBonds(X.rows(f.body)), was = suspended; whole(r.map, before, count('NSDL bond list'), 15000, 'bonds', today); N.sane(r.map, before, null, old.nsdl.reader !== READER); defaultsStay(r.map, before);
    if (was.length >= 5 && !r.suspended.length) throw new Error('no bond is suspended any more; there were ' + was.length);
    Object.keys(r.map).forEach(k => { const p = before[k], m = r.map[k]; if (p && p.def && !m.rating && m.rated == null) { m.def = true; if (p.rating) m.rating = p.rating; } }); // an empty rating does not end a default
    const p = N.pack(r.map), asOf = f.on || today; stage('nsdl', '{"source":"NSDL India Bond Info, list of active securities","asOf":' + JSON.stringify(asOf) + ',"reader":' + READER + ',"fields":' + JSON.stringify(p.fields) + ',"rows":[\n' + p.rows.map(x => JSON.stringify(x)).join(',\n') + '\n]}\n');
    nsdl = r.map; active = r.active; suspended = [...new Set(r.suspended.concat(was.filter(k => !r.active[k] && !(k in r.map))))].sort(); return { n: Object.keys(r.map).length, asOf };
  });
  await step('NSE prices and ratings', 'watch', async () => { const f = await jobs.watch, w = f.body.data; if (!Array.isArray(w) || w.length < 200) throw new Error('too few bonds'); watch = w; return { n: w.length, asOf: today }; });
  await step('NSE bond file', 'nse', async () => {
    const f = await jobs.csv, prev = nse, asOf = f.on || today, had = String(old.bonds.asOf || '').slice(0, 10); if (f.on && S['NSE bond file'] && S['NSE bond file'].asOf && f.on < S['NSE bond file'].asOf) throw new Error('the file of ' + f.on + ' is older than the one held, of ' + had);
    const map = nseBonds(f.body, watch, nsdl, today); whole(map, prev, count('NSE bond file'), 3000, 'bonds', today); carry(map, prev, !!watch); N.sane(map, prev, ['issuer', 'coupon', 'maturity', 'face'].concat(watch ? [] : 'rating'), old.bonds.reader !== READER);
    stage('bonds', '{"source":"NSE debt master and NSE bond market watch","asOf":' + JSON.stringify(asOf) + ',"reader":' + READER + ',"bonds":{\n' + Object.keys(map).sort().map(k => JSON.stringify(k) + ':' + JSON.stringify(map[k])).join(',\n') + '\n}}\n'); nse = map; return { n: Object.keys(map).length, asOf };
  });
  await step('NSE holidays', 'hol', async () => {
    const h = [...new Set(((await jobs.hol).body.CBM || []).map(x => N.isoDate(x.tradingDate)).filter(Boolean))]; if (h.length < 8) throw new Error('too few holidays');
    stage('holidays', JSON.stringify({ source: 'NSE holiday master, corporate bond market (CBM)', asOf: today, dates: holidays(old.holidays.dates || [], h) }, null, 1) + '\n'); return { n: h.length, asOf: today };
  });
  await step('NSDL default list', 'def', async () => {
    const l = defaultList((await jobs.page).body), f = await get(l.url, 'bin'), on = l.on || f.on, had = old.defaults.asOf || ''; if (!on) throw new Error('the default list has no date'); if (on < had) throw new Error('the list of ' + on + ' is older than the one held, of ' + had); if (on > today) throw new Error('the list is dated ' + on);
    const ids = [...new Set(X.rows(f.body).flat().map(x => String(x).trim()).filter(x => /^IN[A-Z0-9]{9}\d$/.test(x)))]; if (ids.length < 150) throw new Error('only ' + ids.length + ' defaulted bonds'); if (ids.length < count('NSDL default list') * 0.96) throw new Error('defaulted bonds fell from ' + count('NSDL default list') + ' to ' + ids.length);
    isins = [...new Set(isins.concat(ids))].sort(); result.on = on; return { n: ids.length, asOf: on }; // a bond that leaves the list stays locked: the list gives no reason
  });
  if (result.def || (result.nsdl && isins.length)) stage('defaults', JSON.stringify({ source: 'NSDL: debt where the issuer has defaulted in redemption payment', asOf: result.on || old.defaults.asOf || null, checked: result.def ? today : old.defaults.checked || null, isins, suspended }) + '\n');
  const rated = k => [nsdl[k], nse[k]].some(o => o && o.def), L = lockList(old.locked.never || [], [...isins, ...suspended, ...Object.keys(nsdl).filter(k => nsdl[k].def), ...Object.keys(nse).filter(k => nse[k].def)], k => {
    const end = later((nsdl[k] || before[k] || {}).maturity || '', (nse[k] || {}).maturity || ''); if (end && end <= today) return 'matured on ' + end; return result.nsdl && active[k] && nsdl[k] && nsdl[k].rated && !rated(k) ? 'active at NSDL, rated ' + nsdl[k].rating : '';
  });
  const desk = load('desk-terms'); stage('locked', JSON.stringify({ asOf: today, never: L.never, unlisted: [...new Set(Object.keys(nsdl).filter(k => nsdl[k].listed === false && !(desk[k] && desk[k].listed)).concat(Object.keys(desk).filter(k => desk[k] && desk[k].listed === false)))].sort(), released: L.released }) + '\n');
  fs.readdirSync(NEW).forEach(f => fs.renameSync(path.join(NEW, f), path.join(DATA, f))); fs.rmSync(NEW, { recursive: true, force: true }); say({ at: now.toISOString(), sources: S }); console.log(log.join('\n'));
  const late = Object.keys(S).filter(k => S[k].ok === false && now - new Date(S[k].since) >= 3 * 864e5); if (late.length) { console.error('Failing for 3 days or more: ' + late.join(', ')); process.exitCode = 1; }
}
module.exports = { nseBonds, nsdlBonds, defaultList, holidays, lockList, carry, whole };
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 2; });
