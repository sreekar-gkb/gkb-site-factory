// Every layout shows all the text it is given. The text check ("all N text blocks and contact facts present",
// pipeline/verify.mjs) fails a site when a section variant drops a field (a title, a list item, a caption), and no
// repair round can fix that: the content is right, the template is not (Perfect Spaces, run 148, 14 Dec 2026: every
// highlights variant dropped the title of a lone highlight). This builds the kit with real content files and every
// variant of every slot, and lists the text each layout leaves out, before a site meets it.
//   node pipeline/text-coverage.mjs [sites/<project> ...]   (default: every sites/*/ with content.json and spec.json)
// Builds in out/coverage/ (a copy of kit/); 9 builds per site cover every variant (build k uses each slot's k-th).
// Exit 1 when some text is missing. Static HTML, no browser: the same text walk and normalising as verify.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd(), WORK = path.join(ROOT, 'out/coverage');
const CAT = JSON.parse(fs.readFileSync('kit/src/design/catalog.json', 'utf8'));
const SLOTS = Object.keys(CAT.recipe), ROUNDS = Math.max(...SLOTS.map(s => Object.keys(CAT.recipe[s]).length));
// The same walk as verify.mjs (keep in step with its SKIP).
const SKIP = new Set(['pages', 'menu', 'map', 'src', 'alt', 'id', 'slug', 'logos', 'youtube', 'labels', 'about', 'description', 'tagline', 'image', 'images', 'icon', 'website', 'socials', 'city', 'logo', 'ctas', 'eyebrow', 'link', 'whatsapp']);
const norm = s => (s || '').toLowerCase().replace(/[‘’“”"'`]/g, '').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
function texts(site) {
  const out = [];
  (function walk(v, k, at) {
    if (SKIP.has(k)) return;
    if (typeof v === 'string') { if (v.trim()) out.push([v, at]); return; }
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, k, `${at}.${i}`));
    if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, kk, at ? `${at}.${kk}` : kk);
  })(site, '', '');
  return out;
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
function pageText(dir) {
  let all = '';
  const walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith('.html')) {
      const h = fs.readFileSync(p, 'utf8');
      const values = [...h.matchAll(/data-value="([^"]*)"/g)].map(m => m[1]).join(' ');
      all += ' ' + decode(h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')) + ' ' + decode(values);
    }
  } };
  walk(dir);
  return norm(all);
}

// A fresh copy of the kit, its node_modules linked.
// The link to kit/node_modules goes first (unlinked, never followed), then the rest of the old copy.
const nm = path.join(WORK, 'node_modules');
try { if (fs.lstatSync(nm).isSymbolicLink()) { try { fs.unlinkSync(nm); } catch { fs.rmdirSync(nm); } } } catch {}
fs.rmSync(WORK, { recursive: true, force: true });
fs.cpSync('kit', WORK, { recursive: true, filter: s => !/^kit[\\/](node_modules|dist|\.astro)([\\/]|$)/.test(path.relative(ROOT, path.resolve(s))) });
fs.symlinkSync(path.join(ROOT, 'kit/node_modules'), path.join(WORK, 'node_modules'), 'junction');

const targets = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync('sites').map(d => `sites/${d}`);
const missing = new Map(); // "slot variant" or "-" -> [{ site, text, at }]
let built = 0, skipped = [];
for (const dir of targets) {
  const cf = path.join(dir, 'content.json'), sf = path.join(dir, 'spec.json');
  if (!fs.existsSync(cf) || !fs.existsSync(sf)) continue;
  const site = JSON.parse(fs.readFileSync(cf, 'utf8')), spec0 = JSON.parse(fs.readFileSync(sf, 'utf8'));
  const want = texts(site), name = path.basename(dir);
  fs.writeFileSync(path.join(WORK, 'src/content/site.json'), JSON.stringify(site));
  for (let k = 0; k < ROUNDS; k++) {
    const spec = structuredClone(spec0);
    spec.recipe = { ...spec.recipe };
    for (const s of SLOTS) { const vs = Object.keys(CAT.recipe[s]); spec.recipe[s] = vs[k % vs.length]; }
    fs.mkdirSync(path.join(WORK, 'src/design'), { recursive: true });
    fs.writeFileSync(path.join(WORK, 'src/design/spec.json'), JSON.stringify(spec));
    fs.rmSync(path.join(WORK, 'dist'), { recursive: true, force: true });
    const r = spawnSync(process.execPath, ['node_modules/astro/astro.js', 'build', '--silent'], { cwd: WORK, encoding: 'utf8' });
    if (r.status !== 0) { skipped.push(`${name} (round ${k}): ${(r.stderr || r.stdout).split('\n').find(l => /error|invalid/i.test(l)) || 'build failed'}`); break; }
    built++;
    const T = pageText(path.join(WORK, 'dist'));
    for (const [t, at] of want) {
      if (T.includes(norm(t))) continue;
      // The slot this text belongs to, by its place in the content (highlights.items.0.title -> highlights).
      const top = at.split('.')[0], slot = { intro: 'about', featured: 'projects', testimonials: 'reviews', clients: 'logos' }[top] || top;
      const key = SLOTS.includes(slot) ? `${slot} ${spec.recipe[slot]}` : `- ${top}`;
      if (!missing.has(key)) missing.set(key, []);
      missing.get(key).push({ site: name, at, text: t.slice(0, 70) });
    }
  }
  process.stdout.write(`${name}: ${built} builds so far\n`);
}
console.log(`\n${built} builds${skipped.length ? `; skipped: ${skipped.join(' | ')}` : ''}`);
for (const [key, list] of [...missing].sort((a, b) => b[1].length - a[1].length)) {
  const uniq = [...new Map(list.map(x => [`${x.site} ${x.at}`, x])).values()];
  console.log(`\n${key}: ${uniq.length} texts missing`);
  for (const x of uniq.slice(0, 6)) console.log(`  ${x.site}  ${x.at}  "${x.text}"`);
}
process.exit(missing.size ? 1 : 0);
