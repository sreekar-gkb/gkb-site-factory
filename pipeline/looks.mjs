// "Looks different" check: compares the finished home page with every earlier site by its rendered look, not by its
// design choices (spec-ai already makes those differ; this catches choices that differ on paper but look alike).
// Uses the photo-free full-page screenshots verify.mjs takes (out/build/shots/home-1440-plain.png, home-390-plain.png:
// every photo hidden, so a business's own photos never make two sites look alike or different) and small reference
// thumbnails of every earlier site kept in the repo (registry/looks/<project>-desktop.jpg, -phone.jpg).
//   structure  how light or dark each block of the first three screens is (layout, bands, rhythm, photo frames)
//   colour     the mix of colours over the same area (grounds, surfaces, accent)
// Two sites are "too alike" when both scores are high on desktop. No model calls.
// Usage: node pipeline/looks.mjs check        writes out/build/looks.json; exit 1 when too alike
//        node pipeline/looks.mjs save         stores this site's thumbnails in registry/looks/ (after it goes live)
//        node pipeline/looks.mjs matrix       prints every pair of stored sites (for calibrating the limits)
//        node pipeline/looks.mjs self         this build against its OWN stored look (pipeline/regress.mjs: a rebuild of a
//                                             live site must still look like it); writes out/build/looks-self.json, exit 1 when not
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const LOOKS = process.env.KIT_LOOKS || 'registry/looks'; // KIT_LOOKS: another folder (tests)
// Both above = too alike. Calibrated 2026-12-01 on photo-free shots: the three real sites score structure 0.33-0.58,
// colour 0.64-0.82 against each other; one business's content in another site's exact design scored 0.94 / 0.97.
// (Identical design choices are already stopped at the design step: spec-ai requires 9 of 17 to differ.)
const LIMIT = { structure: 0.85, colour: 0.90 };
// A rebuild against its own stored look (mode self): both must stay at or above these, on desktop and phone.
const SELF_LIMIT = { structure: 0.90, colour: 0.90 };
const VIEWS = { desktop: { shot: 'home-1440-plain.png', w: 1440, h: 2700, tw: 240 }, phone: { shot: 'home-390-plain.png', w: 390, h: 2400, tw: 120 } };

/** Top of a full-page screenshot (the first three screens), as a small JPEG thumbnail. */
async function thumb(file, v) {
  const meta = await sharp(file).metadata();
  return sharp(file).extract({ left: 0, top: 0, width: Math.min(meta.width, v.w), height: Math.min(meta.height, v.h) })
    .resize({ width: v.tw, height: Math.round(v.tw * v.h / v.w), fit: 'fill' }).jpeg({ quality: 70 }).toBuffer();
}

/** Structure: mean brightness of each block of a 12 x 60 grid. */
async function structure(buf) {
  const { data } = await sharp(buf).greyscale().resize(12, 60, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer({ resolveWithObject: true });
  return [...data];
}
/** Colour: share of pixels in each of 4x4x4 RGB bins. */
async function colours(buf) {
  const { data } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const h = new Array(64).fill(0); let n = 0;
  for (let i = 0; i < data.length; i += 3) { h[(data[i] >> 6) * 16 + (data[i + 1] >> 6) * 4 + (data[i + 2] >> 6)]++; n++; }
  return h.map(v => v / n);
}
// Rows of the two pages are aligned first (dynamic time warping, up to a fifth of the page either way), so a site
// with one extra band (a client strip, say) still matches the template it shares; then 1 = same brightness everywhere.
function simGrid(a, b) {
  const R = 60, C = 12, W = 12, row = (g, r) => g.slice(r * C, r * C + C);
  const cost = (i, j) => { const x = row(a, i), y = row(b, j); let s = 0; for (let k = 0; k < C; k++) s += Math.abs(x[k] - y[k]); return s / C / 128; };
  const D = Array.from({ length: R + 1 }, () => new Array(R + 1).fill(Infinity)), L = Array.from({ length: R + 1 }, () => new Array(R + 1).fill(0));
  D[0][0] = 0;
  for (let i = 1; i <= R; i++) for (let j = Math.max(1, i - W); j <= Math.min(R, i + W); j++) {
    const opts = [[D[i - 1][j - 1], L[i - 1][j - 1]], [D[i - 1][j], L[i - 1][j]], [D[i][j - 1], L[i][j - 1]]].sort((p, q) => p[0] - q[0])[0];
    D[i][j] = opts[0] + cost(i - 1, j - 1); L[i][j] = opts[1] + 1;
  }
  return 1 - D[R][R] / L[R][R];
}
const simHist = (a, b) => a.reduce((s, v, i) => s + Math.min(v, b[i]), 0);
async function features(buf) { return { s: await structure(buf), c: await colours(buf) }; }
function compare(a, b) {
  return { structure: +Math.max(0, simGrid(a.s, b.s)).toFixed(3), colour: +simHist(a.c, b.c).toFixed(3) };
}
const tooAlike = r => r.structure >= LIMIT.structure && r.colour >= LIMIT.colour;
const stored = () => fs.existsSync(LOOKS) ? [...new Set(fs.readdirSync(LOOKS).filter(f => f.endsWith('-desktop.jpg')).map(f => f.replace(/-desktop\.jpg$/, '')))] : [];

const mode = process.argv[2];
if (mode === 'save') {
  const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
  fs.mkdirSync(LOOKS, { recursive: true });
  for (const [k, v] of Object.entries(VIEWS)) fs.writeFileSync(path.join(LOOKS, `${T.project}-${k}.jpg`), await thumb(path.join('out/build/shots', v.shot), v));
  console.log(`Saved the look of ${T.project} in ${LOOKS}/`);
} else if (mode === 'matrix') {
  const sites = stored(), f = {};
  for (const p of sites) f[p] = await features(fs.readFileSync(path.join(LOOKS, `${p}-desktop.jpg`)));
  for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) console.log(sites[i].padEnd(36), sites[j].padEnd(36), JSON.stringify(compare(f[sites[i]], f[sites[j]])));
} else if (mode === 'check') {
  const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
  const mine = { desktop: await features(await thumb(path.join('out/build/shots', VIEWS.desktop.shot), VIEWS.desktop)), phone: await features(await thumb(path.join('out/build/shots', VIEWS.phone.shot), VIEWS.phone)) };
  const rows = [];
  for (const p of stored().filter(p => p !== T.project)) {
    const d = compare(mine.desktop, await features(fs.readFileSync(path.join(LOOKS, `${p}-desktop.jpg`))));
    const ph = fs.existsSync(path.join(LOOKS, `${p}-phone.jpg`)) ? compare(mine.phone, await features(fs.readFileSync(path.join(LOOKS, `${p}-phone.jpg`)))) : null;
    rows.push({ site: p, desktop: d, phone: ph, tooAlike: tooAlike(d) });
  }
  const alike = rows.filter(r => r.tooAlike);
  const out = { passed: !alike.length, limit: LIMIT, compared: rows.length, closest: rows.sort((a, b) => (b.desktop.structure + b.desktop.colour) - (a.desktop.structure + a.desktop.colour)).slice(0, 3), alike: alike.map(r => r.site) };
  fs.writeFileSync('out/build/looks.json', JSON.stringify(out, null, 1));
  console.log(out.passed ? `Looks different from all ${rows.length} earlier sites (closest: ${out.closest[0] ? `${out.closest[0].site} ${JSON.stringify(out.closest[0].desktop)}` : 'none'})`
    : `TOO ALIKE: ${alike.map(r => `${r.site} ${JSON.stringify(r.desktop)}`).join('; ')}`);
  process.exit(out.passed ? 0 : 1);
} else if (mode === 'self') {
  // A rebuild of a live site against the look saved when it went live (photo-free shots, so new photos do not count).
  // Below these on desktop or phone = the design changed. Calibrated 8 Dec 2026 (see SELF_LIMIT below).
  const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8')), out = { project: T.project, limit: SELF_LIMIT };
  if (!fs.existsSync(path.join(LOOKS, `${T.project}-desktop.jpg`))) { out.passed = true; out.note = 'no stored look for this site'; }
  else {
    for (const [k, v] of Object.entries(VIEWS)) {
      const ref = path.join(LOOKS, `${T.project}-${k}.jpg`); if (!fs.existsSync(ref)) continue;
      out[k] = compare(await features(await thumb(path.join('out/build/shots', v.shot), v)), await features(fs.readFileSync(ref)));
    }
    out.passed = ['desktop', 'phone'].every(k => !out[k] || (out[k].structure >= SELF_LIMIT.structure && out[k].colour >= SELF_LIMIT.colour));
  }
  fs.writeFileSync('out/build/looks-self.json', JSON.stringify(out, null, 1));
  console.log(`${out.passed ? 'Looks like its live version' : 'LOOKS DIFFERENT from its live version'}: ${JSON.stringify({ desktop: out.desktop, phone: out.phone })}`);
  process.exit(out.passed ? 0 : 1);
} else { console.error('Usage: node pipeline/looks.mjs check | save | matrix | self'); process.exit(2); }
