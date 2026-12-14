// Automatic fix round: reads the checks that failed (out/build/verify.json) and changes the design so they pass,
// without ever giving the site a layout another site has (lib/layouts.mjs). The caller rebuilds and verifies again.
// Used by pipeline/daily.mjs and pipeline/restyle.mjs, at most two rounds per site.
//   slow first screen (LCP / Lighthouse)  -> a lighter hero (one photo) no other site uses
//   sideways scrolling                    -> offsets that can overflow (layered planes, ornaments, mirrored columns) off
//   slow scrolling                        -> calmer motion (crisp or calm, little parallax)
//   a section that never appears          -> reveals that only fade (nothing starts off-screen)
// Content and page checks (text, photos, pages, links) are not design problems: they are reported, not changed here.
// Usage: node pipeline/fix.mjs    exit 0 = something was changed (rebuild and verify again), 3 = nothing it can fix
import fs from 'node:fs';
import * as L from './lib/layouts.mjs';
import { swapStretched } from './lib/photo-fit.mjs';

// A live site's design is final (LOCK_DESIGN=1, pipeline/restyle.mjs rebuild): nothing here may change it.
if (process.env.LOCK_DESIGN === '1') { console.log('Design locked (a live site): nothing changed'); process.exit(3); }

const read = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const verify = read('out/build/verify.json', {}), spec = read('out/build/spec.json'), site = read('out/build/content.json'), T = read('out/build/target.json', {});
const reg = read(process.env.KIT_REGISTRY || 'registry/kit-sites.json', []);
const used = L.used(reg, T.project);
const failed = (verify.results || []).filter(r => !r.pass).map(r => r.check);
const done = [], notMine = [];
let siteChanged = false;
const lightHeroes = ['panorama', 'frame', 'fullbleed', 'editorial']; // one photo on the first screen
const BEHIND = ['fullbleed', 'editorial', 'frame']; // the photo fills the first screen (frame: 28% of a phone's, 47% of a desktop's, whatever the text)
const TITLES_ONLY = L.TITLES_ONLY; // services layouts without the services' descriptions

/** Move a slot to a variant (or keep its variant) with parameters no other site has, preferring `want`. */
// strict: every parameter in `want` must be one the variant has (a crop fix asking for wide frames must not settle
// for a layout with fixed tall frames: ISHERA, run 47, bento -> cards with 4:5 frames for 370x250 photos).
function setSlot(slot, variants, want = {}, why, strict = false) {
  for (const v of variants) {
    if (slot !== 'motion' && !L.fits(site, slot, v)) continue;
    // A services layout that shows only titles (list, bento) loses their descriptions, and the text check then fails
    // (Home Swarga, run 35: cards -> list dropped four service texts).
    if (slot === 'services' && TITLES_ONLY.has(v) && v !== spec.recipe.services && site.services?.items.some(s => s.text?.trim())) continue;
    // Same variant: every parameter not being fixed keeps its value (closest unused combination first).
    const curV = slot === 'motion' ? spec.motion : spec.recipe[slot];
    const prefer = v === curV ? { ...(spec.params?.[slot] || {}), ...want } : want;
    const p = L.combos(slot, v, prefer).find(c => !used[slot].has(L.key(slot, v, c)) && Object.entries(want).every(([k, x]) => strict ? c[k] === x : !(k in c) || c[k] === x));
    if (!p) continue;
    const before = slot === 'motion' ? `${spec.motion} ${JSON.stringify(spec.params?.motion || {})}` : `${spec.recipe[slot]} ${JSON.stringify(spec.params?.[slot] || {})}`;
    if (slot === 'motion') spec.motion = v; else spec.recipe[slot] = v;
    spec.params = { ...(spec.params || {}), [slot]: p };
    const after = `${v} ${JSON.stringify(p)}`;
    if (before !== after) { done.push(`${why}: ${slot} ${before} -> ${after}`); return true; }
    return false;
  }
  return false;
}

// Which sections a failed check names (pipeline/ui-checks.mjs puts the data-slot name first: "services: ...").
const detailsOf = check => String((verify.results || []).find(r => r.check === check)?.details || '');
const slotsIn = (text, re) => [...new Set([...text.matchAll(re)].map(m => m[1]).filter(s => spec.recipe?.[s]))];
// Variants that show a banner's photo smaller than full width, sharpest-looking first (kit/src/design/catalog.json).
// "type" is a full-width photo strip, not smaller. A photo too small even for a half-width frame (under 340 px: Roiretni,
// run 67, 8 Dec 2026, a 232 px photo still blown up in "split") goes to a layout with a small round photo or none.
const SMALLER = { pageHero: ['split', 'mosaic', 'minimal'], cta: ['split', 'columns', 'band', 'accent', 'minimal'] };
const TINY = { pageHero: ['minimal'], cta: ['minimal', 'columns'] };
const otherVariant = (slot, why, want = {}) => setSlot(slot, L.variants(slot).filter(v => v !== spec.recipe[slot]), want, why);
for (const check of failed) {
  if (/every photo, frame and section has its content/.test(check)) {
    // Empty photo frames (IDesign's service cards with no photos): that section moves to a variant whose content
    // minimum (catalog "min", L.fits) the site meets, so it never draws a frame it cannot fill.
    const d = detailsOf(check);
    const slots = slotsIn(d, /(?:no photo: |, )(\w+)(?: \(\.|: \d+ tall cards| cards \(\.)/g).concat(slotsIn(d, /empty sections: ([\w, ]+)/g));
    let any = false; for (const s of slots) any = otherVariant(s, 'empty photo frames') || any;
    // A first screen without a real photo: a one-photo hero (the photo fills the screen).
    // Only the layouts with the photo behind the headline (fullbleed, editorial) and frame show it whatever the headline's
    // length; panorama and frame put it under or beside the text, and a long headline pushed it off a phone's first
    // screen (Elaan, Teki's, Aaradhya and 13 others, 7-14 Dec 2026: panorama -> frame, still "no photo", failed).
    if (/the hero shows no photo or scene/.test(d)) any = setSlot('hero', BEHIND.filter(v => v !== spec.recipe.hero), {}, 'hero without a big photo') || setSlot('hero', lightHeroes.filter(v => v !== spec.recipe.hero), {}, 'hero without a big photo') || any;
    if (!any) notMine.push(check);
    continue;
  }
  if (/photos shown well/.test(check)) {
    // Stretched or over-cropped photos (Tanmaya's landscape photos in portrait tiles): frames follow the photos' own
    // shape (ratio auto), or the section moves to another variant.
    // The frame takes the photos' own shape: "wide" (16:10) for landscape photos, "tall" (4:5) for portrait ones
    // ("auto" is the variant's own shape, e.g. the list's 4:5, which kept cropping Tanmaya's 620x400 photos).
    const d = detailsOf(check);
    // Blown up (a 720 px photo across a 1440 px banner): first one of their sharper photos goes there and the layout
    // stays (lib/photo-fit.mjs; ISHERA, run 40: moving the hero to another full-width layout left it just as soft).
    const sharper = swapStretched(site, spec, d);
    if (sharper.changed.length) { done.push(...sharper.changed.map(c => `sharper photo: ${c}`)); siteChanged = true; }
    // No sharper photo of theirs: a layout that shows the photo smaller (a hero beside its text or in a frame).
    const soft = [...new Set([...d.matchAll(/(\w+): [\w-]+\.\w+ \d+px shown \d+px wide/g)].map(m => m[1]).filter(s => spec.recipe?.[s]))].filter(s => !sharper.slots.includes(s));
    for (const s of soft) {
      if (s === 'hero') setSlot('hero', ['split', 'frame', 'columns', 'arch', 'stack', 'mosaic'].filter(v => v !== spec.recipe.hero), {}, 'photos stretched: a hero that shows its photo smaller') || otherVariant(s, 'photos stretched: a layout that shows them smaller');
      // Banners: only layouts that really show the photo smaller (catalog.json). Any other variant could be the
      // full-width one: ISHERA (run 56, 8 Dec 2026) went from "framed" to "photo", which blew the banners up to
      // 1440 px, and the second repair round was spent undoing that.
      else if (SMALLER[s]) {
        const tiny = [...d.matchAll(new RegExp(String.raw`${s}(?: on \S+)?: [\w-]+\.\w+ (\d+)px shown`, 'g'))].some(m => +m[1] < 340);
        setSlot(s, (tiny ? TINY : SMALLER)[s].filter(v => v !== spec.recipe[s]), {}, 'photos stretched: a layout that shows them smaller') || otherVariant(s, 'photos stretched: a layout that shows them smaller');
      }
      else otherVariant(s, 'photos stretched: a layout that shows them smaller');
    }
    // Every section named in a "cropped too hard: a: x (..), b: y (..)" list, not only the first after "hard:"
    // (ISHERA run 58: "about: m017 (..), highlights: m028 (..)" fixed the about photo and never the highlights).
    // A photo shown twice by a section that borrows one (kit/src/lib/recipe.ts borrowed: about's extra photos, the
    // highlights, stats and reviews photo) when the home page already shows all of theirs (Vemanachary, run 66, 8 Dec
    // 2026, a one-page site): that section moves to a layout that borrows no photo.
    const BORROWS = { about: ['stack', 'statement', 'layers'], highlights: ['photo'], stats: ['band', 'split'], reviews: ['split'] };
    for (const s of new Set([...d.matchAll(/[\w-]+\.\w+ x\d+ \(([\w, ]+)\)/g)].flatMap(m => m[1].split(/,\s*/))))
      if (BORROWS[s]?.includes(spec.recipe[s])) setSlot(s, L.variants(s).filter(v => !BORROWS[s].includes(v)), {}, 'a photo shown twice: a layout that borrows no photo');
    for (const s of slotsIn(d, /(\w+): [\w-]+\.\w+ \(\d+x\d+ in a/g).filter(x => !soft.includes(x) && !sharper.slots.includes(x))) {
      // Every cropped photo of that section counts, not only the first: a mix of tall and wide photos goes in square
      // frames, which crop neither too hard (Sakae, run 87, 9 Dec 2026: its projects went auto -> tall -> wide, each
      // shape cropping the other photos).
      const shapes = [...d.matchAll(new RegExp(`${s}: \\S+ \\((\\d+)x(\\d+) in a`, 'g'))].map(m => +m[1] >= +m[2] * 1.15 ? 'wide' : +m[2] >= +m[1] * 1.15 ? 'tall' : 'square');
      // The check lists only the first two, so frames already set to the other shape in an earlier round also mean a mix.
      const had = spec.params?.[s]?.ratio, flip = (had === 'tall' && shapes[0] === 'wide') || (had === 'wide' && shapes[0] === 'tall');
      const want = !shapes.length ? { ratio: 'auto' } : { ratio: new Set(shapes).size > 1 || flip ? 'square' : shapes[0] };
      setSlot(s, [spec.recipe[s]], want, 'photos cropped: frames follow the photos\' shape', true) || setSlot(s, L.variants(s).filter(v => v !== spec.recipe[s]), want, 'photos cropped: frames follow the photos\' shape', true) || otherVariant(s, 'photos stretched or cropped');
    }
    continue;
  }
  if (/LCP|Lighthouse/.test(check)) {
    const cur = spec.recipe.hero;
    if (!lightHeroes.includes(cur)) setSlot('hero', lightHeroes, {}, 'slow first screen');
    // Already light: ornaments and planes on the first screen cost paint time.
    else setSlot('hero', [cur], { orn: 'none', plane: 'flat' }, 'slow first screen');
  } else if (/sideways/.test(check)) {
    for (const slot of L.SLOTS) if (spec.recipe[slot]) setSlot(slot, [spec.recipe[slot]], { plane: 'flat', orn: 'none', flip: 'no' }, 'sideways scrolling');
  } else if (/smooth scrolling/.test(check)) {
    setSlot('motion', ['crisp', 'calm'], { pace: 'brisk' }, 'slow scrolling');
  } else if (/section appears/.test(check)) {
    setSlot('motion', [spec.motion, 'crisp', 'calm'], { reveal: 'fade' }, 'sections not appearing');
  } else notMine.push(check);
}
spec.layout = L.layoutOf(spec, site);
fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
if (siteChanged) fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1));
const log = read('out/build/fixes.json', []);
log.push({ at: new Date().toISOString(), failed, changed: done, notFixable: notMine });
fs.writeFileSync('out/build/fixes.json', JSON.stringify(log, null, 1));
console.log(done.length ? `Fixed: ${done.join('; ')}` : 'Nothing this step can fix');
if (notMine.length) console.log(`Not a design problem (left as failed): ${notMine.join('; ')}`);
process.exit(done.length ? 0 : 3);
