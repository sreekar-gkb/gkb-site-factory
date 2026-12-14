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
import { uniquePhotos } from './unique-photos.mjs';
import { prefit } from './lib/photo-fit.mjs';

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
  else {
    if (!String(site.video.title || '').trim()) site.video.title = T.name;
    // The sharpest still YouTube has (missing sizes answer 404): hqdefault is only 480 px wide.
    for (const s of ['maxresdefault', 'sddefault']) {
      const r = await fetch(`https://i.ytimg.com/vi/${id}/${s}.jpg`, { method: 'HEAD', signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (r?.ok) { site.video.still = s; break; }
    }
  }
  fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1));
}
// The contact map's pin: without an embed of their own, the coordinates of their address (OpenStreetMap Nominatim:
// free, no key; a few requests per site, once: kept in content.json). A wrong pin is worse than none (a plain
// "RTC Colony" matched one 10 km from Rainbow's), so every match must lie within 4 km of their PIN code's area; tried
// as written, cleaned ("Pin:" and plot/unit prefixes removed), then each locality part with the PIN code, and at last
// the PIN code's area itself. Rainbow's address alone gave Google nothing to pin.
// An address that names no place finer than their city, state or country ("Address: Hyderabad, Telangana, India":
// FBM, runs 148-149, 13 Dec 2026) has nothing to pin: the contact page shows no map then (cityOnly), as a city-wide
// search pinned nothing and failed "contact map pins the business" in every round.
const LABEL = /^\s*(address|office|location|head office|corporate office|regd\.? office|studio)\s*[:.-]\s*/i;
const AREA_WORDS = /^(hyderabad|secunderabad|telangana|andhra pradesh|india|\d{6}|ts|tg|ap)$/i;
if (!site.business.map && site.business.address) {
  const rest = site.business.address.replace(LABEL, '').split(/[,\n]/).map(s => s.trim()).filter(s => s && !AREA_WORDS.test(s));
  const was = !!site.business.cityOnly;
  if (!rest.length && !/\b5\d{5}\b/.test(site.business.address)) { site.business.cityOnly = true; delete site.business.geo; console.log('Map pin: their address names only their city: no map'); }
  else delete site.business.cityOnly;
  if (was !== !!site.business.cityOnly) fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1));
}
if (!site.business.map && !site.business.geo && site.business.address && !site.business.cityOnly) {
  const a = site.business.address.replace(LABEL, ''), city = site.business.city || 'Hyderabad';
  const geocode = async q => {
    await new Promise(res => setTimeout(res, 1100)); // Nominatim: at most one request a second
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(q)}`,
      { headers: { 'User-Agent': 'gkb-site-factory/1.0 (concept site builder)' }, signal: AbortSignal.timeout(15000) }).then(x => x.json()).catch(() => []);
    return r[0] ? { lat: +(+r[0].lat).toFixed(6), lng: +(+r[0].lon).toFixed(6) } : null;
  };
  const km = (p, q) => { const R = 6371, d = x => x * Math.PI / 180; const dl = d(q.lat - p.lat), dn = d(q.lng - p.lng); return 2 * R * Math.asin(Math.sqrt(Math.sin(dl / 2) ** 2 + Math.cos(d(p.lat)) * Math.cos(d(q.lat)) * Math.sin(dn / 2) ** 2)); };
  const clean = a.replace(/pin\s*(code)?\s*[:.-]?\s*/ig, '').replace(/\b(h\.?\s*no|plot|flat|door|d\.?\s*no|s\.s\.b)\.?\s*[:.-]?\s*[\w/-]*,?/ig, '').replace(/\s+,/g, ',').replace(/[.\s]+$/, '').trim();
  const pin = (a.match(/\b5\d{5}\b/) || [])[0];
  const area = pin ? await geocode(`${pin}, India`) : null;
  const parts = clean.split(',').map(s => s.trim()).filter(s => s && !/^\d[\d\s/-]*$/.test(s) && !/^(hyderabad|telangana|india|\d{6})$/i.test(s));
  const tries = [a, clean, ...parts.map(p => [p, city, pin].filter(Boolean).join(', '))];
  for (const q of [...new Set(tries)]) {
    const g = await geocode(q);
    if (g && (!area || km(g, area) <= 4)) { site.business.geo = g; console.log(`Map pin: "${q}" -> ${g.lat},${g.lng}`); break; }
    if (g && area) console.log(`Map pin: "${q}" is ${km(g, area).toFixed(1)} km from PIN ${pin}: not used`);
  }
  if (!site.business.geo && area) { site.business.geo = area; console.log(`Map pin: their PIN code area ${pin} -> ${area.lat},${area.lng}`); }
  if (!site.business.geo) console.log('Map pin: their address could not be located; the map searches their name and address');
  fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1));
}
// Their own embed with only a view and no pin (no place, no !2z dropped pin) shows an empty map: its centre
// coordinates (!3d lat, !2d lng) pin them instead.
if (site.business.map && /\/maps\/embed\?pb=/.test(site.business.map) && !/!1s0x[0-9a-f]+|!2s[^!]{3,}|!2z[A-Za-z0-9+/=_-]{8,}/i.test(site.business.map)) {
  const lat = +(/!3d(-?\d+\.\d+)/.exec(site.business.map) || [])[1], lng = +(/!2d(-?\d+\.\d+)/.exec(site.business.map) || [])[1];
  if (lat && lng) { site.business.geo = { lat: +lat.toFixed(6), lng: +lng.toFixed(6) }; delete site.business.map; console.log(`Map pin: their embed has no pin; its centre ${lat},${lng} is used`); fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1)); }
}
const spec = JSON.parse(fs.readFileSync('out/build/spec.json', 'utf8'));
// Photos sharp enough for where they are shown large (hero, page banners, the big project tiles): lib/photo-fit.mjs.
// Not for a live site (LOCK_DESIGN=1, a rebuild): its photos stay where its design put them.
if (process.env.LOCK_DESIGN !== '1') {
  const changed = prefit(site, spec);
  if (changed.length) {
    console.log(`Sharper photos: ${changed.join('; ')}`);
    fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1));
    fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
  }
}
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
    // A photo too small for the variant shows in a smaller one, page by page (catalog.json photoFit, kit recipe.ts).
    for (let x of L.CAT.photoFit?.[slot]?.smaller || []) for (let k = 0; x && k < 8; k++, x = L.CAT.recipe[slot][x].fallback) keep.add(slotFile(slot, x));
  }
  if (keep.has('FooterWordmark.astro')) keep.add('FooterColumns.astro');
  const dir = `${DIR}/src/sections`;
  for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.rmSync(`${dir}/${f}`);
}
// src/content and src/design are empty in the kit (git does not keep empty folders): create them.
for (const d of ['src/content', 'src/design']) fs.mkdirSync(`${DIR}/${d}`, { recursive: true });
// A gallery lists each photo once (the "All" view showed a photo filed under two groups twice).
// Gallery pages point at groups by number (pages[].ref "20" or "3,5"): a group left empty is dropped and the numbers
// renumbered, and a page whose groups all emptied points at the groups now holding their photos (Inspace, run 69,
// 8 Dec 2026: "/vistara is a gallery page (20), but site.json has no content for it" stopped the build).
if (site.gallery?.groups) {
  const owner = new Map(), before = site.gallery.groups.map(g => [...g.images]);
  site.gallery.groups.forEach((g, k) => { g.images = g.images.filter(id => !owner.has(id) && owner.set(id, k)); });
  const newIdx = new Map(); let n = 0;
  site.gallery.groups.forEach((g, k) => { if (g.images.length) newIdx.set(k, n++); });
  const remap = k => newIdx.has(k) ? [newIdx.get(k)] : [...new Set(before[k].map(id => newIdx.get(owner.get(id))).filter(x => x != null))];
  for (const p of site.pages || []) if (p.kind === 'gallery' && p.ref) {
    const idx = [...new Set(String(p.ref).split(',').flatMap(x => remap(+x)))].sort((a, b) => a - b);
    if (idx.length) p.ref = idx.join(','); else delete p.ref;
  }
  site.gallery.groups = site.gallery.groups.filter(g => g.images.length);
}
// A page of theirs rebuilt from its blocks shows each photo once: their page can repeat one in two sections (Lucky,
// run 78, 9 Dec 2026: /portfolio showed m016 twice, and no repair changes their own page's photos).
// Nor does it show a photo too small for its tiles (about 300 px wide): Tejas (run 80, 9 Dec 2026) had two 128 px
// images on every page of theirs, blurry at 300 px, and no repair changes their own page's photos.
const widthOf = new Map((site.images || []).map(im => [im.id, im.w || 0]));
const tooSmall = id => widthOf.has(id) && widthOf.get(id) < 260;
for (const x of site.extraPages || []) {
  const seenX = new Set();
  for (const sec of x.sections || []) {
    sec.images = (sec.images || []).filter(id => !tooSmall(id) && !seenX.has(id) && seenX.add(id));
    if (sec.tiles) sec.tiles = sec.tiles.filter(t => !t.image || (!seenX.has(t.image) && seenX.add(t.image)));
    if (sec.tiles) for (const t of sec.tiles) if (t.image && tooSmall(t.image)) delete t.image;
  }
}
// A small photo now shown nowhere is left out of the site's photo list (verify: every listed photo appears; Vamshi,
// regression check, 9 Dec 2026: m003 was only on an extra page).
{
  const { images, ...rest } = site; const shownAnywhere = JSON.stringify(rest);
  site.images = (images || []).filter(im => !tooSmall(im.id) || shownAnywhere.includes(`"${im.id}"`));
}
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
    // A logo saved on its own opaque background (a JPG on white: Tanmaya's) is not a "light logo": the four corners are
    // opaque and the same colour. It is shown as a badge on that colour (spec.logoPlate), never inside a dark chip,
    // which drew a black frame around a white box.
    const px = (x, y) => { const i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
    const c = [px(0, 0), px(info.width - 1, 0), px(0, info.height - 1), px(info.width - 1, info.height - 1)];
    const same = c.every(p => p[3] > 240 && Math.abs(p[0] - c[0][0]) + Math.abs(p[1] - c[0][1]) + Math.abs(p[2] - c[0][2]) < 24);
    if (same) { spec.logoTone = 'plate'; spec.logoPlate = '#' + c[0].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join(''); }
    else delete spec.logoPlate;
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
// One photo once per page: a second showing outside banners and sliders gets another of their photos.
const swapped = uniquePhotos(path.join(DIR, 'dist'), JSON.parse(fs.readFileSync(path.join(DIR, 'src/content/site.json'), 'utf8')));
if (swapped) console.log(`Repeated photos replaced or left out: ${swapped}`);
const files = execSync('find dist -type f | wc -l', { cwd: DIR, encoding: 'utf8', shell: process.platform === 'win32' ? 'bash' : '/bin/sh' }).trim();
console.log(`Built ${T.project} in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${files} files, ${site.images.length} photos (${smalls} phone copies), ${fontFiles} font files -> ${path.relative(process.cwd(), DIR)}/dist`);
