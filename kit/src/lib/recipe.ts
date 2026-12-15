// Which variant of each section this site uses, and with which parameters. spec.recipe picks slot by slot;
// anything it leaves out comes from the legacy preset in spec.home. Every variant lives in src/sections/ (or
// components/PageHero, Footer, Consult) and is described, with the parameters it honours and the least content it
// needs, in src/design/catalog.json. pipeline/spec-ai.mjs applies the same content-fit rules (count/fit below).
import CAT from '../design/catalog.json';
import { site, spec, img } from './site';

type Variant = { d: string; params: string[]; min: number; stats?: boolean; fallback?: string; place?: string; kind?: string };
export const CATALOG = CAT.recipe as unknown as Record<string, Record<string, Variant>>;
export const SLOTS = Object.keys(CATALOG);

const PRESETS: Record<string, Record<string, string>> = {
  showcase: { hero: 'fullbleed', about: 'badge', services: 'cards', highlights: 'icons', projects: 'grid', stats: 'band', process: 'steps', reviews: 'carousel', logos: 'wall', cta: 'band', pageHero: 'photo', footer: 'columns' },
  practice: { hero: 'split', about: 'stack', services: 'list', highlights: 'cards', projects: 'mosaic', stats: 'inline', process: 'rail', reviews: 'spotlight', logos: 'marquee', cta: 'band', pageHero: 'photo', footer: 'columns' },
};

/** Their photos in a sensible order for layered layouts (no logos, no repeats), excluding `skip`. */
export function photoPool(skip: string[] = []) {
  const logos = new Set(site.clients?.logos || []);
  const order = [site.hero.image, ...(site.featured?.images || []), site.intro?.image, ...(site.aboutPage?.images || []),
    ...(site.gallery?.groups.flatMap(g => g.images) || []), ...(site.servicePages?.flatMap(p => p.images) || []), ...site.services.items.map(s => s.image)];
  const out: string[] = [];
  for (const id of order) if (id && !logos.has(id) && !skip.includes(id) && !out.includes(id)) out.push(id);
  // Sections that borrow a photo from this pool (highlights, reviews, CTA, hero side photos) show it large: photos
  // sharp enough for that come first, each group in the order above (ISHERA, 7 Dec 2026: a 405 px project photo,
  // first in the list, was blown up to 676 px in the highlights).
  const w = new Map(site.images.map(i => [i.id, i.w || 0]));
  return [...out.filter(id => (w.get(id) ?? 0) >= 700), ...out.filter(id => (w.get(id) ?? 0) < 700)];
}

/**
 * The call-to-action band's photo: it is shown full width (up to 1440 px), so it takes the last photo of the pool that
 * is wide enough for that (the earlier ones go to the highlights, stats and hero side photos), else the widest photo
 * the site has, the hero included. SN Space (run 53, 8 Dec 2026): the pool's last photo, 540 px, was blown up to 1440.
 */
export function ctaPhoto(): string {
  const w = new Map(site.images.map(i => [i.id, i.w || 0]));
  const pool = photoPool([site.hero.image]);
  return pool.filter(id => (w.get(id) ?? 0) >= 1100).at(-1)
    ?? [...pool, site.hero.image].sort((a, b) => (w.get(b) ?? 0) - (w.get(a) ?? 0))[0] ?? site.hero.image;
}

/** How much content a slot has, the measure catalog.json "min" is compared with. */
export function count(slot: string, kind = 'either'): number {
  const c = site.clients;
  switch (slot) {
    case 'about': return site.intro ? new Set([site.intro.image, ...(site.aboutPage?.images || [])]).size : 0;
    case 'services': return site.services.items.length;
    case 'highlights': return site.highlights?.items.length ?? 0;
    case 'projects': return site.featured?.images.length ?? 0;
    case 'stats': return site.stats?.items.length ?? 0;
    case 'process': return site.process?.steps.length ?? 0;
    case 'reviews': return site.testimonials?.items.length ?? 0;
    case 'logos': return !c ? 0 : kind === 'logos' ? c.logos.length : Math.max(c.names.length, c.logos.length);
    default: return photoPool().length; // hero, cta, pageHero, footer
  }
}

/** Lossy variants, guarded here as well as in the design step (pipeline/lib/layouts.mjs): a legacy or
 *  hand-edited spec naming one must not silently drop content (services list/bento show titles only;
 *  full-screen heroes blow a weak photo up to full width). Their catalog fallbacks end at the lossy
 *  variant itself, so the guard jumps straight to a safe one. */
const TITLES_ONLY = new Set(['list', 'bento']);
const WIDE_HEROES = new Set(['fullbleed', 'editorial', 'panorama']);
const sharpestLandscape = () => Math.max(0, ...site.images.filter(i => i.w && i.h && i.w / i.h >= 1.1 && i.w / i.h <= 2.8 && !(site.clients?.logos || []).includes(i.id)).map(i => i.w));

/** The variant actually shown: the chosen one if their content suits it, else its fallback (catalog.json), in a chain. */
export function fit(slot: string, v: string): string {
  const opts = CATALOG[slot];
  let cur = Object.prototype.hasOwnProperty.call(opts, v) ? v : Object.keys(opts)[0];
  for (let k = 0; k < 8; k++) {
    if (slot === 'services' && TITLES_ONLY.has(cur) && site.services.items.some(s => s.text?.trim())) { cur = 'cards'; continue; }
    if (slot === 'hero' && WIDE_HEROES.has(cur) && sharpestLandscape() < 1100) { cur = 'split'; continue; }
    const o = opts[cur];
    const ok = count(slot, o.kind) >= o.min && (!o.stats || !!site.stats);
    if (ok || !o.fallback) return cur;
    cur = o.fallback;
  }
  return Object.keys(opts)[0];
}

/**
 * The variant that can show photo `id` sharply: `v` itself when its photo frame (catalog.json photoFit widths, px on a
 * 1440 px desktop) is at most `margin` times the photo's width, else the first of the slot's "smaller" variants that
 * is. Page banners, the call to action and the stats band show one photo across the whole screen; their photos are
 * often 540-800 px (Perfect Spaces, SN Space, Golden Star, Dec 2026: "stretched or blurry" in every repair round).
 */
type PhotoFit = { widths: Record<string, number>; smaller: string[] };
const PF = (CAT as unknown as { photoFit?: Record<string, PhotoFit | number> }).photoFit ?? {};
export function photoFit(slot: string, v: string, id?: string): string {
  const t = PF[slot] as PhotoFit | undefined, margin = (PF.margin as number) ?? 1.6;
  if (!t || !id) return v;
  const w = site.images.find(i => i.id === id)?.w || 0;
  const ok = (x: string) => (t.widths[x] ?? 0) <= w * margin;
  return ok(v) ? v : t.smaller.find(x => x !== v && ok(x)) ?? t.smaller[t.smaller.length - 1];
}

const chosen = { ...PRESETS[spec.home], ...(spec.recipe as Record<string, string>) };
export const recipe = Object.fromEntries(SLOTS.map(s => [s, fit(s, chosen[s])])) as Record<string, string>;
// The call to action shows one photo on every page (ctaPhoto): a variant it can fill.
recipe.cta = photoFit('cta', recipe.cta, ctaPhoto());

/**
 * The photos a home section borrows (the highlights, stats and reviews photo, about's extra photos): no two sections
 * get the same one, and photos the home page does not already show come first. Each section used to take the pool's
 * first photo, so about and highlights showed the same project photo twice on one page (Vemanachary, run 66, 8 Dec
 * 2026: a one-page site whose ten photos were all on the home page already).
 * Sections that need a photo choose first; when fresh ones run out the hero photo comes next (its banner showing is
 * not a repeat for the "photos shown well" check), then a repeat, which pipeline/fix.mjs repairs by moving that section
 * to a layout that borrows no photo. About's extra photos are optional: only fresh ones.
 */
let lent: Map<string, string[]> | undefined;
export function borrowed(slot: string, n = 1): string[] {
  if (!lent) {
    const want: [string, number, boolean][] = [
      // A section the site has no content for is not on the page: a photo lent to it was shown nowhere
      // (Viviktha: highlights "photo" and reviews "split" with no highlights or reviews took two gallery photos).
      ['highlights', recipe.highlights === 'photo' && site.highlights ? 1 : 0, true],
      ['stats', (recipe.stats === 'band' || recipe.stats === 'split') && site.stats && !site.stats.image ? 1 : 0, true],
      ['reviews', recipe.reviews === 'split' && (site as any).testimonials ? 1 : 0, true],
      ['about', recipe.about === 'stack' ? 1 : recipe.about === 'statement' || recipe.about === 'layers' ? 2 : 0, false],
    ];
    const shown = new Set([site.hero.image, site.intro?.image, ctaPhoto(), ...(site.featured?.images || []), ...site.services.items.map(s => s.image)].filter(Boolean));
    const pool = photoPool([site.hero.image, site.intro?.image ?? '']);
    // The hero photo is a safe second showing only when no section below the hero shows it already.
    const below = new Set([site.intro?.image, ...(site.featured?.images || []), ...site.services.items.map(s => s.image)].filter(Boolean));
    const fresh = pool.filter(id => !shown.has(id)), repeat = [...(below.has(site.hero.image) ? [] : [site.hero.image]), ...pool.filter(id => shown.has(id))];
    const taken = new Set<string>();
    const take = (list: string[], k: number) => list.filter(id => !taken.has(id)).slice(0, k).map(id => (taken.add(id), id));
    lent = new Map(want.map(([s, k, need]) => [s, need ? take([...fresh, ...repeat], k) : take(fresh, k)]));
  }
  return (lent.get(slot) ?? []).slice(0, n);
}

/** Parameters of a slot that its variant honours (catalog.json "params"), defaults left out. */
/**
 * Photos the home page's own sections show (hero, intro, services, projects, call to action and every borrowed one).
 * Content of a page their site does not have is shown on the home page below them (About, a service, the gallery):
 * there it leaves these photos out, so the home page shows each photo once (Elaan, run 82, 9 Dec 2026: the intro
 * photo and two service photos came back in the embedded About and service sections, three times each).
 */
export function homeShown(): Set<string> {
  for (const s of ['highlights', 'stats', 'reviews', 'about']) borrowed(s, 0);
  // Only photos the home page really shows: a CTA or stats layout without a photo shows none, and a gallery photo
  // counted as "shown" there vanished from every page (Discounted Interior, Viviktha: "all photos appear" failed).
  const statsPics = site.stats && STATS_PHOTO.has(statsVariant()) ? [site.stats.image ?? lent?.get('stats')?.[0] ?? site.hero.image] : [];
  return new Set([site.hero.image, site.intro?.image, CTA_PHOTO.has(recipe.cta) ? ctaPhoto() : undefined, ...(site.featured?.images || []),
    ...site.services.items.map(s => s.image), ...statsPics, ...[...(lent?.entries() ?? [])].filter(([k]) => k !== 'stats').flatMap(([, v]) => v)].filter(Boolean) as string[]);
}
/** CTA and stats layouts that show a photo. */
const CTA_PHOTO = new Set(['card', 'photo', 'split']), STATS_PHOTO = new Set(['band', 'split']);
/** The stats layout the home page uses: a photo too small for the full-width band moves to a smaller one (photoFit). */
export function statsVariant(): string {
  return photoFit('stats', recipe.stats, site.stats ? site.stats.image ?? borrowed('stats')[0] ?? site.hero.image : undefined);
}
export const notOnHome = (ids: string[]) => { const h = homeShown(); return ids.filter(id => !h.has(id)); };

export function params(slot: string): Record<string, string> {
  const allowed = CATALOG[slot][recipe[slot]]?.params ?? [];
  const P = CAT.params as Record<string, Record<string, string>>;
  const mine = (spec.params as Record<string, Record<string, string>>)[slot] ?? {};
  return Object.fromEntries(allowed.filter(k => mine[k] && mine[k] !== Object.keys(P[k])[0]).map(k => [k, mine[k]]));
}
/** Data attributes for a section's root element: data-flip, data-ratio, data-orn, data-align, data-plane (global.css). */
// data-slot names the section on the page, so a failed check (pipeline/ui-checks.mjs) can say which slot to repair.
export const P = (slot: string) => ({ 'data-slot': slot, ...Object.fromEntries(Object.entries(params(slot)).map(([k, v]) => [`data-${k}`, v])) });

/** Heroes that put the navigation over their photo. */
export const overlayHero = recipe.hero === 'fullbleed' || recipe.hero === 'editorial';

/** A year ("1987") is shown as is; other numbers count up when they come into view. */
export const isYear = (v: string) => /^(19|20)[0-9][0-9]$/.test(v);

/** Column span for the LAST of `n` single-cell items in a grid of `cols`, so the final row has no empty cell
 *  (used instead of dropping photos). `taken` = cells already used by larger items. */
/** A photo grid whose last tile stretches over the empty columns of its row: the widest photo goes last, and the
 *  tile stretches only as far as that photo stays sharp (shown at most 1.75x its width; a 540 px photo spread over a
 *  1240 px gallery row looked soft). width = the grid's widest layout (desktop), widthM = on a phone. */
export function sharpLast(ids: string[], cols: number, colsM = 2, width = 1240, widthM = 358, gap = 14) {
  const list = [...ids];
  if (list.length > 1) { let k = 0; list.forEach((id, i) => { if (img(id).w > img(list[k]).w) k = i; }); list.push(...list.splice(k, 1)); }
  const w = list.length ? img(list[list.length - 1]).w : 0;
  const fit = (want: number, c: number, total: number) => { const col = (total - gap * (c - 1)) / c; let s = want; while (s > 1 && w * 1.75 < s * col + (s - 1) * gap) s--; return s; };
  return { ids: list, span: fit(lastSpan(list.length, cols), cols, width), spanM: fit(lastSpan(list.length, colsM), colsM, widthM) };
}
export const lastSpan = (n: number, cols: number, taken = 0) => { const r = (n + taken) % cols; return r === 0 ? 1 : 1 + (cols - r); };
