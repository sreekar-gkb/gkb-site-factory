// Content map -> the kit's site.json. A map says WHERE each section's text and photos are in the harvest
// (out/build/site/site.json); this code copies the exact text, so nothing can be invented.
//   text pointer   [pagePath, blockIndex]            a paragraph or heading
//                  [pagePath, blockIndex, itemIndex] one item of a list block
//   photo          "m012", or a photo-group pointer [pagePath, blockIndex] (expands to all its ids)
//   plain string   used as is: only short UI labels, or verbatim text the harvest truncated
// Used by pipeline/map-apply.mjs (reviewed fixture maps) and pipeline/content-ai.mjs (maps written by a model).
// applyMap() throws a readable Error on any bad pointer, and reports which harvested text it did not use.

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
  const listAt = p => { const b = H.pages.find(x => x.path === p[0])?.blocks[p[1]]; return b?.t === 'list' ? b : null; };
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
  const fix = s => s.replace(/^[»›>\s]+/, '').replace(/\s*\.{2,}$/, '').replace(/([a-z])\.([A-Z])/g, '$1. $2').replace(/\s+/g, ' ').trim();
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

  const site = {
    business: must('business', () => ({
      ...H.business, ...(M.business || {}),
      name: (M.business?.name ?? H.business.name).replace(/\s+/g, ' ').trim(),
      website: T.website.replace(/Default\/Pages\/default\.aspx$/i, ''),
      city: M.business?.city ?? 'Hyderabad',
      phones: (M.business?.phones ?? H.business.phones).map(fmtPhone),
      emails: M.business?.emails ?? H.business.emails,
      address: (() => { const a = M.business?.address ? tx(M.business.address) : ''; return looksLikeAddress(a) ? a : H.business.address; })(),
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
  // Empty or incomplete sections are dropped (the kit's schema rejects them, and an empty block looks broken).
  // Each drop is reported, so a model's wrong pointer shows up in the run's Issue instead of failing the build.
  const keepIf = (key, okay, why) => { if (site[key] && !okay(site[key])) { dropped.push(`${key}: ${why}`); delete site[key]; } };
  const filled = s => typeof s === 'string' && s.trim().length > 0;
  if (site.highlights) site.highlights.items = site.highlights.items.filter(i => filled(i.title));
  if (site.stats) site.stats.items = site.stats.items.filter(i => filled(i.value) && filled(i.label));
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

  // Only photos the site shows; alt text says what each one is.
  const bare = site.business.name.replace(/[™®]/g, '').trim(), where = new Map();
  const tag = (list, label) => list.forEach((id, k) => where.has(id) || where.set(id, `${label} by ${bare}, photo ${k + 1}`));
  site.servicePages?.forEach(s => tag(s.images, s.title));
  site.gallery?.groups.forEach(g => tag(g.images, g.title));
  site.products?.groups.forEach(g => tag(g.images, g.title));
  site.news?.items.forEach(n => where.has(n.image) || where.set(n.image, n.title));
  site.team?.members.forEach(m => m.image && !where.has(m.image) && where.set(m.image, `${m.name}${m.role ? ', ' + m.role : ''}`));
  site.clients?.logos.forEach((id, k) => where.has(id) || where.set(id, `Client logo ${k + 1}`));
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
  return { site, unused, usedPhotos, allPhotos, dropped };
}
