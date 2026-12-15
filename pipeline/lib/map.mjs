// Content map -> the kit's site.json. A map says WHERE each section's text and photos are in the harvest
// (out/build/site/site.json); this code copies the exact text, so nothing can be invented.
//   text pointer   [pagePath, blockIndex]            a paragraph or heading
//                  [pagePath, blockIndex, itemIndex] one item of a list block
//   photo          "m012", or a photo-group pointer [pagePath, blockIndex] (expands to all its ids)
//   plain string   used as is: only short UI labels, or verbatim text the harvest truncated
// Used by pipeline/map-apply.mjs (reviewed fixture maps) and pipeline/content-ai.mjs (maps written by a model).
// applyMap() throws a readable Error on any bad pointer, and reports which harvested text it did not use.
import { capMenu } from './menu-cap.mjs';

/** Numbered harvest, as shown to people and models: "=== /about" then "3 p Our story ..." per block. */
export function blocksText(H, { maxText = Infinity } = {}) {
  const out = [];
  const short = s => (s.length > maxText ? s.slice(0, maxText) + '…' : s);
  const meta = new Map(H.images.map(i => [i.id, `${i.w}x${i.h}`]));
  for (const p of H.pages) {
    out.push(`\n=== ${p.path}`);
    p.blocks.forEach((b, i) => out.push(`${i} ${b.t} ${b.t === 'img' ? b.ids.map(id => `${id}(${meta.get(id) || '?'})`).join(',')
      : b.t === 'list' ? b.items.map((x, k) => `[${k}] ${short(x)}`).join(' | ') : short(b.text)}`));
  }
  return out.join('\n');
}

/** An address has a number (plot, PIN code) or several comma-separated parts, and is not a call to action. */
export const looksLikeAddress = a => !!a && a.length >= 15 && (/\d/.test(a) || (a.match(/,/g) || []).length >= 2) && !/^(call|give us|contact|get in touch|reach us|write to us)/i.test(a.trim());

/** Repairs format slips free models often make, so only real content mistakes go back to them:
 *  "/page,3" written as text -> ["/page", 3]; services.items given as one list pointer -> one item per list entry;
 *  items given as bare pointers -> { title: pointer }. */
export function normalizeMap(H, M0) {
  const M = JSON.parse(JSON.stringify(M0));
  const PTR = /^\s*(\/[^,\s]*)\s*,\s*(\d+)\s*(?:,\s*(\d+)\s*)?$/;
  const walk = v => {
    if (typeof v === 'string') { const m = v.match(PTR); return m ? [m[1], +m[2], ...(m[3] != null ? [+m[3]] : [])] : v; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = walk(v[k]); }
    return v;
  };
  walk(M);
  const isPtr = x => Array.isArray(x) && typeof x[0] === 'string' && Number.isInteger(x[1]);
  // pages: {"/faq": "faq"} is the format; models also send [["/faq", "faq"]], [{"path": "/faq", "kind": "faq"}] or
  // their own words for a template ("questions", "generic", "portfolio").
  if (M.pages) {
    const SYN = { questions: 'faq', 'q&a': 'faq', faqs: 'faq', generic: 'page', other: 'page', text: 'page', portfolio: 'gallery', projects: 'gallery', work: 'gallery', 'about us': 'about', 'contact us': 'contact', service: 'services' };
    const list = Array.isArray(M.pages) ? M.pages.map(x => (Array.isArray(x) ? [x[0], x[1]] : [x?.path, x?.kind ?? x?.template])) : Object.entries(M.pages);
    M.pages = Object.fromEntries(list.filter(([p, k]) => typeof p === 'string' && typeof k === 'string')
      .map(([p, k]) => { const kk = k.trim().toLowerCase(); return ['/' + p.trim().replace(/^\/+|\/+$/g, ''), SYN[kk] || kk]; }).map(([p, k]) => [p === '/' ? '/' : p, k]));
  }
  const listAt = p => { const b = H.pages.find(x => x.path === p[0])?.blocks[p[1]]; return b?.t === 'list' ? b : null; };
  // A page named as their gallery ({"pages": {"/projects": "gallery"}}) with no gallery section: its own photo groups
  // become the gallery (each under the heading above it), and those photos are their work even if the photo step
  // called them decorative (IDesign: its four project photos were marked decorative, leaving /projects empty).
  if (M.pages && !M.gallery) for (const [path, kind] of Object.entries(M.pages)) {
    const pg = kind === 'gallery' && H.pages.find(p => p.path === path); if (!pg) continue;
    const groups = [];
    pg.blocks.forEach((b, i) => {
      if (b.t !== 'img' || (i === 0 && b.ids.length === 1)) return; // a single opening photo is the page banner
      const h = pg.blocks.slice(0, i).map((x, k) => [x, k]).filter(([x]) => x.t === 'h').pop();
      groups.push({ title: h ? [path, h[1]] : (pg.title || 'Projects'), images: [[path, i]] });
      if (M.decorative) M.decorative = M.decorative.filter(id => !b.ids.includes(id));
    });
    if (groups.length) { M.gallery = { groups }; break; }
  }
  for (const key of ['services', 'highlights']) {
    const sec = M[key];
    if (!sec) continue;
    if (isPtr(sec.items) && listAt(sec.items)) sec.items = listAt(sec.items).items.map((_, k) => ({ title: [sec.items[0], sec.items[1], k] }));
    if (Array.isArray(sec.items)) sec.items = sec.items.flatMap(it => {
      if (isPtr(it)) { const l = it.length === 2 && listAt(it); return l ? l.items.map((_, k) => ({ title: [it[0], it[1], k] })) : [{ title: it }]; }
      if (it && isPtr(it.title) && it.title.length === 2 && listAt(it.title)) { const l = listAt(it.title); return l.items.map((_, k) => ({ ...it, title: [it.title[0], it.title[1], k] })); }
      return [it];
    });
  }
  return M;
}

export function applyMap(H, T, M0) {
  const M = normalizeMap(H, M0);
  const touched = new Set();
  // Every problem is collected and reported together, so a model can fix all of them in one round.
  const errors = [];
  const must = (key, f, fallback) => { try { return f(); } catch (e) { errors.push(`${key}: ${e.message}`); return fallback; } };
  const page = path => { const p = H.pages.find(x => x.path === path); if (!p) throw new Error(`no harvested page "${path}" (pages: ${H.pages.map(x => x.path).join(', ')})`); return p; };
  const block = (path, i) => { const b = page(path).blocks[i]; if (!b) throw new Error(`no block ${path}#${i} (that page has ${page(path).blocks.length} blocks)`); touched.add(`${path}#${i}`); return b; };
  // Their button words glued to a line by the harvest ("INTERIOR ARCHITECTURE FURNITURE Read More") are not their text.
  const fix = s => s.replace(/^[»›>\s]+/, '').replace(/\s*\.{2,}$/, '').replace(/([a-z])\.([A-Z])/g, '$1. $2').replace(/\s+/g, ' ').trim()
    .replace(/\s+(read more|view more|learn more|know more|explore more|click here)\s*[.»›>]*$/i, '').trim();
  const tx = ptr => {
    if (!ptr) return '';
    if (typeof ptr === 'string') return ptr;
    if (!Array.isArray(ptr) || typeof ptr[0] !== 'string') throw new Error(`text pointer must be [page, block] or a string, got ${JSON.stringify(ptr)}`);
    const b = block(ptr[0], ptr[1]);
    if (b.t === 'img') throw new Error(`${JSON.stringify(ptr)} is a photo group, not text`);
    if (b.t === 'list') { if (ptr[2] == null) throw new Error(`${JSON.stringify(ptr)} is a list: add an item index`); if (b.items[ptr[2]] == null) throw new Error(`${JSON.stringify(ptr)}: list has ${b.items.length} items`); return fix(b.items[ptr[2]]); }
    return fix(b.text);
  };
  const items = ptr => { const b = block(ptr[0], ptr[1]); if (b.t !== 'list') throw new Error(`${JSON.stringify(ptr)} is not a list`); return b.items.map(fix); };
  // Very long paragraphs (several run into one on the original) are split at sentence ends into chunks of
  // ~350-500 characters. Words are never changed.
  const split = s => {
    if (s.length < 600) return [s];
    const sentences = s.match(/[^.!?]+[.!?]+(\s|$)/g) || [s]; const out = []; let cur = '';
    for (const x of sentences) { if (cur.length > 350 && cur.length + x.length > 500) { out.push(cur.trim()); cur = ''; } cur += x; }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  const paras = ptrs => (ptrs || []).map(tx).filter(Boolean).flatMap(split);
  const imgs = (path, i) => { const b = block(path, i); if (b.t !== 'img') throw new Error(`${path}#${i} is not a photo group`); return b.ids; };
  const used = new Set();
  const ok = id => { if (!H.images.some(i => i.id === id)) throw new Error(`unknown photo "${id}"`); used.add(id); return id; };
  const decorative = new Set(M.decorative || []);
  const photos = list => (list || []).flatMap(x => (typeof x === 'string' ? [x] : imgs(x[0], x[1]))).filter(id => !decorative.has(id)).map(ok);
  const SMALL = new Set(['and', 'or', 'of', 'the', 'in', 'on', 'for', 'to', 'by', 'with', 'at']);
  // Headings written in capitals ("MODULAR KITCHEN") read better in title case; words stay the same.
  const title = s => s === s.toUpperCase() && /[A-Z]{3}/.test(s)
    ? s.toLowerCase().replace(/[a-z][a-z'’]*/g, (w, k) => (k > 0 && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)))
        .replace(/\b(Tv|Ltd|Mep|Coa|Leed|Bpo|Acp|Nsic|Gi|Upvc|Wpc|Pvc|Mdf|Hdf|Led)\b/gi, m => m.toUpperCase()).replace(/\bLTD\b/g, 'Ltd')
    : s;
  const fmtPhone = p => { const d = p.replace(/\D/g, '').replace(/^0/, ''); const m = d.match(/^(?:91)?([6-9]\d{4})(\d{5})$/); return m ? `+91 ${m[1]} ${m[2]}` : p.trim(); };
  const slugify = s => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const opt = (key, f) => { if (!M[key]) return undefined; try { return f(M[key]); } catch (e) { errors.push(`${key}: ${e.message}`); return undefined; } };
  const at = (base, x) => (Array.isArray(x) ? x : [base, x]); // old maps give bare block numbers on a fixed page
  if (!M.hero?.heading || !M.hero?.image) errors.push('hero: heading and image are required');
  if (!M.services?.items?.length) errors.push('services: items is required (at least one service, e.g. {"title": ["/page", block, item]})');
  const fallbackImg = H.images[0]?.id;

  // Contact facts are pinned to the harvest: a model-supplied literal (name, phone, email, city, address)
  // that does not appear in their own pages is dropped and reported, never shipped — verify checks links
  // against this same content.json, so an invented fact would otherwise pass every check (15 Dec 2026 audit).
  const pinned = []; // dropped literals, reported to the caller as feedback — never thrown (a salvage map must stay usable)
  const harvestRaw = H.pages.flatMap(p => p.blocks.flatMap(b => (b.t === 'list' ? b.items : b.t === 'img' ? [] : [b.text || '']))).join(' ');
  const harvestNorm = harvestRaw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const harvestDigits = harvestRaw.replace(/\D/g, '');
  const inHarvest = s => { const n = normTxtOf(s); return !!n && harvestNorm.includes(n); };
  const normTxtOf = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const phoneKept = p => { const d = String(p).replace(/\D/g, '').slice(-10); return d.length === 10 && ((H.business.phones || []).some(h => h.replace(/\D/g, '').slice(-10) === d) || harvestDigits.includes(d)); };
  const emailKept = e => { const v = String(e || '').trim().toLowerCase(); return !!v && ((H.business.emails || []).includes(v) || harvestRaw.toLowerCase().includes(v)); };

  const site = {
    business: must('business', () => ({
      ...H.business, ...(M.business || {}),
      name: (() => { const n = (M.business?.name || '').replace(/\s+/g, ' ').trim(); if (n && (inHarvest(n) || normTxtOf(n) === normTxtOf(H.business.name))) return n; if (n) pinned.push(`business.name "${n}" is not in their harvest: kept "${H.business.name}"`); return H.business.name; })(),
      website: T.website.replace(/Default\/Pages\/default\.aspx$/i, ''),
      city: (() => { const c = M.business?.city || ''; if (c && inHarvest(c)) return c.trim(); if (c) pinned.push(`business.city "${c}" is not in their harvest: kept "${H.business.city || ''}"`); return H.business.city || ''; })(),
      phones: (() => { const kept = []; for (const p of (M.business?.phones ?? H.business.phones)) { if (phoneKept(p)) kept.push(fmtPhone(p)); else pinned.push(`business.phones "${p}" is not in their harvest: dropped`); } return kept.length ? kept : H.business.phones.map(fmtPhone); })(),
      emails: (() => { const kept = []; for (const e of (M.business?.emails ?? H.business.emails)) { if (emailKept(e)) kept.push(String(e).trim().toLowerCase()); else pinned.push(`business.emails "${e}" is not in their harvest: dropped`); } return kept.length ? kept : H.business.emails; })(),
      whatsapp: H.business.whatsapp || '',
      hours: H.business.hours || '',
      geo: H.business.geo,
      address: (() => { const a = M.business?.address ? tx(M.business.address) : ''; return looksLikeAddress(a) && inHarvest(a) ? a : H.business.address; })(),
      // Their own map embed: kept only when it is a Google Maps URL (the kit shows it as is).
      map: /^https:\/\/(www\.|maps\.)?google\.[a-z.]+\/maps/.test(H.business.map || '') ? H.business.map : '',
      socials: Object.fromEntries(Object.entries(H.business.socials).filter(([, u]) => { try { return new URL(u).pathname.replace(/\/$/, '').length > 1; } catch { return false; } })),
      description: tx(M.description ?? M.hero?.sub),
    }), { ...H.business }),
    logo: H.logo,
    hero: must('hero', () => ({ heading: tx(M.hero.heading), sub: tx(M.hero.sub), image: ok(M.hero.image), ctas: M.hero.ctas || [] }), { heading: H.business.name, sub: '', image: fallbackImg, ctas: [] }),
    intro: opt('intro', m => ({ eyebrow: m.eyebrow || 'About', heading: title(tx(m.heading)), paragraphs: paras(m.paragraphs), image: ok(m.image), link: m.link || '' })),
    services: must('services', () => ({ heading: title(tx(M.services.heading)) || 'Services', items: M.services.items.map(s => ({ title: title(tx(s.title)), text: tx(s.text), image: s.image ? ok(s.image) : undefined, icon: s.icon })) }), { heading: 'Services', items: [] }),
    highlights: opt('highlights', m => ({ heading: title(tx(m.heading)), items: m.items.map(h => ({ title: title(tx(h.title)), text: tx(h.text), icon: h.icon })) })),
    featured: opt('featured', m => ({ heading: title(tx(m.heading)) || 'Projects', images: photos(m.images) })),
    stats: opt('stats', m => ({ image: m.image ? ok(m.image) : undefined, items: m.items.map(([value, label]) => ({ value: String(value), label: tx(label) })) })),
    testimonials: opt('testimonials', m => ({ heading: tx(m.heading), intro: tx(m.intro),
      items: m.items.map(([q, n, r]) => ({ quote: tx(at('/', q)), name: tx(at('/', n)), role: r == null ? '' : tx(at('/', r)) })) })),
    aboutPage: opt('aboutPage', m => ({
      heading: title(tx(m.heading)) || 'About Us', intro: paras(m.intro),
      sections: (m.sections || []).map(s => ({ heading: title(tx(s.heading)), paragraphs: paras(s.paragraphs) })),
      images: photos(m.images), closing: m.closing ? { heading: title(tx(m.closing.heading)), paragraphs: paras(m.closing.paragraphs) } : undefined,
    })),
    products: opt('products', m => ({ heading: tx(m.heading), intro: (m.intro || []).map(tx),
      groups: m.groups.map(g => ({ title: title(tx(g.title)), paragraphs: (g.paragraphs || []).map(tx), images: photos(g.images) })) })),
    serviceDetails: opt('serviceDetails', d => {
      const P = '/services';
      const titles = []; for (let i = d.tabTitles[0]; i <= d.tabTitles[1]; i++) titles.push(tx([P, i]));
      const ps = []; for (let i = d.tabParagraphs[0]; i <= d.tabParagraphs[1]; i++) ps.push(tx([P, i]));
      if (ps.length !== titles.length * d.perTab) throw new Error(`services: ${titles.length} tabs but ${ps.length} paragraphs`);
      return { intro: d.intro.map(tx), tabs: titles.map((t, k) => ({ title: t, paragraphs: ps.slice(k * d.perTab, (k + 1) * d.perTab), image: ok(d.images[k]) })) };
    }),
    servicePages: opt('servicePages', list => list.map(s => { const t = title(tx(s.title)); const ps = paras(s.paragraphs); return { slug: s.slug ?? slugify(t), title: t, paragraphs: ps, list: s.list ? items(s.list) : [], images: photos(s.images) }; })),
    process: opt('process', m => ({ heading: title(tx(m.heading)) || 'Our Process', intro: tx(m.intro), steps: m.steps.map(([t, x]) => ({ title: title(tx(t)), text: tx(x) })) })),
    clients: opt('clients', m => ({ heading: title(tx(m.heading)) || 'Clients', intro: tx(m.intro), names: (m.names || []).flatMap(items), logos: photos(m.logos) })),
    team: opt('team', m => ({ heading: title(tx(m.heading)) || 'Our Team', members: m.members.map(p => ({ name: title(tx(p.name)), role: title(tx(p.role)), paragraphs: paras(p.paragraphs), image: p.image ? ok(p.image) : undefined })) })),
    news: opt('news', m => ({ heading: title(tx(m.heading)) || 'News', items: m.items.map(([t, im]) => ({ title: tx(t), image: ok(im) })) })),
    careers: opt('careers', m => {
      const out = []; let cur = null;
      page(m.page).blocks.forEach((b, i) => {
        touched.add(`${m.page}#${i}`);
        if (b.t === 'h') { cur = { heading: title(fix(b.text)), paragraphs: [], list: [] }; out.push(cur); return; }
        if (!cur) return;
        if (b.t === 'list') { cur.list.push(...b.items.map(fix)); return; }
        if (b.t !== 'p') return;
        if (/•/.test(b.text)) cur.list.push(...b.text.split('•').map(s => s.trim()).filter(Boolean));
        else cur.paragraphs.push(...split(fix(b.text)));
      });
      return { sections: out.filter(s => s.paragraphs.length || s.list.length) };
    }),
    gallery: opt('gallery', m => ({ groups: m.groups.map(g => {
      let t = Array.isArray(g) ? [g[0], g[1]] : g.title, im = Array.isArray(g) ? (g[2] != null ? [[g[0], g[2]]] : []) : (g.images || []);
      // Common slip (models repeat it after being told): [page, photoGroup] with no title, or a title pointing at
      // photos. The photos are used, and the page's own first heading (else its name) becomes the title.
      if (Array.isArray(t) && typeof t[0] === 'string' && page(t[0]).blocks[t[1]]?.t === 'img') {
        if (!im.some(p => Array.isArray(p) && p[0] === t[0] && p[1] === t[1])) im = [t, ...im];
        const blocks = page(t[0]).blocks, h = blocks.findIndex(b => b.t === 'h');
        t = h >= 0 ? [t[0], h] : (t[0].split('/').filter(Boolean).pop() || 'Projects').replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      }
      return { title: title(tx(t)), images: photos(im) };
    }).filter(g => g.images.length) })),
    blog: opt('blog', m => ({ intro: (m.intro || []).map(tx), posts: m.posts.map(([im, t, x]) => ({ image: Array.isArray(im) ? ok(imgs(im[0], im[1])[0]) : typeof im === 'string' ? ok(im) : ok(imgs('/blog', im)[0]), title: tx(at('/blog', t)), text: tx(at('/blog', x)) })) })),
    video: opt('video', m => ({ title: tx(m.title), youtube: m.youtube })),
    // The intro must be a sentence: a field label from their contact page ("Address", "Phone", "Get in touch")
    // showed as a lone word in the contact band (Home Swarga); such labels are dropped.
    contact: opt('contact', m => { const intro = tx(m.intro); return { heading: title(tx(m.heading)) || 'Contact Us', intro: /^(address|phone|e-?mail|mobile|call|location|contact( us| info| details)?|get in touch|reach us|write to us|office|timings?|hours)[:.]?$/i.test(intro.trim()) || intro.trim().split(/\s+/).length < 4 ? '' : intro }; }),
    labels: M.labels || {},
    footer: { about: tx(M.footer?.about) || '', services: (M.footer?.services || []).map(s => title(tx(s))) },
    images: [],
  };
  const dropped = [];
  // Hero heading: a generic page title ("About Us") or a long sentence is replaced from their own words:
  // the first sentence of that text (or of the sub-line) when it is short, otherwise their business name.
  {
    const GENERIC = /^(about(\s+us)?|home|welcome|services|our services|contact(\s+us)?|gallery|portfolio|projects|our projects|who we are)\.?$/i;
    const h = site.hero.heading || '';
    // Long is fine for a one-line tagline; a paragraph (two sentences, or 110+ characters) is not.
    const paragraph = h.length > 110 || (h.length > 70 && /[.!?]\s+\S/.test(h));
    if (GENERIC.test(h.trim()) || paragraph) {
      const firstOf = s => (s.match(/^.{8,70}?[.!?](?=\s|$)/) || [])[0];
      const fromH = paragraph ? firstOf(h) : null, fromSub = firstOf(site.hero.sub || '');
      const pickText = fromH || fromSub;
      if (pickText && !GENERIC.test(pickText.replace(/[.!?]$/, ''))) {
        const rest = (fromH ? h : site.hero.sub).slice(pickText.length).trim();
        site.hero.heading = pickText.replace(/\.$/, '');
        site.hero.sub = rest || (fromH ? site.hero.sub : '');
      } else site.hero.heading = site.business.name;
      dropped.push(`hero.heading "${h.slice(0, 40)}" replaced by "${site.hero.heading}"`);
    }
  }
  // Hero sub-line: a paragraph there (Elaan 292 characters, others up to 1,251) pushed the photo off a phone's first
  // screen in every layout with the photo under or beside the text: "the hero shows no photo", 16 failed builds,
  // 7-14 Dec 2026. The sub keeps its first sentences (about 180 characters); the rest opens the intro section, so no
  // word of theirs is lost (the text check looks for it), or is left out when the intro already says it.
  heroSub(site, dropped);
  // Empty or incomplete sections are dropped (the kit's schema rejects them, and an empty block looks broken).
  // Each drop is reported, so a model's wrong pointer shows up in the run's Issue instead of failing the build.
  const keepIf = (key, okay, why) => { if (site[key] && !okay(site[key])) { dropped.push(`${key}: ${why}`); delete site[key]; } };
  const filled = s => typeof s === 'string' && s.trim().length > 0;
  if (site.highlights) site.highlights.items = site.highlights.items.filter(i => filled(i.title));
  // A label that is only a number (a pointer to the figure itself: "50 50") says nothing: that item is left out.
  if (site.stats) site.stats.items = site.stats.items.filter(i => filled(i.value) && filled(i.label) && !/^[\d\s+%.,]+$/.test(i.label));
  // A service "title" that is only a number is their list numbering, not a service.
  if (site.services) site.services.items = site.services.items.filter(i => !/^[\d\s.)#-]+$/.test(i.title));
  // A service photo is that service's own: one photo given to several services, or an icon-sized one (under 300 px),
  // is left out and the card shows its text instead (Tejas Interiors, run 66, 8 Dec 2026: one 128 px icon on all 14
  // service cards, then one photo 14 times once the repair swapped a sharper photo in).
  const offCards = new Set();
  if (site.services) {
    const wOf = new Map(H.images.map(i => [i.id, i.w || 0])), uses = new Map();
    for (const i of site.services.items) if (i.image) uses.set(i.image, (uses.get(i.image) || 0) + 1);
    for (const i of site.services.items) if (i.image && (uses.get(i.image) > 1 || (wOf.get(i.image) ?? 999) < 300)) { offCards.add(i.image); delete i.image; }
  }
  // The intro's photo is not also one of the project photos on the same home page (Tejas, run 66: m003 shown twice).
  if (site.featured && site.intro?.image && site.featured.images.length > 3) site.featured.images = site.featured.images.filter(id => id !== site.intro.image);
  // A team portrait that is also the intro photo shows once, in the intro (Roiretni, run 67: the founder's photo twice).
  for (const m of site.team?.members || []) if (m.image && m.image === site.intro?.image) delete m.image;
  // Nor is a service card's photo (Vemanachary, run 67: three service photos were project photos too, and a one-page
  // site had no other photo to swap in). The projects keep at least 3; else those service cards show their text.
  if (site.featured && site.services) {
    const onCards = new Set(site.services.items.map(i => i.image).filter(Boolean));
    const rest = site.featured.images.filter(id => !onCards.has(id));
    if (rest.length >= 3) site.featured.images = rest;
    else for (const i of site.services.items) if (i.image && site.featured.images.includes(i.image)) { offCards.add(i.image); delete i.image; }
  }
  if (site.testimonials) site.testimonials.items = site.testimonials.items.filter(i => filled(i.quote) && filled(i.name));
  if (site.aboutPage) site.aboutPage.sections = site.aboutPage.sections.filter(s => filled(s.heading) && s.paragraphs.length);
  if (site.aboutPage && !site.aboutPage.intro.length && site.aboutPage.sections.length) site.aboutPage.intro = site.aboutPage.sections.shift().paragraphs;
  if (site.products) site.products.groups = site.products.groups.filter(g => filled(g.title) && (g.paragraphs.length || g.images.length));
  if (site.blog) site.blog.posts = site.blog.posts.filter(p => filled(p.title) && filled(p.text));
  if (site.process) site.process.steps = site.process.steps.filter(s => filled(s.title) && filled(s.text));
  if (site.team) site.team.members = site.team.members.filter(m => filled(m.name) && m.paragraphs.length);
  if (site.news) site.news.items = site.news.items.filter(n => filled(n.title));
  if (site.servicePages) site.servicePages = site.servicePages.filter(p => p.paragraphs.length || p.images.length);
  keepIf('servicePages', s => s.length, 'no service has text or photos');
  keepIf('intro', s => filled(s.heading) && s.paragraphs.length, 'no heading or paragraphs');
  keepIf('highlights', s => filled(s.heading) && s.items.length, 'no items');
  keepIf('featured', s => s.images.length >= 3, 'fewer than 3 photos');
  keepIf('stats', s => s.items.length, 'no numbers');
  keepIf('testimonials', s => filled(s.heading) && s.items.length, 'no reviews');
  keepIf('aboutPage', s => s.intro.length, 'no text');
  keepIf('products', s => s.groups.length, 'no groups');
  keepIf('careers', s => s.sections.length, 'no sections with text');
  keepIf('gallery', s => s.groups.length, 'no photos');
  keepIf('blog', s => s.posts.length, 'no posts');
  keepIf('process', s => s.steps.length >= 2, 'fewer than 2 steps');
  keepIf('clients', s => s.names.length || s.logos.length, 'no names or logos');
  keepIf('team', s => s.members.length, 'no members');
  keepIf('news', s => s.items.length, 'no items');
  keepIf('contact', s => filled(s.heading), 'no heading');
  if (errors.length) throw new Error(errors.join(' | '));
  for (const k of Object.keys(site)) if (site[k] === undefined) delete site[k];
  // Every page of their site gets its concept page (same path), their menu is mirrored, and pages the sections
  // above do not cover are rebuilt from their own blocks (planPages below).
  const plan = planPages(H, M, site, { tx, ok, title, split, fix, touched, used, decorative, slugify });
  const pageNotes = plan.notes; // informational (where a section without a page of its own is shown), kept apart from errors

  // Only photos the site shows; alt text says what each one is.
  const bare = site.business.name.replace(/[™®]/g, '').trim(), where = new Map();
  const tag = (list, label) => list.forEach((id, k) => where.has(id) || where.set(id, `${label} by ${bare}, photo ${k + 1}`));
  site.servicePages?.forEach(s => tag(s.images, s.title));
  site.gallery?.groups.forEach(g => tag(g.images, g.title));
  site.products?.groups.forEach(g => tag(g.images, g.title));
  site.news?.items.forEach(n => where.has(n.image) || where.set(n.image, n.title));
  site.team?.members.forEach(m => m.image && !where.has(m.image) && where.set(m.image, `${m.name}${m.role ? ', ' + m.role : ''}`));
  site.clients?.logos.forEach((id, k) => where.has(id) || where.set(id, `Client logo ${k + 1}`));
  site.extraPages?.forEach(x => {
    if (x.image && !where.has(x.image)) where.set(x.image, `${x.title} by ${bare}`);
    x.sections.forEach(sec => { tag(sec.images, sec.heading || x.title); sec.tiles?.forEach(t => where.has(t.image) || where.set(t.image, t.title)); });
  });
  // A photo taken off the service cards is not listed unless something else still shows it.
  const shownIds = JSON.stringify(site);
  for (const id of offCards) if (!shownIds.includes(`"${id}"`)) used.delete(id);
  site.images = H.images.filter(i => used.has(i.id)).map((i, k) => ({ ...i, alt: (M.alt?.[i.id]) || where.get(i.id) || `Interior by ${bare}, photo ${k + 1}` }));

  // Coverage: substantial harvested text the map did not use (a model is asked to place it or say why not).
  const seenText = new Set();
  const unused = [];
  for (const p of H.pages) p.blocks.forEach((b, i) => {
    if (b.t === 'img' || touched.has(`${p.path}#${i}`)) return;
    const t = b.t === 'list' ? b.items.join(' | ') : b.text;
    const words = t.split(/\s+/).length;
    if (words < 8 || seenText.has(t)) return;
    seenText.add(t);
    unused.push({ ptr: [p.path, i], t: b.t, words, text: t.slice(0, 140) });
  });
  const usedPhotos = used.size, allPhotos = H.images.length;
  return { site, unused, usedPhotos, allPhotos, dropped, pageNotes, pinned };
}

// ---------- pages: one concept page per page of their site ----------
/** Error pages of their site (404, 500, "Server Error in '/'") get no concept page. */
export const isErrorPage = p => /^\/(404|500|505)(-\d+)?$/.test(p.path) || /^(404|500|505)\b|server error|page not found|^not found$/i.test(p.title || '');
/** CMS by-products the harvest can reach that are not pages of their site: WordPress attachment and media pages
 *  ("use-of-equipment.jpg (1024×683)", /wp-content/uploads/...), tag/category/author archives, feeds, and the
 *  internal posts of menu and page-builder plugins ("wpr-mega-menu-item-14"). They get no concept page and no menu
 *  entry (Rainbow's menu showed all of these). */
export const isJunkPage = p => {
  const path = String(p.path || '').toLowerCase(), title = String(p.title || p.label || '').trim();
  return /\/(wp-content|wp-json|wp-admin|attachment|attachment-category|media-category|tag|tags|category|author|feed|comments|product-tag)(\/|$)/.test(path)
    || /mega-?menu|elementor|\.(jpe?g|png|webp|gif|svg|pdf)(\/|$)|-(jpe?g|png|webp|gif|pdf)$/.test(path)
    || /\.(jpe?g|png|webp|gif|svg|pdf)\b|\(\s*\d+\s*[×x]\s*\d+\s*\)|^wpr-|mega-?menu/i.test(title)
    || /^[a-z0-9]+(-[a-z0-9]+){2,}$/.test(title); // a slug, not a title ("wpr-mega-menu-item-14")
};
/** Pages of their site that get a concept page. */
export const isTheirPage = p => !isErrorPage(p) && !isJunkPage(p);
/** The concept site's path for a harvested path: the same, minus CMS folders (/default/pages/contact -> /contact),
 *  never one of the kit's own files. */
export function conceptPath(path, taken = new Set()) {
  let p = path.replace(/^\/(default|site)\/pages(?=\/|$)/i, '') || '/';
  if (/^\/(media|fonts|gkb|_astro|404|llms\.txt|gkb-chat\.json)(\/|$)/.test(p)) p = `${p}-page`;
  let out = p, k = 2; while (taken.has(out)) out = `${p}-${k++}`;
  return out;
}
const PAGE_KINDS = ['about', 'services', 'process', 'gallery', 'clients', 'team', 'news', 'careers', 'products', 'blog', 'contact', 'faq', 'page'];
// Section of the content map -> the kit page template that shows it as a page of its own.
const KIND_OF = { aboutPage: 'about', serviceDetails: 'services', services: 'services', process: 'process', clients: 'clients', team: 'team', news: 'news', careers: 'careers', products: 'products', blog: 'blog', contact: 'contact' };
const CONTENT_OF = { about: 'aboutPage', process: 'process', clients: 'clients', team: 'team', news: 'news', careers: 'careers', products: 'products', blog: 'blog', gallery: 'gallery' };
// A page their map does not point into is still recognised by its name.
const NAME_HINTS = [['contact', /contact|reach-us|get-in-touch/], ['about', /about|who-we|why-we|profile|our-story/], ['process', /process|how-we-work|how-it-works/],
  ['gallery', /gallery|portfolio|projects|our-work/], ['clients', /clients|customers/], ['team', /team|people/], ['news', /news|events/],
  ['careers', /careers?|jobs|vacanc/], ['products', /products?/], ['blog', /blog|articles/], ['services', /^\/(our-)?services?$/]];

/** Pointer paths of any part of a map (["/page", n], careers {page}, photo ids -> the page that shows them), counted. */
function pathsOf(H, v, out = new Map()) {
  const add = p => out.set(p, (out.get(p) || 0) + 1);
  if (typeof v === 'string') {
    if (/^m\d{3}$/.test(v)) { const pg = H.pages.find(p => p.blocks.some(b => b.t === 'img' && b.ids.includes(v))); if (pg) add(pg.path); }
    else if (/^\/[^\s,]*$/.test(v) && H.pages.some(p => p.path === v)) add(v);
  } else if (Array.isArray(v)) {
    if (typeof v[0] === 'string' && v[0].startsWith('/') && Number.isInteger(v[1])) add(v[0]);
    else v.forEach(x => pathsOf(H, x, out));
  } else if (v && typeof v === 'object') Object.values(v).forEach(x => pathsOf(H, x, out));
  return out;
}
const best = (counts, skip) => [...counts.entries()].filter(([p]) => p !== '/' && !skip.has(p)).sort((a, b) => b[1] - a[1])[0]?.[0];

/** Decides the page list (site.pages), the menu (site.menu) and the pages rebuilt from their blocks (site.extraPages).
 *  C = applyMap's helpers (tx, ok, title, split, fix, touched, used, decorative, slugify). */
function planPages(H, M, site, C) {
  const notes = [];
  const live = H.pages.filter(isTheirPage);
  const plan = new Map(); // harvested path -> { kind, ref }
  const kindTaken = new Set();
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const has = kind => kind === 'contact' || kind === 'services' || kind === 'faq' || kind === 'page' || !!site[CONTENT_OF[kind]];

  // 0. The map may name a page's template outright: {"pages": {"/faq": "faq"}}. Checked: unknown pages, kinds
  //    without content, and a second page of a one-page kind are ignored (and reported).
  for (const [path, kind] of Object.entries(M.pages && typeof M.pages === 'object' && !Array.isArray(M.pages) ? M.pages : {})) {
    if (path === '/' || !live.some(p => p.path === path)) { notes.push(`pages: ${path} is not one of their pages (ignored)`); continue; }
    if (!PAGE_KINDS.includes(kind) || !has(kind)) { notes.push(`pages: "${kind}" does not fit ${path} (ignored)`); continue; }
    if (!['page', 'faq', 'gallery'].includes(kind)) { if (kindTaken.has(kind)) continue; kindTaken.add(kind); }
    plan.set(path, { kind: kind === 'faq' ? 'page' : kind });
  }
  // 1. One page per service: the page most of that service's pointers come from.
  for (const s of M.servicePages || []) {
    let t; try { t = C.title(C.tx(s.title)); } catch { continue; }
    const sp = site.servicePages?.find(x => x.title === t); if (!sp) continue;
    const p = best(pathsOf(H, s), new Set(plan.keys()));
    if (p) plan.set(p, { kind: 'service', ref: sp.slug });
  }
  // 2. Gallery groups: the page each group comes from. A page with every group is THE gallery; otherwise each page
  //    shows its own groups (ref) and a page named gallery/portfolio, if any, shows them all (step 4).
  if (site.gallery && M.gallery?.groups) {
    const byPage = new Map(), seen = new Set();
    for (const g of M.gallery.groups) {
      const p = best(pathsOf(H, g), new Set([...plan.keys()].filter(k => plan.get(k).kind !== 'gallery')));
      let t = null; try { t = C.title(C.tx(Array.isArray(g) ? [g[0], g[1]] : g.title)); } catch { /* title from the page */ }
      // The same title can repeat: the first group with that title not matched yet.
      const i = site.gallery.groups.findIndex((x, k) => !seen.has(k) && (t == null || x.title === t));
      if (i < 0 || !p) continue; seen.add(i);
      byPage.set(p, [...(byPage.get(p) || []), i]);
    }
    const all = site.gallery.groups.length;
    for (const [p, idx] of byPage) if (!plan.has(p)) plan.set(p, idx.length === all ? { kind: 'gallery' } : { kind: 'gallery', ref: idx.join(',') });
    if ([...plan.values()].some(v => v.kind === 'gallery' && !v.ref)) kindTaken.add('gallery');
  }
  // 3. Every other section with a page of its own: the page most of its pointers come from (strongest first).
  const cands = [];
  const named = (kind, path) => { const pg = H.pages.find(x => x.path === path); const re = NAME_HINTS.find(([k]) => k === kind)?.[1]; return !!re && re.test(kind === 'services' ? path : `${path} ${norm(pg?.label || '')} ${norm(pg?.title || '')}`); };
  for (const [key, kind] of Object.entries(KIND_OF)) if (site[key] && M[key]) for (const [p, n] of pathsOf(H, M[key])) if (p !== '/') cands.push({ kind, p, n: n + (named(kind, p) ? 1000 : 0) });
  // A page named after the section ("/about" for the about text) wins over one with a few more pointers.
  cands.sort((a, b) => b.n - a.n);
  for (const c of cands) if (!plan.has(c.p) && !kindTaken.has(c.kind) && live.some(x => x.path === c.p)) { plan.set(c.p, { kind: c.kind }); kindTaken.add(c.kind); }
  // 4. Pages the map does not point into: recognised by name when the kit has that content.
  for (const p of live) {
    if (p.path === '/' || plan.has(p.path)) continue;
    const name = `${p.path} ${norm(p.label)} ${norm(p.title)}`;
    const hit = NAME_HINTS.find(([k, re]) => has(k) && !kindTaken.has(k) && re.test(k === 'services' ? p.path : name));
    if (hit) { plan.set(p.path, { kind: hit[0] }); kindTaken.add(hit[0]); }
  }

  // 5. Pages still without a template are rebuilt from their own blocks (FAQ when mostly questions and answers);
  //    kit pages get the same for text and photos of theirs the map did not use ("more", shown below the template).
  const siteText = new Set();
  (function walk(v) { if (typeof v === 'string') siteText.add(norm(v)); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(site);
  const known = s => siteText.has(norm(s));
  const logos = new Set(site.clients?.logos || []);
  const imgOf = id => H.images.find(i => i.id === id);
  const realPhoto = id => !C.decorative.has(id) && !logos.has(id) && (imgOf(id)?.w || 0) >= 120;
  const words = s => s.split(/\s+/).length;
  const ids = new Set();
  const pageId = path => { const b = C.slugify(path.replace(/^\//, '').replace(/\//g, '-')) || 'page'; let id = b, k = 2; while (ids.has(id)) id = `${b}-${k++}`; ids.add(id); return id; };
  function build(p, leftovers) {
    const blocks = p.blocks.map((b, i) => ({ ...b, i })).filter(b => b.t === 'img' || !leftovers || !C.touched.has(`${p.path}#${b.i}`));
    const pageTitle = norm(p.title), seen = new Set();
    const x = { intro: [], sections: [], faq: [] };
    // A wide photo opening the page is its banner.
    const b0 = p.blocks[0];
    if (!leftovers && b0?.t === 'img' && b0.ids.length === 1 && realPhoto(b0.ids[0]) && imgOf(b0.ids[0]).w >= 900) x.image = C.ok(b0.ids[0]);
    const isQ = b => (b.t === 'p' || b.t === 'h') && /\?\s*$/.test(b.text) && words(b.text) >= 3 && words(b.text) <= 30;
    const qa = blocks.filter(isQ).length >= 3;
    let cur = null, pending = [];
    const sec = () => { if (!cur) { cur = { heading: '', paragraphs: [], list: [], images: [], tiles: [] }; x.sections.push(cur); } return cur; };
    for (let k = 0; k < blocks.length; k++) {
      const b = blocks[k];
      if (b.t === 'img') {
        if (k === 0 && b.i === 0 && x.image) continue;
        const okIds = b.ids.filter(id => realPhoto(id) && !(leftovers && C.used.has(id)));
        if (!okIds.length) continue;
        // Captioned tiles: photo, short heading, photo, short heading ... (their trades, kitchen types).
        const run = [];
        for (let j = k; j + 1 < blocks.length && blocks[j].t === 'img' && blocks[j].ids.length === 1 && blocks[j + 1].t === 'h' && words(blocks[j + 1].text) <= 5 && !['p', 'list'].includes(blocks[j + 2]?.t); j += 2) run.push(j);
        if (run.length >= 3) {
          cur = null; const t = sec();
          for (const j of run) { const id = blocks[j].ids[0]; C.touched.add(`${p.path}#${blocks[j + 1].i}`); if (realPhoto(id)) t.tiles.push({ image: C.ok(id), title: C.title(C.fix(blocks[j + 1].text)) }); }
          k = run[run.length - 1] + 1; cur = null; continue;
        }
        // A photo right before a heading belongs to that heading's section.
        if (blocks[k + 1]?.t === 'h') pending.push(...okIds); else sec().images.push(...okIds.map(C.ok));
        continue;
      }
      if (b.t === 'list') {
        const items = b.items.map(C.fix).filter(t => t && norm(t) !== pageTitle && !(leftovers && known(t)));
        C.touched.add(`${p.path}#${b.i}`);
        if (!items.length || (b.items.length === 1 && words(items[0]) <= 4)) continue; // a lone label ("Careers") over the banner
        if (pending.length) { sec().images.push(...pending.map(C.ok)); pending = []; }
        sec().list.push(...items); continue;
      }
      const text = C.fix(b.text);
      // Their sites often set a line as text and then again as a capitalised heading: under a titled section the
      // line becomes the heading of a new section (in an untitled opening it stays as text).
      if (b.t === 'h' && text && seen.has(norm(text)) && cur?.heading && norm(cur.paragraphs.at(-1) || '') === norm(text)) {
        cur.paragraphs.pop(); C.touched.add(`${p.path}#${b.i}`);
        cur = { heading: C.title(text), paragraphs: [], list: [], images: pending.map(C.ok), tiles: [] }; pending = []; x.sections.push(cur); continue;
      }
      if (!text || seen.has(norm(text)) || norm(text) === pageTitle || (leftovers && known(text))) continue;
      seen.add(norm(text)); C.touched.add(`${p.path}#${b.i}`);
      if (qa && isQ(b)) {
        const a = [];
        while (blocks[k + 1] && !['img', 'h'].includes(blocks[k + 1].t) && !isQ(blocks[k + 1])) { k++; C.touched.add(`${p.path}#${blocks[k].i}`); a.push(...(blocks[k].t === 'list' ? blocks[k].items.map(C.fix) : C.split(C.fix(blocks[k].text)))); }
        if (a.length) { x.faq.push({ q: text, a }); continue; }
      }
      if (b.t === 'h') { cur = { heading: C.title(text), paragraphs: [], list: [], images: pending.map(C.ok), tiles: [] }; pending = []; x.sections.push(cur); continue; }
      if (leftovers && words(text) < 6) continue;
      if (pending.length) { sec().images.push(...pending.map(C.ok)); pending = []; }
      sec().paragraphs.push(...C.split(text));
    }
    if (pending.length) sec().images.push(...pending.map(C.ok));
    // A heading with nothing under it leads the next untitled section; on a page of headings only (a contact page)
    // each stays as a line; in leftovers a lone heading is dropped.
    const out = [];
    x.sections.forEach((s, i) => {
      const empty = !s.paragraphs.length && !s.list.length && !s.images.length && !s.tiles.length;
      const nxt = x.sections[i + 1];
      if (empty && nxt && !nxt.heading) { nxt.heading = s.heading; return; }
      if (empty && (leftovers || x.faq.length || !s.heading)) return; // an FAQ's "You may ask" label adds nothing
      if (empty && i === 0 && norm(p.title).includes(norm(s.heading))) return; // the page title again ("VISION & MISSION")
      out.push(s);
    });
    x.sections = out.map(s => ({ heading: s.heading, paragraphs: s.paragraphs, list: s.list, images: s.images, ...(s.tiles.length ? { tiles: s.tiles } : {}) }));
    // Text before the first heading introduces the page.
    const s0 = x.sections[0];
    if (s0 && !s0.heading && !s0.images.length && !s0.tiles && !s0.list.length && s0.paragraphs.length) x.intro = x.sections.shift().paragraphs;
    return x.intro.length || x.faq.length || x.sections.length || x.image ? x : null;
  }

  const menuLabel = new Map();
  (function walk(items) { for (const m of items || []) { if (m.path && !(m.children?.length && m.path === '/') && !menuLabel.has(m.path)) menuLabel.set(m.path, m.label); walk(m.children); } })(H.menu);
  const kindLabel = { about: 'About', services: 'Services', process: 'Our Process', gallery: 'Gallery', clients: 'Clients', team: 'Our Team', news: 'News', careers: 'Careers', products: 'Products', blog: 'Blog', contact: 'Contact' };
  const nice = s => { const t = C.title(C.fix(String(s || ''))); return t.length > 44 ? t.slice(0, t.lastIndexOf(' ', 44) > 8 ? t.lastIndexOf(' ', 44) : 44) : t; };
  const routes = new Set(['/']), pages = [], extraPages = [];
  for (const p of live) {
    const route = p.path === '/' ? '/' : conceptPath(p.path, routes); routes.add(route);
    const { kind, ref } = p.path === '/' ? { kind: 'home' } : plan.get(p.path) || { kind: 'page' };
    const own = kind === 'service' ? site.servicePages.find(s => s.slug === ref)?.title : kind === 'gallery' && ref && !ref.includes(',') ? site.gallery.groups[+ref]?.title : '';
    // The harvest's label is their menu word, or else their page title cut short: only the menu word counts here.
    const navWord = p.label && !String(p.title || '').startsWith(p.label) ? p.label : '';
    let label = nice(menuLabel.get(p.path) || navWord || own || site.labels?.[kind] || (/^page \d+$/i.test(p.title) ? '' : p.title) || kindLabel[kind] || route.slice(1).replace(/-/g, ' ')) || 'Page';
    // A page whose only name is the business's own (Tanmaya: nine landing pages all titled "Tanmaya Interiors") is
    // named after its path ("Residential Interior Design Hyderabad"), unless the path is no name either (/page-21).
    if (p.path !== '/' && site.business?.name && norm(label) === norm(site.business.name)) {
      const fromPath = route.split('/').filter(Boolean).pop()?.replace(/[-_]+/g, ' ').trim() || '';
      if (fromPath && !/^page \d+$/i.test(fromPath) && /[a-z]{3}/i.test(fromPath)) label = nice(fromPath.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()));
    }
    const entry = { path: route, from: p.path, label, kind, ...(ref ? { ref } : {}) };
    if (kind === 'page') {
      const x = build(p, false) || { intro: [], sections: [{ heading: nice(p.title) || label, paragraphs: [], list: [], images: [] }], faq: [] };
      if (!x.intro.length && !x.faq.length && x.sections.every(s => !s.paragraphs.length && !s.list.length && !s.images.length && !s.tiles)) notes.push(`pages: ${p.path} has headings only on their site`);
      const id = pageId(route);
      // Their page asks visitors to send something (a resume, a registration, an enquiry): the demo form goes there too.
      const form = /submit|resume|apply|register|join|enquir|get a quote/i.test([p.title, label, ...x.sections.map(s => s.heading)].join(' '));
      extraPages.push({ id, title: label, ...x, ...(form ? { form: true } : {}) });
      entry.ref = id; if (x.faq.length >= 3) entry.kind = 'faq';
    } else if (kind !== 'home') {
      const more = build(p, true);
      if (more && (more.intro.length || more.faq.length || more.sections.length)) { delete more.image; const id = pageId(`${route}-more`); extraPages.push({ id, title: label, ...more }); entry.more = id; }
    }
    pages.push(entry);
  }
  // One label on three or more pages is no page name (Dev Interiors, run 147, 13 Dec 2026: all 40 pages "Interiors",
  // their dropdown's word): the menu then dropped About, Gallery, Blog and Contact as repeats and linked to no inner
  // page ("page transition" failed every round). Such pages take their kind's name, or else a name from their path.
  {
    const count = new Map();
    for (const e of pages) if (e.path !== '/') count.set(norm(e.label), (count.get(norm(e.label)) || 0) + 1);
    const taken = new Set();
    for (const e of pages) {
      if (e.path === '/' || (count.get(norm(e.label)) || 0) < 3) continue;
      const fromPath = nice((e.path.split('/').filter(Boolean).pop() || '').replace(/[-_]+/g, ' ').trim().toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()));
      const std = !['page', 'service', 'faq', 'gallery'].includes(e.kind) || (e.kind === 'gallery' && !e.ref) ? (site.labels?.[e.kind] || kindLabel[e.kind]) : '';
      const name = std && !taken.has(norm(std)) ? std : fromPath && !/^page \d+$/i.test(fromPath) && /[a-z]{3}/i.test(fromPath) ? fromPath : '';
      if (!name) continue;
      notes.push(`pages: ${e.from} "${e.label}" is the name of ${count.get(norm(e.label))} pages: named "${name}"`);
      taken.add(norm(name));
      for (const x of extraPages) if ((x.id === e.ref || x.id === e.more) && x.title === e.label) x.title = name;
      e.label = name;
    }
  }
  for (const [key, kind] of Object.entries(KIND_OF)) if (key !== 'services' && site[key] && !pages.some(p => p.kind === kind)) notes.push(`${key}: their site has no page for it, so it is shown on the home page`);

  // Their menu at concept paths. Entries for pages not harvested are left out; harvested pages the menu does not
  // list are added where they sit in their site's order, except service and gallery pages (reached from their parent).
  const toRoute = path => pages.find(p => p.from === path)?.path;
  const menu = (H.menu || []).map(m => {
    const children = (m.children || []).map(c => ({ label: nice(c.label), path: toRoute(c.path) })).filter(c => c.path && c.label && c.path !== '/'); // Home has its own entry; "Office" -> / (Dev Interiors) is a dead link
    // A dropdown parent pointing at the home page ("Services" -> #) is a label, not a link.
    const path = m.path && !(children.length && m.path === '/' && !/^home$/i.test(m.label)) ? toRoute(m.path) ?? null : null;
    return { label: nice(m.label), path, children };
  }).filter(m => m.label && (m.path || m.children.length));
  if (menu.length) {
    const listed = () => new Set(menu.flatMap(m => [m.path, ...m.children.map(c => c.path)]).filter(Boolean));
    const labels = () => new Set([...menu.flatMap(m => [m.label, ...m.children.map(c => c.label)]), site.business?.name, 'Home'].filter(Boolean).map(norm));
    const extra = [];
    let at = 0;
    for (const p of pages) {
      const i = menu.findIndex(m => m.path === p.path || m.children.some(c => c.path === p.path));
      if (i >= 0) { at = i + 1; continue; }
      if (listed().has(p.path)) continue;
      // Their menu stays theirs: a service or gallery page it does not list is reached from its parent page (cards,
      // group titles); any other page it misses (a harvest that could not read a link) is added where it sits.
      if (p.kind === 'service' || (p.kind === 'gallery' && p.ref)) continue;
      // A second copy of a page their menu already has ("/page-22" titled Home, "/projects-2" titled Projects) or a
      // page named after the business is not a menu entry: two "Home" links read as a bug. The page itself stays.
      if (labels().has(norm(p.label)) || extra.some(x => norm(x.entry.label) === norm(p.label))) { notes.push(`menu: ${p.from} ("${p.label}") repeats a menu entry: left out of the menu`); continue; }
      // A blog post or news article is reached from their blog, never from the menu (Lucky Interiors, run 64, 8 Dec
      // 2026: "Amazing ways to design your TV unit for" became a top-level menu entry and failed the label check).
      if (/\/(posts?|blogs?|news|articles?|stories)\/[^/]+|\/\d{4}\/\d{2}\//i.test(p.from)) { notes.push(`menu: ${p.from} is a post: reached from their blog, not the menu`); continue; }
      extra.push({ at, entry: { label: p.label, path: p.path, children: [] } });
    }
    // At most 7 top-level entries fit one row next to the logo and the call button: pages beyond that go under
    // "More" instead of squeezing the bar until the labels wrap. A page title longer than a menu word (over 28
    // characters, pipeline/verify.mjs) also goes under "More", where longer page names read well.
    // "More" is an entry too: short titles stay in the row only when they and "More" (if any title needs it) fit;
    // otherwise every extra page goes under "More", so one family of pages is never split between the row and "More"
    // (Tanmaya, regression check 8 Dec 2026: 2 short titles in the row plus "More" made 9 entries).
    const MAX_TOP = 7, short = x => x.entry.label.length <= 28;
    const shorts = extra.filter(short), longs = extra.length - shorts.length;
    const fits = menu.length + shorts.length + (longs ? 1 : 0) <= MAX_TOP;
    const top = fits ? shorts : [], under = fits ? extra.filter(x => !short(x)) : extra;
    [...top].reverse().forEach(x => menu.splice(x.at, 0, x.entry));
    if (under.length) menu.push({ label: 'More', path: null, children: under.map(x => ({ label: x.entry.label, path: x.entry.path })) });
    // Their "Home" can point at a copy of the home page (Rainbow: /page-22): Home is the home page.
    for (const m of menu) if (/^home$/i.test(m.label) && !m.children.length) m.path = '/';
    if (!menu.some(m => m.path === '/')) menu.unshift({ label: 'Home', path: '/', children: [] });
    // One entry per label: a second "Home" or "Projects" reads as a bug.
    const seenLabel = new Set();
    for (let i = 0; i < menu.length; i++) {
      const k = norm(menu[i].label);
      if (seenLabel.has(k) && !menu[i].children.length) { notes.push(`menu: a second "${menu[i].label}" entry left out`); menu.splice(i--, 1); } else seenLabel.add(k);
    }
    // Their own menu longer than the bar holds: its last entries go under "More" (lib/menu-cap.mjs).
    const moved = capMenu(menu);
    if (moved.length) notes.push(`menu: their menu has more entries than one row holds: ${moved.join(', ')} under "More"`);
  }
  // Service names: a model can point service titles at their description sentences (Rainbow's footer and service
  // cards showed "Reliable and efficient plumbing services to ensure ..." as a service name). When titles are
  // sentences and their menu lists the services by name, the names come from their menu and each sentence becomes
  // the text of the service it names (matched by word stem).
  const svc = site.services?.items, long = s => String(s.title || '').split(/\s+/).length > 8;
  const kids = menu.find(m => m.children.length >= 3 && /service|what we do/i.test(m.label))?.children;
  if (svc?.some(long) && kids) {
    const sentences = svc.filter(long), used = new Set();
    site.services.items = kids.map(c => {
      const own = svc.find(s => !long(s) && norm(s.title) === norm(c.label));
      // Only the word that names the trade counts: "renovation", "work", "services" appear in every sentence.
      const stems = norm(c.label).split(' ').filter(w => w.length > 3 && !/^(renov|servi|works?$|desig|inter|solut|house|home)/.test(w)).map(w => w.slice(0, 5));
      const desc = sentences.find(s => !used.has(s) && norm(s.title).split(' ').some(w => stems.some(st => w.startsWith(st))));
      if (desc) used.add(desc);
      return { ...(own || {}), title: c.label, text: own?.text || desc?.title || '' };
    });
    notes.push(`services: titles were sentences; names taken from their "${menu.find(m => m.children === kids).label}" menu (${used.size} sentences kept as descriptions)`);
  }
  // Their footer's service list: names only (a sentence there is a description the map pointed at by mistake).
  if (Array.isArray(site.footer?.services) && site.footer.services.some(s => String(s).split(/\s+/).length > 8)) {
    // A sentence that is a service's description (matched above) becomes that service's name; others are left out.
    const n0 = site.footer.services.length;
    site.footer.services = [...new Set(site.footer.services.map(s => String(s).split(/\s+/).length <= 8 ? s : site.services?.items.find(i => norm(i.text) === norm(s))?.title).filter(Boolean))];
    notes.push(`footer: service entries that were sentences replaced by their service names (${n0} -> ${site.footer.services.length})${site.footer.services.length ? '' : '; the footer lists every service instead'}`);
  }
  site.pages = pages;
  site.menu = menu;
  if (extraPages.length) site.extraPages = extraPages;
  return { notes };
}

/** Shortens a paragraph-long hero sub-line (see its call in the map); exported for the unit test. */
export function heroSub(site, dropped = [], max = 200, keep = 180) {
  const sub = (site.hero?.sub || '').trim();
  if (sub.length <= max) return false;
  const sentences = sub.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g) || [sub];
  let head = '';
  for (const x of sentences) { if (head && (head + x).trim().length > keep) break; head += x; }
  head = head.trim();
  // One sentence longer than the limit: cut at the last word break before it, ending with an ellipsis.
  if (head.length > max) head = head.slice(0, keep).replace(/\s+\S*$/, '') + '…';
  const rest = head.endsWith('…') ? sub.slice(head.length - 1).trim() : sub.slice(head.length).trim();
  if (!rest) return false;
  const norm = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const intro = site.intro;
  if (intro && Array.isArray(intro.paragraphs)) {
    if (!norm(intro.paragraphs.join(' ')).includes(norm(rest))) intro.paragraphs.unshift(rest);
  } else if (intro && typeof intro.text === 'string') {
    if (!norm(intro.text).includes(norm(rest))) intro.text = `${rest}\n\n${intro.text}`.trim();
  } else return false; // nowhere to put the rest: the sub-line stays whole
  site.hero.sub = head;
  dropped.push(`hero.sub shortened from ${sub.length} to ${head.length} characters; the rest opens the intro`);
  return true;
}
