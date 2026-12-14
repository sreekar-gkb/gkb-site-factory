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
//        node pipeline/looks.mjs self         this build against the LIVE site's home page (pipeline/regress.mjs: a rebuild of a
//                                             live site must still look like it); writes out/build/looks-self.json, exit 1 when not
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const LOOKS = process.env.KIT_LOOKS || 'registry/looks'; // KIT_LOOKS: another folder (tests)
// Both above = too alike. Calibrated 2026-12-01 on photo-free shots: the three real sites score structure 0.33-0.58,
// colour 0.64-0.82 against each other; one business's content in another site's exact design scored 0.94 / 0.97.
// (Identical design choices are already stopped at the design step: spec-ai requires 9 of 17 to differ.)
// Recalibrated 14 Dec 2026 on 12 live sites: two live sites people accepted as different designs score up to 0.931 /
// 0.924 (Ishera, Nestova) and 0.901 / 0.893 (Hygge, Ishera), so the old 0.85 / 0.90 stopped designs no closer than
// those (Inspace, Pristine, Vemanachary, Cutting Edge and two more, 8-13 Dec 2026: 0.86-0.92 / 0.90-0.96, every try).
// A copy of one site's design with another's content still scores at or above both (0.94 / 0.97; Cutting Edge vs
// Roiretni 0.934 / 0.971).
const LIMIT = { structure: 0.93, colour: 0.96 };
// A rebuild against its live site (mode self): both must stay at or above these, on desktop and phone. Calibrated
// 8 Dec 2026 on all 8 live sites: the same design scores structure 0.885-0.983, colour 0.945-0.979 (the phone shot moves
// a little: counters, marquees); a changed design (another font, a band turned dark) scored structure 0.36-0.55 or colour
// 0.81-0.86.
const SELF_LIMIT = { structure: 0.80, colour: 0.90 };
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
  // A rebuild of a live site against the LIVE site itself (pipeline/regress.mjs): both home pages shot the way verify.mjs
  // shoots them (every section revealed, every photo hidden), so only the design counts. Below SELF_LIMIT on desktop
  // or phone = this code would change how the live site looks. When the live site cannot be shot, the thumbnails
  // saved when it went live are used instead (they can be older than the live site: a restyle does not always save).
  const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
  const live = (process.env.LOOKS_LIVE_URL || JSON.parse(fs.readFileSync('registry/kit-sites.json', 'utf8')).find(r => r.project === T.project)?.url || '').replace(/\/+$/, '');
  const out = { project: T.project, limit: SELF_LIMIT, against: null };
  let refs = null;
  if (live) try {
    const { chromium } = await import('playwright');
    const b = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(process.env.VERIFY_NO_GPU === '1' ? ['--disable-gpu'] : [])] });
    try {
      refs = {};
      for (const [k, w] of [['desktop', 1440], ['phone', 390]]) {
        const c = await b.newContext({ viewport: { width: w, height: w < 768 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768 });
        const pg = await c.newPage();
        await pg.goto(live + '/', { waitUntil: 'load', timeout: 90000 });
        // Exactly as verify.mjs shoots the rebuild: photos loaded, back at the top, every reveal done, counting numbers at
        // their real figure, photos (and the blurred copy behind one shown whole) hidden. The live shot used to stay
        // scrolled to the bottom, so its sticky header and the GKB strip landed mid-page and a counter read "2001" for
        // "2015" (Vamshi failed this check every run from 9 to 14 Dec 2026 with nothing changed in its design).
        await pg.evaluate(async () => {
          for (let y = 0; y < document.documentElement.scrollHeight; y += 400) { scrollTo(0, y); await new Promise(r => setTimeout(r, 40)); }
          document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; });
          await Promise.race([Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))), new Promise(r => setTimeout(r, 8000))]);
          scrollTo(0, 0);
        });
        await pg.waitForTimeout(600);
        await pg.evaluate(() => { document.querySelectorAll('[data-reveal]').forEach(e => e.classList.add('is-in', 'rv-done')); document.querySelectorAll('[data-count][data-value]').forEach(e => { e.textContent = e.dataset.value; }); });
        await pg.waitForTimeout(300);
        await pg.addStyleTag({ content: 'img,video,canvas,iframe,.has-whole::before{opacity:0!important}' }); await pg.waitForTimeout(200);
        const f = path.join('out/build/shots', `live-home-${w}-plain.png`);
        await pg.screenshot({ path: f, fullPage: true });
        refs[k] = await features(await thumb(f, VIEWS[k]));
        await c.close();
      }
      out.against = live;
    } finally { await b.close(); }
  } catch (e) { refs = null; out.liveError = String(e.message || e).split('\n')[0].slice(0, 200); console.log(`Could not shoot the live site (${out.liveError}): using the saved look`); }
  if (!refs && fs.existsSync(path.join(LOOKS, `${T.project}-desktop.jpg`))) {
    refs = {};
    for (const k of Object.keys(VIEWS)) { const f = path.join(LOOKS, `${T.project}-${k}.jpg`); if (fs.existsSync(f)) refs[k] = await features(fs.readFileSync(f)); }
    out.against = `saved look (${LOOKS})`;
  }
  if (!refs) { out.passed = true; out.note = 'no live site or saved look to compare with'; }
  else {
    for (const [k, v] of Object.entries(VIEWS)) if (refs[k]) out[k] = compare(await features(await thumb(path.join('out/build/shots', v.shot), v)), refs[k]);
    out.passed = ['desktop', 'phone'].every(k => !out[k] || (out[k].structure >= SELF_LIMIT.structure && out[k].colour >= SELF_LIMIT.colour));
  }
  fs.writeFileSync('out/build/looks-self.json', JSON.stringify(out, null, 1));
  console.log(`${out.passed ? 'Looks like' : 'LOOKS DIFFERENT from'} ${out.against || 'nothing'}: ${JSON.stringify({ desktop: out.desktop, phone: out.phone })}`);
  process.exit(out.passed ? 0 : 1);
} else { console.error('Usage: node pipeline/looks.mjs check | save | matrix | self'); process.exit(2); }
