// A rebuild of a live site (LOCK_DESIGN=1) keeps its photos where the live site shows them.
// When a site is first built, its photos are moved after the content step: lib/photo-fit.mjs prefit (a sharper hero,
// the sharpest project photos in the large tiles) and the repair rounds' swaps. Those moves are saved only in
// sites/<project>/content.json. A rebuild makes the content again from the harvest and map (pipeline/map-apply.mjs),
// which undoes them, and build.mjs does not move photos for a live site (its design is final). ISHERA, 8 Dec 2026:
// the regression check rebuilt it with m015 (405 px) back in the row-wide project tile, shown 1,049 px wide.
// So after the content step, every photo place that also exists in the saved content takes the saved photo:
//   - a single photo (hero.image, a service's image...): the saved one, when both are photos of theirs;
//   - a photo list (featured.images, a gallery...): the saved list, when it still holds every photo the new list has
//     (a photo moved out of a section joins the end of a list: lib/photo-fit.mjs keepShown); otherwise place by place
//     (a repair swap put another photo of theirs in one place: ISHERA m015 -> m028).
// Places only the new content has (a section the current content code adds) keep the new photo. Text is never touched.

/** Changes `site` in place from `saved` (both content.json); returns the places that took the saved photo(s), or
 * { skipped } (nothing changed) when the saved content was made from another harvest. */
export function keepPlacement(site, saved) {
  if (!site || !saved) return [];
  // Only saved content that is the live site's: the same photos (id, file, size), the same pages and the same hero
  // text as the content made now. SN Space (8 Dec 2026): its content.json was from failed run 52 (hero "Sibani Mohanty
  // (Founder)", photo m001), not from run 55 that went live (hero photo m452), because pipeline/save-records.mjs dropped
  // the first changed file of a run (fixed); copying from it would have moved its photos.
  const was = new Map((saved.images || []).map(i => [i.id, `${i.src}|${i.w}x${i.h}`]));
  const other = (site.images || []).filter(i => was.get(i.id) !== `${i.src}|${i.w}x${i.h}`);
  if (other.length) return { skipped: `the saved content has other photos (${other.length} of ${site.images.length} differ, e.g. ${other[0].id})` };
  const pages = s => (s.pages || []).map(p => p.path).join(' ');
  if (pages(site) !== pages(saved)) return { skipped: `the saved content has other pages (${pages(saved)} / now ${pages(site)})` };
  if ((site.hero?.heading || '') !== (saved.hero?.heading || '')) return { skipped: `the saved content has another hero ("${saved.hero?.heading}" / now "${site.hero?.heading}")` };
  const ids = new Set((site.images || []).map(i => i.id));
  const isId = v => typeof v === 'string' && ids.has(v);
  const changed = [];
  const walk = (a, b, p) => {
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length && b.length && a.every(isId) && b.every(isId)) {
        if (a.every(id => b.includes(id))) {
          if (JSON.stringify(a) !== JSON.stringify(b)) { changed.push(`${p}: ${a.join(' ')} -> ${b.join(' ')}`); a.splice(0, a.length, ...b); }
          return;
        }
      }
      for (let k = 0; k < Math.min(a.length, b.length); k++) {
        if (isId(a[k]) && isId(b[k])) { if (a[k] !== b[k]) { changed.push(`${p}.${k}: ${a[k]} -> ${b[k]}`); a[k] = b[k]; } } else walk(a[k], b[k], `${p}.${k}`);
      }
      return;
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      for (const k of Object.keys(a)) {
        if (isId(a[k]) && isId(b[k])) { if (a[k] !== b[k]) { changed.push(`${p}.${k}: ${a[k]} -> ${b[k]}`); a[k] = b[k]; } } else walk(a[k], b[k], `${p}.${k}`);
      }
    }
  };
  for (const k of Object.keys(site)) if (k !== 'images') walk(site[k], saved[k], k);
  return changed;
}
