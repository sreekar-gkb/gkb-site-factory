// One photo once per page (run by pipeline/build.mjs after astro build). Sections pick their photos on their own
// (kit/src/lib/recipe.ts photoPool), so an About photo can be the first project tile too, and a gallery can list a
// photo under two groups. The check "photos shown well" fails on a photo shown twice outside banners and sliders;
// here the second showing is swapped for one of their work photos the page does not show yet (closest in shape, large
// enough; its lightbox link follows); a repeated gallery tile is left out instead.
// Banners (hero, page banner, closing call to action), sliders, logo walls, the menu and the footer may repeat a
// photo (the check skips them too).
// Usage: import { uniquePhotos } from './unique-photos.mjs'; uniquePhotos(distDir, site)  -> number of changes
import fs from 'node:fs';
import path from 'node:path';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const SKIP = /\bdata-(carousel|rail|gkb|menu)\b|data-slot="(logos|hero|pageHero|cta)"|class="[^"]*\b[\w-]*(marquee|ticker|phero|page-hero)/;
const attr = (tag, a) => (new RegExp(`\\s${a}="([^"]*)"`).exec(tag) || [])[1];
const setAttr = (tag, a, v) => new RegExp(`\\s${a}="[^"]*"`).test(tag) ? tag.replace(new RegExp(`(\\s${a}=")[^"]*"`), `$1${v}"`) : tag.replace(/^<(\w+)/, `<$1 ${a}="${v}"`);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** Every tag with its open ancestors (a small scanner: Astro writes well-formed HTML). */
function scan(html) {
  const tags = [], stack = [];
  const re = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  for (let m; (m = re.exec(html));) {
    if (!m[3]) continue;
    const name = m[3].toLowerCase();
    if (m[2]) { const k = stack.map(s => s.name).lastIndexOf(name); if (k >= 0) { stack[k].end = m.index + m[0].length; stack.length = k; } continue; }
    const t = { name, start: m.index, end: m.index + m[0].length, tagEnd: m.index + m[0].length, text: m[0], up: [...stack] };
    tags.push(t);
    if (!VOID.has(name) && !/\/>$/.test(m[0])) stack.push(t);
  }
  return tags;
}

/** Whether the photo link is one of several photo tiles in the same box (a grid or strip): one fewer leaves no hole. */
function tiles(tags, ctx, link) {
  const k = ctx.indexOf(link), parent = ctx[k - 1], box = parent?.name === 'li' ? ctx[k - 2] : parent;
  if (!box) return false;
  return tags.filter(t => t.name === 'a' && /\sdata-lightbox\b/.test(t.text) && t.up.includes(box)).length >= 3;
}

export function uniquePhotos(dist, site) {
  const byId = new Map(site.images.map(i => [i.id, i]));
  const bySrc = new Map(site.images.map(i => [i.src, i]));
  const logos = new Set(site.clients?.logos || []);
  // Swaps come from their work photos only (projects, gallery, services), never portraits or logos.
  const work = new Set([site.hero?.image, ...(site.featured?.images || []), ...(site.gallery?.groups || []).flatMap(g => g.images),
    ...(site.servicePages || []).flatMap(p => p.images || []), ...(site.services?.items || []).map(s => s.image)].filter(Boolean));
  for (const m of site.team?.members || []) work.delete(m.image);
  // Last resort for a swap: any photo of theirs but logos and team portraits (About and extra-page photos too).
  const team = new Set((site.team?.members || []).map(m => m.image));
  const any = new Set(site.images.map(i => i.id).filter(id => !logos.has(id) && !team.has(id) && id !== (typeof site.logo === 'string' ? site.logo : site.logo?.image)));
  const imgOf = tag => { const s = (attr(tag, 'src') || '').replace(/-(480|960)\.webp$/, '.webp'); return bySrc.get(s); };
  const srcset = i => { const sm = [480, 960].filter(w => i.w > w * 1.15); return sm.length ? [...sm.map(w => `${i.src.replace(/\.webp$/, `-${w}.webp`)} ${w}w`), `${i.src} ${i.w}w`].join(', ') : null; };
  let changes = 0;
  const pages = [];
  const walk = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.html')) pages.push(p); } };
  walk(dist);
  for (const file of pages) {
    let html = fs.readFileSync(file, 'utf8');
    const tags = scan(html);
    // Photo tiles (lightbox links), gallery tiles first, keep their photo: the showing elsewhere is the one swapped.
    const rank = t => t.up.some(a => a.text.includes(" data-filter-item=")) ? 2 : t.up.some(a => a.name === "a" && / data-lightbox[ >=]/.test(a.text)) ? 1 : 0;
    const imgs = tags.filter(t => t.name === 'img').map(t => ({ t, i: imgOf(t.text) })).filter(x => x.i)
      .sort((a, b) => rank(b.t) - rank(a.t));
    const onPage = new Set(imgs.map(x => x.i.id));
    const seen = new Set(), edits = [];
    for (const x of imgs) {
      const ctx = x.t.up;
      if (ctx.some(a => a.name === 'nav' || a.name === 'footer' || SKIP.test(a.text))) continue;
      if (!seen.has(x.i.id)) { seen.add(x.i.id); continue; }
      // A swap: their photo not on this page yet, not a logo, closest in shape, and not much smaller.
      const r = x.i.w / x.i.h, shape = c => Math.abs(Math.log(c.w / c.h / r));
      const cands = pool => site.images.filter(c => pool.has(c.id) && !onPage.has(c.id) && !logos.has(c.id) && c.w >= Math.min(x.i.w, 700) * 0.8)
        // At least as wide as the photo it replaces first (a smaller one would be stretched where this one fitted:
        // ISHERA, 7 Dec 2026, a 370 px photo in a 676 px frame), then the closest in shape.
        .sort((a, b) => (a.w < x.i.w) - (b.w < x.i.w) || shape(a) - shape(b));
      // A work photo close in shape first; then any shape (the kit shows a photo far from its frame's shape whole over
      // a blurred copy, lib/ui.ts); then any photo of theirs. Before 14 Dec 2026 only the first: with no photo close in
      // shape left, the repeat stayed and "photos shown well" failed every round (20 daily runs, 7-14 Dec 2026).
      const pick = cands(work).find(c => shape(c) < 0.5) || cands(work)[0] || cands(any)[0];
      const link = [...ctx].reverse().find(a => a.name === 'a' && /\sdata-lightbox\b/.test(a.text));
      const inGallery = ctx.some(a => /\sdata-filter-item=/.test(a.text));
      if (pick && !inGallery) {
        onPage.add(pick.id);
        let tag = setAttr(setAttr(setAttr(x.t.text, 'src', pick.src), 'width', pick.w), 'height', pick.h);
        tag = setAttr(tag, 'alt', esc(pick.alt));
        const ss = srcset(pick);
        tag = ss ? setAttr(tag, 'srcset', ss) : tag.replace(/\ssrcset="[^"]*"/, '').replace(/\ssizes="[^"]*"/, '');
        edits.push({ start: x.t.start, end: x.t.tagEnd, text: tag });
        if (link) edits.push({ start: link.start, end: link.tagEnd, text: setAttr(setAttr(setAttr(link.text, 'href', pick.src), 'data-w', pick.w), 'data-h', pick.h) });
      } else if (link && link.end > link.start && (inGallery || tiles(tags, ctx, link))) {
        // A gallery tile repeating a photo: leave it out (its list item too); a swap would file a photo under the wrong
        // group. Any other photo tile with no photo left to swap in goes too: the photo still shows where it first did.
        const li = ctx[ctx.indexOf(link) - 1];
        const whole = li && li.name === 'li' && ctx.indexOf(link) === ctx.length - 1 ? li : link;
        if (whole.end > whole.start) edits.push({ start: whole.start, end: whole.end, text: '' });
      } else continue;
      changes++;
    }
    if (!edits.length) continue;
    // Drop edits inside a removed tile, then apply from the end of the page backwards.
    const cuts = edits.filter(e => e.text === '');
    const keep = edits.filter(e => !cuts.some(c => c !== e && e.start >= c.start && e.end <= c.end));
    keep.sort((a, b) => b.start - a.start);
    let floor = Infinity;
    for (const e of keep) { if (e.end > floor) continue; html = html.slice(0, e.start) + e.text + html.slice(e.end); floor = e.start; }
    fs.writeFileSync(file, html);
  }
  return changes;
}
