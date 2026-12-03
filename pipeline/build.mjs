// Step 4 of the daily pipeline: assemble a standalone site folder from the kit + this business's data,
// then build it to static files.
//   out/sites/<project>/            full copy of kit/ (this folder becomes the business's own repo)
//     src/content/site.json         from out/build/content.json
//     src/design/spec.json          from out/build/spec.json
//     public/media/                 the photos used, plus a 960 px copy of each large one for phones
//     dist/                         the built site that gets deployed
// Usage: node pipeline/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import sharp from 'sharp';
import { fixLight } from './lib/color.mjs';
import * as L from './lib/layouts.mjs';

const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const site = JSON.parse(fs.readFileSync('out/build/content.json', 'utf8'));
// Their YouTube video may since have been removed or made private: its still image then answers 404 and the page
// shows a broken thumbnail (verify fails on it). Drop it only on a clear 404; a network hiccup keeps the video.
// A model can also return a video with no usable id or an empty title (Tanmaya, run 26): the kit's schema rejects
// that and the whole build fails, so a video without an 11-character id is left out and an empty title gets their name.
if (site.video) {
  const id = String(site.video.youtube || '');
  const gone = !/^[A-Za-z0-9_-]{11}$/.test(id) ? `has no usable YouTube id ("${id}")`
    : (await fetch(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`, { method: 'HEAD', signal: AbortSignal.timeout(15000) }).catch(() => null))?.status === 404 ? `${id} no longer exists on YouTube` : '';
  if (gone) { console.log(`Video ${gone}: left out`); delete site.video; }
  else if (!String(site.video.title || '').trim()) site.video.title = T.name;
  fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1));
}
const spec = JSON.parse(fs.readFileSync('out/build/spec.json', 'utf8'));
spec.palette = fixLight(spec.palette); // light-ground text must pass on the card ground too (older specs predate this)
const DIR = path.resolve('out/sites', T.project);
const KIT = path.resolve('kit');
const t0 = Date.now();

// Remove the node_modules link on its own first, so a recursive delete can never walk into the kit's copy.
try { fs.unlinkSync(path.join(DIR, 'node_modules')); } catch { /* no link */ }
// On Windows a folder that is some process's current directory cannot be deleted, but its contents can.
try { fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); }
catch (e) {
  if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e;
  for (const f of fs.readdirSync(DIR)) fs.rmSync(path.join(DIR, f), { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
}
fs.cpSync(KIT, DIR, { recursive: true, filter: s => !/[\\/](node_modules|dist|\.astro)([\\/]|$)/.test(path.relative(KIT, s) ? '/' + path.relative(KIT, s) : '') });
// Only the section variants this site uses (its choice per slot and that variant's fallbacks, catalog.json): the
// pages find variants by file name, and Astro bundles the styles of every variant file it finds into every page
// (the whole library added ~150 KB of CSS before the first paint).
{
  const slotFile = (slot, v) => `${slot[0].toUpperCase()}${slot.slice(1)}${v[0].toUpperCase()}${v.slice(1)}.astro`;
  const keep = new Set();
  for (const slot of L.SLOTS) {
    let v = spec.recipe?.[slot];
    if (!v || !L.CAT.recipe[slot][v]) { L.variants(slot).forEach(x => keep.add(slotFile(slot, x))); continue; } // legacy preset: keep the slot whole
    for (let k = 0; v && k < 8; k++, v = L.CAT.recipe[slot][v].fallback) keep.add(slotFile(slot, v));
  }
  if (keep.has('FooterWordmark.astro')) keep.add('FooterColumns.astro');
  const dir = `${DIR}/src/sections`;
  for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.rmSync(`${dir}/${f}`);
}
// src/content and src/design are empty in the kit (git does not keep empty folders): create them.
for (const d of ['src/content', 'src/design']) fs.mkdirSync(`${DIR}/${d}`, { recursive: true });
fs.writeFileSync(`${DIR}/src/content/site.json`, JSON.stringify(site, null, 1));
// Fonts are self-hosted: one less outside server for phones to reach, and the site never depends on Google.
// Only the latin subsets are kept (Google serves one file per subset per weight).
async function selfHostFonts() {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
  const css = await (await fetch(spec.fonts.css, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })).text();
  const blocks = css.split(/(?=\/\* [\w-]+ \*\/)/).filter(b => /^\/\* latin \*\//.test(b.trim()));
  if (!blocks.length) throw new Error('no latin font faces in Google response');
  fs.mkdirSync(`${DIR}/public/fonts`, { recursive: true });
  let out = '', k = 0; const files = new Map();
  for (const b of blocks) {
    const url = (b.match(/url\((https:[^)]+\.woff2)\)/) || [])[1]; if (!url) continue;
    // A variable font is one file for every weight: Google lists it once per weight, it is downloaded once.
    const name = files.get(url) ?? `f${++k}.woff2`;
    if (!files.has(url)) fs.writeFileSync(`${DIR}/public/fonts/${name}`, Buffer.from(await (await fetch(url, { signal: AbortSignal.timeout(20000) })).arrayBuffer()));
    files.set(url, name);
    out += b.replace(url, `/fonts/${name}`);
    // The heading font is preloaded (Base.astro): the hero heading is often the largest thing on the first screen, and
    // a heading font arriving late repaints it, which phones count as the page appearing late.
    const fam = (b.match(/font-family:\s*'([^']+)'/) || [])[1], wt = +((b.match(/font-weight:\s*(\d+)/) || [])[1] || 400);
    if (fam === spec.fonts.display && wt === spec.fonts.weight) (spec.fonts.preload ||= []).push(`/fonts/${name}`);
  }
  fs.writeFileSync(`${DIR}/public/fonts/fonts.css`, out);
  return k;
}
let fontFiles = 0;
try { fontFiles = await selfHostFonts(); spec.fonts.css = '/fonts/fonts.css'; }
catch (e) { console.log(`Fonts stay on Google Fonts (${e.message})`); }
// Logo brightness: a mostly-white logo needs a dark chip on light grounds (and the reverse); the kit reads spec.logoTone.
if (site.logo) {
  try {
    const { data, info } = await sharp(path.join('out/build/site', site.logo)).ensureAlpha().resize(64, 64, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
    let sum = 0, n = 0;
    for (let i = 0; i < data.length; i += info.channels) { if (data[i + 3] < 128) continue; const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; sum += l; n++; }
    const mean = n ? sum / n : 128;
    spec.logoTone = mean > 170 ? 'light' : mean < 80 ? 'dark' : 'mixed';
  } catch { spec.logoTone = 'mixed'; }
}
fs.writeFileSync(`${DIR}/src/design/spec.json`, JSON.stringify(spec, null, 1));

// Media: only what the content uses.
fs.mkdirSync(`${DIR}/public/media`, { recursive: true });
let smalls = 0;
for (const im of site.images) {
  const src = `out/build/site${im.src}`;
  fs.copyFileSync(src, `${DIR}/public${im.src}`);
  // Smaller copies for phones and thumbnails (Img.astro lists them in srcset).
  for (const w of [480, 960]) if (im.w > w * 1.15) { await sharp(src).resize({ width: w }).webp({ quality: 72 }).toFile(`${DIR}/public${im.src.replace(/\.webp$/, `-${w}.webp`)}`); smalls++; }
}
if (site.logo) fs.copyFileSync(`out/build/site${site.logo}`, `${DIR}/public${site.logo}`);

fs.writeFileSync(`${DIR}/README.md`, `# ${site.business.name}: concept website by GKB Labs

Unofficial redesign concept of ${site.business.website}, built by the GKB Site Factory from the GKB kit.
All text and photos are the business's own, taken from its current website. Every page is noindex.

- Run: \`npm ci && npm run dev\` (http://localhost:4321)
- Build: \`npm run build\` (static files in \`dist/\`)
- Change text, photos or contact details: \`src/content/site.json\`
- Change the design: \`src/design/spec.json\` (options in \`src/design/catalog.json\` and \`fonts.json\`)
- How the code is organised: \`AGENTS.md\`

Before any official launch (needs the business's written permission): remove the concept strip and noindex
(\`src/layouts/Base.astro\`, \`public/_headers\`) and connect the enquiry form to their email.
`);

// Dependencies: in CI a clean install from the lock file; locally a link to the kit's installed copy.
if (process.env.CI) execSync('npm ci --no-audit --no-fund', { cwd: DIR, stdio: 'inherit' });
else fs.symlinkSync(path.join(KIT, 'node_modules'), path.join(DIR, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');

let out = '';
// Type check first: a mistake in the kit or a malformed content file stops here with a readable error.
try { execSync('npx astro check', { cwd: DIR, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 << 20 }); }
catch (e) {
  const log = `${e.stdout || ''}\n${e.stderr || ''}`;
  fs.writeFileSync('out/build/build-error.log', log);
  console.error('TYPE CHECK FAILED:\n' + log.split('\n').filter(l => /error|\.ts|\.astro/.test(l)).slice(-30).join('\n'));
  process.exit(1);
}
try { out = execSync('npx astro build', { cwd: DIR, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 << 20 }); }
catch (e) {
  const log = `${e.stdout || ''}\n${e.stderr || ''}`;
  fs.writeFileSync('out/build/build-error.log', log);
  console.error('BUILD FAILED. Last lines:\n' + log.split('\n').slice(-40).join('\n'));
  process.exit(1);
}
fs.writeFileSync('out/build/build.log', out);
const files = execSync('find dist -type f | wc -l', { cwd: DIR, encoding: 'utf8', shell: process.platform === 'win32' ? 'bash' : '/bin/sh' }).trim();
console.log(`Built ${T.project} in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${files} files, ${site.images.length} photos (${smalls} phone copies), ${fontFiles} font files -> ${path.relative(process.cwd(), DIR)}/dist`);
