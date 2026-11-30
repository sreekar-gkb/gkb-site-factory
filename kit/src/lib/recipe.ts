// Which variant of each section this site uses. spec.recipe picks slot by slot; anything it leaves out comes
// from the legacy preset in spec.home. All variants live in src/sections/ and are described for the design
// step in src/design/catalog.json.
import { site, spec } from './site';

const PRESETS = {
  showcase: { hero: 'fullbleed', about: 'badge', services: 'cards', highlights: 'icons', projects: 'grid', stats: 'band', process: 'steps', reviews: 'carousel', logos: 'wall', cta: 'band', pageHero: 'photo', footer: 'columns' },
  practice: { hero: 'split', about: 'stack', services: 'list', highlights: 'cards', projects: 'mosaic', stats: 'inline', process: 'rail', reviews: 'spotlight', logos: 'marquee', cta: 'band', pageHero: 'photo', footer: 'columns' },
} as const;

export const recipe = { ...PRESETS[spec.home], ...spec.recipe } as {
  hero: 'fullbleed' | 'split' | 'editorial' | 'arch' | 'mosaic'; about: 'badge' | 'stack' | 'statement';
  services: 'cards' | 'list' | 'rail' | 'bento'; highlights: 'icons' | 'cards' | 'statement'; projects: 'grid' | 'mosaic' | 'masonry' | 'rail';
  stats: 'band' | 'inline'; process: 'rail' | 'steps'; reviews: 'carousel' | 'spotlight'; logos: 'wall' | 'marquee';
  cta: 'band' | 'split' | 'accent'; pageHero: 'photo' | 'split' | 'type'; footer: 'columns' | 'wordmark';
};

/** Heroes that put the navigation over their photo. */
export const overlayHero = recipe.hero === 'fullbleed' || recipe.hero === 'editorial';

/** Their photos in a sensible order for layered layouts (no logos, no repeats), excluding `skip`. */
export function photoPool(skip: string[] = []) {
  const logos = new Set(site.clients?.logos || []);
  const order = [site.hero.image, ...(site.featured?.images || []), site.intro?.image, ...(site.aboutPage?.images || []),
    ...(site.gallery?.groups.flatMap(g => g.images) || []), ...(site.servicePages?.flatMap(p => p.images) || []), ...site.services.items.map(s => s.image)];
  const out: string[] = [];
  for (const id of order) if (id && !logos.has(id) && !skip.includes(id) && !out.includes(id)) out.push(id);
  return out;
}

/** A year ("1987") is shown as is; other numbers count up when they come into view. */
export const isYear = (v: string) => /^(19|20)[0-9][0-9]$/.test(v);

/** Column span for the LAST of `n` single-cell items in a grid of `cols`, so the final row has no empty cell
 *  (used instead of dropping photos). `taken` = cells already used by larger items. */
export const lastSpan = (n: number, cols: number, taken = 0) => { const r = (n + taken) % cols; return r === 0 ? 1 : 1 + (cols - r); };
