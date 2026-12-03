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

const read = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const verify = read('out/build/verify.json', {}), spec = read('out/build/spec.json'), site = read('out/build/content.json'), T = read('out/build/target.json', {});
const reg = read(process.env.KIT_REGISTRY || 'registry/kit-sites.json', []);
const used = L.used(reg, T.project);
const failed = (verify.results || []).filter(r => !r.pass).map(r => r.check);
const done = [], notMine = [];
const lightHeroes = ['panorama', 'frame', 'fullbleed', 'editorial']; // one photo on the first screen

/** Move a slot to a variant (or keep its variant) with parameters no other site has, preferring `want`. */
function setSlot(slot, variants, want = {}, why) {
  for (const v of variants) {
    if (slot !== 'motion' && !L.fits(site, slot, v)) continue;
    // Same variant: every parameter not being fixed keeps its value (closest unused combination first).
    const curV = slot === 'motion' ? spec.motion : spec.recipe[slot];
    const prefer = v === curV ? { ...(spec.params?.[slot] || {}), ...want } : want;
    const p = L.combos(slot, v, prefer).find(c => !used[slot].has(L.key(slot, v, c)) && Object.entries(want).every(([k, x]) => !(k in c) || c[k] === x));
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

for (const check of failed) {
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
const log = read('out/build/fixes.json', []);
log.push({ at: new Date().toISOString(), failed, changed: done, notFixable: notMine });
fs.writeFileSync('out/build/fixes.json', JSON.stringify(log, null, 1));
console.log(done.length ? `Fixed: ${done.join('; ')}` : 'Nothing this step can fix');
if (notMine.length) console.log(`Not a design problem (left as failed): ${notMine.join('; ')}`);
process.exit(done.length ? 0 : 3);
