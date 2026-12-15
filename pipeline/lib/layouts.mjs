// Layouts: a section slot's (or motion's) VARIANT plus the values of the parameters that variant honours.
// The kit's catalog (kit/src/design/catalog.json) lists every variant, its parameters, the least content it needs and
// its fallback. A site's layouts are recorded in registry/kit-sites.json ("layout"); spec-ai.mjs never gives a new
// site a layout that an earlier site has in the same slot. Shared by spec-ai.mjs, daily.mjs, library.mjs.
// Content-fit rules mirror kit/src/lib/recipe.ts (count/fit) and kit/src/pages/index.astro (what is shown).
import fs from 'node:fs';

export const CAT = JSON.parse(fs.readFileSync(new URL('../../kit/src/design/catalog.json', import.meta.url), 'utf8'));
export const SLOTS = Object.keys(CAT.recipe);
/** Slots that take part in "no reuse": every section slot, and motion. */
export const LAYOUT_SLOTS = [...SLOTS, 'motion'];

export const variants = slot => Object.keys(slot === 'motion' ? CAT.motion.presets : CAT.recipe[slot]);
export const paramNames = (slot, v) => (slot === 'motion' ? Object.keys(CAT.motion.params) : CAT.recipe[slot]?.[v]?.params ?? []);
export const paramValues = (slot, name) => Object.keys(slot === 'motion' ? CAT.motion.params[name] : CAT.params[name]);
export const describe = (slot, v) => (slot === 'motion' ? CAT.motion.presets[v] : CAT.recipe[slot][v].d);

/** The parameters of a layout, completed with defaults (first option) and limited to what the variant honours. */
export function fullParams(slot, v, params = {}) {
  return Object.fromEntries(paramNames(slot, v).map(n => [n, paramValues(slot, n).includes(params?.[n]) ? params[n] : paramValues(slot, n)[0]]));
}
/** "variant|a=x,b=y": two sites with the same key look the same in that slot. */
export const key = (slot, v, params) => [v, ...Object.entries(fullParams(slot, v, params)).map(([n, x]) => `${n}=${x}`)].join('|');
/** Every parameter combination of a variant, the given params first, then those differing from them in the fewest places. */
export function combos(slot, v, prefer = {}) {
  const names = paramNames(slot, v);
  let out = [{}];
  for (const n of names) out = out.flatMap(c => paramValues(slot, n).map(x => ({ ...c, [n]: x })));
  const want = fullParams(slot, v, prefer);
  const dist = c => names.filter(n => c[n] !== want[n]).length;
  return out.map(c => [c, dist(c)]).sort((a, b) => a[1] - b[1]).map(([c]) => c);
}
export const layoutsOf = (slot, v) => combos(slot, v).length;

/** Their distinct photos for layered layouts (as kit/src/lib/recipe.ts photoPool). */
export function photoPool(site) {
  const logos = new Set(site.clients?.logos || []);
  const order = [site.hero?.image, ...(site.featured?.images || []), site.intro?.image, ...(site.aboutPage?.images || []),
    ...(site.gallery?.groups.flatMap(g => g.images) || []), ...(site.servicePages?.flatMap(p => p.images) || []), ...(site.services?.items || []).map(s => s.image)];
  return [...new Set(order.filter(id => id && !logos.has(id)))];
}
/** How much content a slot has (as kit/src/lib/recipe.ts count). */
export function count(site, slot, kind = 'either') {
  const c = site.clients;
  switch (slot) {
    case 'about': return site.intro ? new Set([site.intro.image, ...(site.aboutPage?.images || [])]).size : 0;
    case 'services': return site.services?.items.length ?? 0;
    case 'highlights': return site.highlights?.items.length ?? 0;
    case 'projects': return site.featured?.images.length ?? 0;
    case 'stats': return site.stats?.items.length ?? 0;
    case 'process': return site.process?.steps.length ?? 0;
    case 'reviews': return site.testimonials?.items.length ?? 0;
    case 'logos': return !c ? 0 : kind === 'logos' ? c.logos.length : Math.max(c.names.length, c.logos.length);
    default: return photoPool(site).length;
  }
}
/** Heroes that spread their photo across the whole screen (about 1,450-1,700 px wide on a desktop). */
export const WIDE_HEROES = new Set(['fullbleed', 'editorial', 'panorama']);
/** Their widest landscape work photo (logos left out): what a full-screen hero could show. */
export const sharpestLandscape = site => Math.max(0, ...(site.images || [])
  .filter(i => i.w && i.h && i.w / i.h >= 1.1 && i.w / i.h <= 2.8 && !(site.clients?.logos || []).includes(i.id)).map(i => i.w));
/** A full-screen hero needs a photo this wide (the check fails a photo shown over 1.75x its width). */
export const WIDE_HERO_MIN = 1100;
/**
 * Whether their content suits a variant as it is (no fallback needed). With `photos` (choosing a design), a
 * full-screen hero also needs a photo sharp enough for it: ISHERA (run 40) had only 770 px photos, its editorial hero
 * showed one 1,690 px wide and failed "photos shown well" in every repair round.
 */
export const TITLES_ONLY = new Set(['list', 'bento']);
export function fits(site, slot, v, { photos = true } = {}) {
  if (slot === 'motion') return true;
  const o = CAT.recipe[slot][v];
  if (photos && slot === 'hero' && WIDE_HEROES.has(v) && sharpestLandscape(site) < WIDE_HERO_MIN) return false;
  // Services layouts that show only titles (list, bento) drop the services' descriptions, and the text check then
  // fails (Home Swarga, run 35; ISHERA, run 47, where the design itself chose bento): not chosen for such a site.
  if (photos && slot === 'services' && TITLES_ONLY.has(v) && site.services?.items?.some(s => s.text?.trim())) return false;
  return !!o && count(site, slot, o.kind) >= o.min && (!o.stats || !!site.stats);
}
/** Legacy spec.home presets (mirrors kit/src/lib/recipe.ts PRESETS: keep in step). */
export const PRESETS = {
  showcase: { hero: 'fullbleed', about: 'badge', services: 'cards', highlights: 'icons', projects: 'grid', stats: 'band', process: 'steps', reviews: 'carousel', logos: 'wall', cta: 'band', pageHero: 'photo', footer: 'columns' },
  practice: { hero: 'split', about: 'stack', services: 'list', highlights: 'cards', projects: 'mosaic', stats: 'inline', process: 'rail', reviews: 'spotlight', logos: 'marquee', cta: 'band', pageHero: 'photo', footer: 'columns' },
};
/** The variant a site actually shows for a choice (the catalog's fallback chain, as recipe.ts fit).
 *  Lossy variants are jumped over explicitly (their chains end at the lossy variant): titles-only
 *  services when descriptions exist go to cards, a full-screen hero without a sharp enough photo to split. */
export function shownVariant(site, slot, v) {
  if (slot === 'motion') return v;
  let cur = CAT.recipe[slot][v] ? v : variants(slot)[0];
  for (let k = 0; k < 8; k++) {
    if (slot === 'services' && TITLES_ONLY.has(cur) && site.services?.items?.some(s => s.text?.trim())) { cur = 'cards'; continue; }
    if (slot === 'hero' && WIDE_HEROES.has(cur) && sharpestLandscape(site) < WIDE_HERO_MIN) { cur = 'split'; continue; }
    if (fits(site, slot, cur)) break;
    const fb = CAT.recipe[slot][cur]?.fallback;
    if (!fb) break;
    cur = fb;
  }
  return cur;
}
/** Whether the slot appears on the site at all (a site without reviews has no reviews layout). */
export function isShown(site, slot, recipe) {
  switch (slot) {
    case 'about': return !!site.intro;
    case 'highlights': return !!site.highlights;
    case 'projects': return !!site.featured;
    case 'stats': return !!site.stats && recipe.hero !== 'split';
    case 'process': return !!site.process;
    case 'reviews': return !!site.testimonials;
    case 'logos': return !!site.clients && fits(site, 'logos', shownVariant(site, 'logos', recipe.logos), { photos: false });
    default: return true;
  }
}
/** A site's layouts per slot ({ variant, params } or null when the slot is not shown), from its spec and content. */
export function layoutOf(spec, site) {
  // Preset-only specs (legacy spec.home) record the variant the kit actually shows, not null.
  const recipe = { ...(PRESETS[spec.home] || {}), ...(spec.recipe || {}) };
  const out = {};
  for (const slot of SLOTS) {
    const v = recipe[slot] && CAT.recipe[slot][recipe[slot]] ? recipe[slot] : null;
    out[slot] = v && isShown(site, slot, recipe) ? { variant: shownVariant(site, slot, v), params: fullParams(slot, shownVariant(site, slot, v), spec.params?.[slot]) } : null;
  }
  const m = CAT.motion.presets[spec.motion] ? spec.motion : 'calm';
  out.motion = { variant: m, params: fullParams('motion', m, spec.params?.motion) };
  return out;
}
/** Layouts earlier sites use, per slot: Map key -> project. Registry entries without "layout" (older ones) count by
 *  their recipe with default parameters. */
export function used(registry, exceptProject) {
  const out = Object.fromEntries(LAYOUT_SLOTS.map(s => [s, new Map()]));
  for (const r of registry) {
    if (r.project === exceptProject) continue;
    const L = r.layout || Object.fromEntries([...SLOTS.filter(s => r.recipe?.[s]).map(s => [s, { variant: r.recipe[s], params: {} }]), ...(r.motion ? [['motion', { variant: r.motion, params: {} }]] : [])]);
    for (const s of LAYOUT_SLOTS) if (L[s]?.variant) out[s].set(key(s, L[s].variant, L[s].params), r.project);
  }
  return out;
}
/** Capacity per slot: variants and layouts in the catalog, and how many no site uses yet. */
export function capacity(registry, extra = []) {
  const u = used([...registry, ...extra]);
  return Object.fromEntries(LAYOUT_SLOTS.map(s => {
    const vs = variants(s), usedVariants = new Set([...u[s].keys()].map(k => k.split('|')[0]));
    const layouts = vs.reduce((n, v) => n + layoutsOf(s, v), 0);
    return [s, { variants: vs.length, unusedVariants: vs.filter(v => !usedVariants.has(v)).length, layouts, usedLayouts: u[s].size, unusedLayouts: layouts - u[s].size }];
  }));
}
