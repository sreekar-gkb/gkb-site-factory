// Sharp photos where a layout shows them large. A section that shows a photo wider than the file is (ISHERA, run 40:
// a 770 px hero shown 1,690 px wide, a 405 px project photo across a 1,049 px span tile) fails "photos shown well".
// Changing the layout seldom helped (the next layout was just as wide), and the business nearly always has a sharper
// photo of its own: the fix is to put that photo there, and to keep the layout the design chose.
//   prefit(site, spec)                  before a build: hero, page banners and the large project tiles get photos big
//                                       enough for them (no check has to fail first)
//   swapStretched(site, spec, details)  after a failed check: every photo it names as stretched is swapped for one
//                                       of theirs that is large enough and close in shape
import { WIDE_HEROES, WIDE_HERO_MIN } from './layouts.mjs';

// Both change `site` (content.json) and `spec` (spec.pageImages) in place and return what they changed.

const BANNER = WIDE_HERO_MIN; // a full-screen banner (about 1,450-1,700 px on a desktop) needs a photo this wide
const TILE = 820;      // a large project tile (the first in "feature", the row-wide last tile in "grid"/"mosaic")
const MARGIN = 1.5;    // the check fails a photo blown up more than 1.75x: aim well inside that

const ratio = i => i.w / i.h;
const close = (a, b, k = 1.6) => Math.abs(Math.log(ratio(a) / ratio(b))) <= Math.log(k);
const landscape = i => ratio(i) >= 1.1 && ratio(i) <= 2.8;

/** Every photo id the content uses (not the images list itself, not client logos). */
// What the home page can show: its own sections and the team, About, stats and reviews content it may show below them
// when their site has no page for it (Sakae, run 87, 9 Dec 2026: the intro took a team portrait shown on the home page).
const homeContent = site => ({ images: site.images, hero: site.hero, intro: site.intro, featured: site.featured, services: site.services,
  highlights: site.highlights, clients: site.clients, team: site.team, aboutPage: site.aboutPage, stats: site.stats, testimonials: site.testimonials });
export function usedIds(site) {
  const ids = new Set((site.images || []).map(i => i.id)), out = new Set(), logos = new Set(site.clients?.logos || []);
  const walk = (o, top) => {
    if (typeof o === 'string') { if (ids.has(o) && !logos.has(o)) out.add(o); return; }
    if (o && typeof o === 'object') for (const k of Object.keys(o)) if (!(top && (k === 'images' || k === 'logo'))) walk(o[k], false);
  };
  walk(site, true);
  return out;
}

function pool(site) {
  const logos = new Set(site.clients?.logos || []);
  const logo = typeof site.logo === 'string' ? site.logo : site.logo?.image || site.logo?.id;
  return (site.images || []).filter(i => i.w && i.h && !logos.has(i.id) && i.id !== logo);
}

/** The best of `cands` for a frame that needs `need` px and the shape of `like` (or any landscape banner shape). */
function best(cands, need, like) {
  return cands.filter(i => i.w >= need && (like ? close(i, like) : landscape(i)))
    .sort((a, b) => (like ? Math.abs(Math.log(ratio(a) / ratio(like))) - Math.abs(Math.log(ratio(b) / ratio(like))) : 0) || b.w - a.w)[0];
}

/** Replace id `from` with `to` everywhere inside `node` (arrays and objects, not the images list). */
function replaceIn(node, from, to) {
  let n = 0;
  if (Array.isArray(node)) { for (let k = 0; k < node.length; k++) { if (node[k] === from) { node[k] = to; n++; } else n += replaceIn(node[k], from, to); } }
  else if (node && typeof node === 'object') for (const k of Object.keys(node)) { if (node[k] === from) { node[k] = to; n++; } else n += replaceIn(node[k], from, to); }
  return n;
}

/** The first photo list (an array) in `node` holding `id`, skipping the objects in `skip`. */
function listWith(node, id, skip) {
  if (!node || typeof node !== 'object' || skip.has(node)) return null;
  if (Array.isArray(node) && node.includes(id)) return node;
  for (const k of Object.keys(node)) { const l = listWith(node[k], id, skip); if (l) return l; }
  return null;
}

/**
 * Every photo of theirs must still appear somewhere ("all photos appear" check): a photo swapped out of a section
 * that is now shown nowhere joins the end of the photo list its replacement came from (a gallery tile, shown small).
 * ISHERA, run 47: m009 left the services for m028 and, shown nowhere, failed the check on every later round. Not in
 * the replacement's own place: that is often a page's first photo, its banner, where the small photo would be
 * stretched again.
 */
function keepShown(site, out, inn, skip) {
  if (usedIds(site).has(out)) return '';
  const top = Object.fromEntries(Object.entries(site).filter(([k]) => k !== 'images'));
  const list = listWith(top, inn, skip);
  if (!list) return '';
  list.push(out);
  return `; ${out} joins the end of ${inn}'s photo list`;
}

/** Before a build: banners and large project tiles get photos large enough for them. */
export function prefit(site, spec) {
  const changed = [], all = pool(site), byId = new Map(all.map(i => [i.id, i]));
  const sharp = (id, need) => (byId.get(id)?.w || 0) >= need;
  // A full-screen hero (a banner may repeat a photo the page shows elsewhere). Heroes that show the photo beside the
  // text or in a frame keep the photo the design chose.
  if (site.hero?.image && WIDE_HEROES.has(spec?.recipe?.hero) && !sharp(site.hero.image, BANNER)) {
    const pick = best(all.filter(i => i.id !== site.hero.image), BANNER);
    if (pick) { const was = site.hero.image; site.hero.image = pick.id; changed.push(`hero ${was} (${byId.get(was)?.w || '?'} px) -> ${pick.id} (${pick.w} px)${keepShown(site, was, pick.id, new Set([site.hero]))}`); }
  }
  for (const [page, id] of Object.entries(spec?.pageImages || {})) {
    if (sharp(id, BANNER)) continue;
    const pick = best(all.filter(i => i.id !== id), BANNER);
    if (pick) { changed.push(`${page} banner ${id} -> ${pick.id} (${pick.w} px)`); spec.pageImages[page] = pick.id; }
  }
  // Project photos: the sharpest first (the large tile of "feature" and "columns"), the next sharpest last (the
  // tile that widens to fill the last row of "grid" and "mosaic"). Only when those places hold a small photo.
  const f = site.featured?.images;
  if (f?.length > 2) {
    const ranked = [...f].sort((a, b) => (byId.get(b)?.w || 0) - (byId.get(a)?.w || 0));
    const swapTo = (pos, id) => { const k = f.indexOf(id); if (k >= 0 && k !== pos) [f[pos], f[k]] = [f[k], f[pos]]; };
    if (!sharp(f[0], TILE) && sharp(ranked[0], TILE)) { changed.push(`first project tile ${f[0]} -> ${ranked[0]}`); swapTo(0, ranked[0]); }
    const last = f.length - 1, next = ranked.find(id => id !== f[0]);
    if (!sharp(f[last], TILE) && next && sharp(next, TILE)) { changed.push(`last project tile ${f[last]} -> ${next}`); swapTo(last, next); }
  }
  return changed;
}

/**
 * After "photos shown well" failed: details like "desktop /: stretched or blurry: hero: m030.webp 770px shown 1687px
 * wide, projects: m015.webp 405px shown 1049px wide | desktop /about: ...". Returns { changed, slots } where slots are
 * the sections that got a sharper photo (the caller need not change their layout).
 */
export function swapStretched(site, spec, details) {
  const changed = [], slots = new Set(), all = pool(site), byId = new Map(all.map(i => [i.id, i]));
  // Per section: how many stretched photos the check named, and how many of them got a sharper photo. A section is
  // done only when every one did: one gallery page's banner swapped used to count "pageHero" as fixed, so the other
  // pages' 637 px banners kept their full-width layout for two more rounds (Perfect Spaces, run 148, 14 Dec 2026).
  const tries = {}, hits = {}, hit = s => { slots.add(s); hits[s] = (hits[s] || 0) + 1; };
  // A photo traded once this round, or itself shown blurry, is not traded again: two small project photos each took
  // the one sharp photo's place in turn, so it went back where it came from, three rounds running (Roiretni, run 69).
  const traded = new Set(String(details).match(/[\w-]+(?=\.\w+ \d+px shown)/g) || []);
  // Every frame each section showed a cropped photo in, on every device: a section's frame often differs between
  // phone and desktop (172x160 vs 927x245), and a photo fitted to one was cropped on the other (8 Dec 2026, run 63:
  // the services and about photos were swapped every round). A replacement must suit all of them.
  const framesOf = {};
  for (const m of String(details).matchAll(/(\w+): [\w-]+\.\w+ \(\d+x\d+ in a (\d+)x(\d+) frame\)/g)) (framesOf[m[1]] ||= []).push({ w: +m[2], h: +m[3] });
  for (const part of String(details).split(' | ')) {
    const page = (/^\w+ (\/\S*):/.exec(part) || [])[1] || '/';
    for (const m of part.matchAll(/(\w+): ([\w-]+)\.\w+ (\d+)px shown (\d+)px wide/g)) {
      const [, slot, id, , shownW] = m, need = Math.ceil(+shownW / MARGIN), cur = byId.get(id);
      // Photos already on that page: the home page's own sections; for other pages (not known here) every photo used.
      const used = page === '/' ? usedIds(homeContent(site)) : usedIds(site);
      if (!cur || cur.w >= need) continue;
      tries[slot] = (tries[slot] || 0) + 1;
      // The call-to-action band already takes the widest suitable photo the site has (ctaPhoto, kit/src/lib/recipe.ts):
      // renaming photos cannot make it sharper, so nothing changes here and the caller moves it to a smaller layout.
      // SN Space (run 53): three rounds swapped one 540 px CTA photo for another.
      if (slot === 'cta') continue;
      // 1. Projects (and the about photos): a sharper photo already in the same list trades places with it.
      const list = slot === 'projects' ? site.featured?.images : slot === 'about' ? site.aboutPage?.images : null;
      if (list?.includes(id)) {
        const pick = best(list.filter(x => x !== id && !traded.has(x)).map(x => byId.get(x)).filter(Boolean), need, cur);
        if (pick) { traded.add(pick.id); const a = list.indexOf(id), b = list.indexOf(pick.id); [list[a], list[b]] = [list[b], list[a]]; changed.push(`${slot}: ${id} and ${pick.id} (${pick.w} px) trade places`); hit(slot); continue; }
      }
      // 2. Banners may show any of their photos (the check lets a banner repeat one); other sections take one the
      //    site does not show yet, so no photo appears twice.
      const banner = slot === 'hero' || slot === 'pageHero' || slot === 'cta';
      const pick = best(all.filter(i => i.id !== id && (banner || !used.has(i.id))), need, banner ? null : cur) || (banner ? best(all.filter(i => i.id !== id), need, cur) : null);
      if (!pick) continue;
      let skip = new Set();
      if (slot === 'hero' && site.hero?.image === id) { site.hero.image = pick.id; skip = new Set([site.hero]); }
      else if (slot === 'pageHero') {
        const pg = (site.pages || []).find(p => p.path === page);
        const kind = pg?.kind || page.replace(/^\//, '');
        // Where this page's banner really comes from (kit/src/pages/[...route].astro): a service page shows its first
        // photo, a gallery page its first group's first photo, a project or other page its own banner photo (else its
        // first photo); only the remaining pages use spec.pageImages. Before 7 Dec 2026 every banner fix went to
        // spec.pageImages, which those pages never read: SN Space (run 48) "fixed" the same three banners every round.
        const svc = kind === 'service' ? site.servicePages?.find(s => s.slug === pg?.ref) : null;
        const gal = kind === 'gallery' && pg?.ref ? site.gallery?.groups[+String(pg.ref).split(',')[0]] : null;
        const extra = kind === 'page' || kind === 'faq' ? site.extraPages?.find(x => x.id === pg?.ref) : null;
        const own = svc?.images || gal?.images;
        if (own) {
          // A sharper photo of the page's own comes first (it trades places); none: nothing changes here, and the
          // caller moves the banner to a layout that shows it smaller.
          const p2 = own[0] === id && (best(own.filter(x => x !== id).map(x => byId.get(x)).filter(Boolean), need) || best(own.filter(x => x !== id).map(x => byId.get(x)).filter(Boolean), need, cur));
          if (!p2) continue;
          const k = own.indexOf(p2.id); [own[0], own[k]] = [own[k], own[0]];
          changed.push(`pageHero on ${page}: its own ${p2.id} (${p2.w} px) comes first, before ${id} (${cur.w} px)`); hit(slot);
          continue;
        }
        if (extra) {
          // Its own banner photo (a banner may repeat a photo the page shows); its photos below stay as they are.
          // Every page with that same banner photo at once: the check's report names a few pages only, so 30 blog posts
          // sharing one 200 px banner took more rounds than there are (Elaan, run 72, 8 Dec 2026).
          const same = (site.extraPages || []).filter(x => x.image === id);
          for (const x of same.length ? same : [extra]) x.image = pick.id;
          changed.push(`pageHero on ${page}${same.length > 1 ? ` and ${same.length - 1} more pages` : ''}: ${id} (${cur.w} px, shown ${shownW} px) -> ${pick.id} (${pick.w} px)`); hit(slot);
          continue;
        }
        spec.pageImages = { ...(spec.pageImages || {}) };
        const keys = Object.keys(spec.pageImages).filter(k => spec.pageImages[k] === id);
        if (keys.length) keys.forEach(k => { spec.pageImages[k] = pick.id; }); else spec.pageImages[kind] = pick.id;
      } else {
        const root = slot === 'projects' ? site.featured : slot === 'about' ? { a: site.intro, b: site.aboutPage } : slot === 'services' ? site.services : site;
        const copy = site.images; if (root === site) site.images = undefined;
        const n = replaceIn(root, id, pick.id);
        if (root === site) site.images = copy;
        if (!n) continue;
        skip = root === site ? new Set() : new Set(Object.values(root === site.featured || root === site.services ? { r: root } : root).filter(Boolean));
      }
      const kept = keepShown(site, id, pick.id, skip);
      changed.push(`${slot}${page !== '/' ? ` on ${page}` : ''}: ${id} (${cur.w} px, shown ${shownW} px) -> ${pick.id} (${pick.w} px)${kept}`);
      hit(slot);
    }
    // Cropped too hard ("services: m005.webp (358x269 in a 358x480 frame)"): a photo of theirs shaped like the frame
    // and large enough for it takes that place, and the layout stays. SN Space (run 48): one service, so no other
    // services layout fit, and a landscape photo in a 4:5 card failed every round.
    for (const m of part.matchAll(/(\w+): ([\w-]+)\.\w+ \((\d+)x(\d+) in a (\d+)x(\d+) frame\)/g)) {
      const [, slot, id, , , fw, fh] = m, cur = byId.get(id);
      const root = slot === 'projects' ? site.featured : slot === 'about' ? { a: site.intro, b: site.aboutPage } : slot === 'services' ? site.services : null;
      if (!cur || !root || slots.has(slot)) continue;
      const frame = { w: +fw, h: +fh }, need = Math.ceil(+fw / MARGIN);
      if (close(cur, frame, 1.25)) continue; // already close in shape: the crop is the variant's, not the photo's
      const used = page === '/' ? usedIds(homeContent(site)) : usedIds(site);
      const pick = best(all.filter(i => i.id !== id && !used.has(i.id)), need, frame);
      if (!pick || !(framesOf[slot] || [frame]).every(fr => close(pick, fr, 1.25))) continue;
      if (!replaceIn(root, id, pick.id)) continue;
      const kept = keepShown(site, id, pick.id, new Set(Object.values(root === site.featured || root === site.services ? { r: root } : root).filter(Boolean)));
      changed.push(`${slot}${page !== '/' ? ` on ${page}` : ''}: ${id} (${cur.w}x${cur.h}, cropped in a ${fw}x${fh} frame) -> ${pick.id} (${pick.w}x${pick.h})${kept}`);
      slots.add(slot);
    }
  }
  return { changed, slots: [...slots].filter(s => (hits[s] || 0) >= (tries[s] || 0)) };
}
