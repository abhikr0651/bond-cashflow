'use strict';
// Reads the first sheet of an .xlsx file into rows of text. No packages needed: an .xlsx is a zip of XML files.
const zlib = require('zlib');

function entries(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not an .xlsx file');
  const n = buf.readUInt16LE(e + 10), out = {}; let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('damaged .xlsx file');
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), a = buf.readUInt16LE(p + 28), b = buf.readUInt16LE(p + 30), c = buf.readUInt16LE(p + 32), at = buf.readUInt32LE(p + 42);
    out[buf.toString('utf8', p + 46, p + 46 + a)] = { method, size, at }; p += 46 + a + b + c;
  }
  return out;
}
function read(buf, all, name) {
  const f = all[name]; if (!f) return '';
  const s = f.at + 30 + buf.readUInt16LE(f.at + 26) + buf.readUInt16LE(f.at + 28), raw = buf.subarray(s, s + f.size);
  return (f.method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, k) => k[0] === '#' ? String.fromCodePoint(k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : +k.slice(1)) : ENT[k] || m);
const runs = s => { let o = '', m; const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g; while ((m = re.exec(s))) o += text(m[1]); return o; };
const col = r => { let n = 0; for (const ch of r) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + c - 64; } return n - 1; };

function rows(buf) {
  const all = entries(buf), shared = (read(buf, all, 'xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).map(runs);
  const sheet = Object.keys(all).filter(k => /^xl\/worksheets\/sheet\d*\.xml$/.test(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0];
  if (!sheet) throw new Error('no sheet in the file');
  const xml = read(buf, all, sheet), out = [], rr = /<row\b[^>]*>([\s\S]*?)<\/row>/g; let m;
  while ((m = rr.exec(xml))) {
    const r = [], cr = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let c;
    while ((c = cr.exec(m[1]))) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1]), i = ref ? col(ref[1]) : r.length, type = (/\bt="(\w+)"/.exec(c[1]) || [])[1], body = c[2] || '', v = (/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body) || [])[1];
      r[i] = type === 's' ? shared[+v] || '' : type === 'inlineStr' ? runs(body) : v == null ? '' : type === 'str' || type === 'e' ? text(v) : v === '' ? '' : +v;
    }
    for (let i = 0; i < r.length; i++) if (r[i] === undefined) r[i] = '';
    out.push(r);
  }
  return out;
}
module.exports = { rows };
