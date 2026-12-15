// Harvest a business's current website: every page (up to MAX_PAGES), every text block in order,
// every image (downloaded, converted to WebP, visual duplicates merged), contact facts, logo, brand
// colours and fonts. Output is the ground truth the rebuilt site must contain in full.
// Usage: node build/harvest.mjs   (reads out/build/target.json, writes out/build/site/ + reports)
// Politeness: one page at a time, 3-5 s between pages, 250 ms between image downloads, robots.txt respected.
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const MAX_PAGES = 40, MAX_IMAGES = 600;
const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const OUT = 'out/build/site';
fs.mkdirSync(`${OUT}/media`, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pause = (a, b) => sleep(a + Math.random() * (b - a));
const host = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const FILE = /\.(pdf|jpe?g|png|webp|gif|svg|zip|docx?|xlsx?|mp4|mp3|avif)(\?|$)/i;
const SKIP = /\/(wp-admin|wp-login|wp-json|cart|checkout|my-account|feed|tag|author|login|register|cdn-cgi)\b|\/page\/\d+|\?(replytocom|share)=/i;

function norm(u) {
  try {
    const x = new URL(u); x.hash = '';
    // Keep every query parameter except tracking/session noise: many older CMSs (ASP.NET, PHP) select the
    // page by query string, e.g. default.aspx?Page=About%20Us.
    const keep = [...x.searchParams.keys()].filter(k => !/^(utm_\w+|fbclid|gclid|mibextid|ref|share|replytocom|sessionid|sid|_ga|amp)$/i.test(k)).sort();
    const q = new URLSearchParams(); keep.forEach(k => q.set(k, x.searchParams.get(k)));
    x.search = q.toString() ? '?' + q : '';
    return x.href.replace(/\/$/, '');
  } catch { return null; }
}

async function robots(origin) {
  try {
    const r = await fetch(origin + '/robots.txt', { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return [];
    const rules = []; let applies = false, sawRule = false;
    for (const raw of (await r.text()).split(/\r?\n/)) {
      const m = raw.replace(/#.*/, '').trim().match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === 'user-agent') { if (sawRule) { applies = false; sawRule = false; } if (v === '*') applies = true; }
      else if (k === 'disallow' || k === 'allow') { sawRule = true; if (applies && k === 'disallow' && v) rules.push(v.replace(/\*.*$/, '')); }
    }
    return rules;
  } catch { return []; }
}

async function sitemapUrls(origin) {
  const out = new Set();
  const read = async (u, depth = 0) => {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) return;
      const xml = await r.text();
      const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&'));
      if (/<sitemapindex/i.test(xml) && depth < 1) { for (const l of locs.slice(0, 6)) await read(l, depth + 1); }
      else locs.forEach(l => out.add(l));
    } catch { /* no sitemap */ }
  };
  await read(origin + '/sitemap.xml'); if (!out.size) await read(origin + '/sitemap_index.xml');
  return [...out];
}

// ---------- in-page extraction (runs in the browser) ----------
function extract() {
  const abs = u => { try { return new URL(u, location.href).href; } catch { return null; } };
  // "display: contents" draws no box of its own, only its children: it is not hidden (Hostinger wraps the whole page
  // in one <astro-island style="display:contents">; Hygge, run 84, 9 Dec 2026: nothing harvested but one photo a page).
  const vis = el => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; if (s.display === 'contents') return true; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  // Note: <form> is NOT skipped: ASP.NET WebForms sites wrap the entire page in one <form>.
  const CHROME = 'header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"], aside, script, style, noscript, template, svg, iframe, button, select, textarea, input, label';
  const POPUP = /cookie|consent|gdpr|popup|modal|newsletter|whatsapp-|wa-chat|chat-widget/i;
  const BLOCKY = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, ul, ol, table, section, article, div';
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const bestSrc = img => {
    const set = img.getAttribute('srcset') || img.getAttribute('data-srcset') || '';
    let best = null, bw = 0;
    // Candidates are split at a comma followed by a space or a new URL, never at the commas inside one (Wix:
    // ".../fill/w_20,h_20,al_c,q_85/x.png"; Roiretni, run 80, 9 Dec 2026: their logo and 6 photos became 404s).
    for (const part of set.split(/,(?=\s|(?:https?:)?\/\/|\/)/)) { const [u, w] = part.trim().split(/\s+/); const n = parseInt(w) || 0; if (u && n >= bw) { best = u; bw = n; } }
    return abs(best || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || img.currentSrc || img.src);
  };

  function walk(root, skipChrome) {
    const blocks = [], seen = new Set();
    const pushText = (t, text) => { text = clean(text); if (text.length < 2) return; const k = t + '|' + text; if (seen.has(k)) return; seen.add(k); blocks.push({ t, text }); };
    const pushImg = (url, w, h, alt) => { if (!url || url.startsWith('data:')) return; blocks.push({ t: 'imgurl', url, w, h, alt: clean(alt).slice(0, 140) }); };
    const HIDDEN_CONTENT = /accordion|tab|collapse|faq|panel|slide|carousel|swiper|slick|owl|gallery|lightbox/i;
    const visit = (el, hiddenOk = false) => {
      if (el.nodeType !== 1) return;
      // A <button> is chrome (its label is UI), but gallery/lightbox cards are often <button><img>…</button>
      // (NA Interior Studio's portfolio, run 153: every portfolio photo sat in a button, so the harvest
      // found 14 images where the content gate saw 36 and the run stopped as "incomplete" — twice).
      // Its text stays skipped; its photos are content, collected with the same size rule as a bare <img>.
      if (el.tagName === 'BUTTON') {
        el.querySelectorAll('img').forEach(im => {
          const r = im.getBoundingClientRect();
          const w = im.naturalWidth || r.width, h = im.naturalHeight || r.height;
          if (hiddenOk || !im.complete || (Math.max(w, r.width) >= 100 && Math.max(h, r.height) >= 80)) pushImg(bestSrc(im), Math.round(w), Math.round(h), im.alt || im.title || '');
        });
        return;
      }
      if (skipChrome && el.matches(CHROME)) return;
      if (el.matches('script, style, noscript, template, svg, iframe')) return;
      const idc = (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '');
      // Pop-ups are skipped, but "popup-gallery" / "popup-img" (lightbox galleries) are real content.
      if (POPUP.test(idc) && !/gallery|popup-img|lightbox/i.test(idc)) return;
      if (!hiddenOk && !vis(el) && el.tagName !== 'IMG') {
        // Hidden slides, tabs and accordion panels are real content: keep their text and images.
        if (HIDDEN_CONTENT.test(idc) || el.closest('[class*="slide"], [class*="carousel"], [class*="swiper"], [class*="accordion"], [class*="tab"], [role="tabpanel"]')) {
          [...el.children].forEach(c => visit(c, true)); return;
        }
        // Anything else hidden (mobile duplicates, closed menus): images only.
        el.querySelectorAll('img').forEach(im => { const u = bestSrc(im); if (u) pushImg(u, im.naturalWidth, im.naturalHeight, im.alt || ''); });
        return;
      }
      const tag = el.tagName;
      // background images on any visible element of meaningful size
      const bg = getComputedStyle(el).backgroundImage;
      if (bg && bg.includes('url(')) { const r = el.getBoundingClientRect(); if (r.width >= 150 && r.height >= 100) for (const m of bg.matchAll(/url\(["']?([^"')]+)["']?\)/g)) pushImg(abs(m[1]), Math.round(r.width), Math.round(r.height), el.getAttribute('aria-label') || ''); }
      if (/^H[1-6]$/.test(tag)) { const t = clean(el.innerText); if (t) { const k = 'h|' + t; if (!seen.has(k)) { seen.add(k); blocks.push({ t: 'h', level: +tag[1], text: t }); } } el.querySelectorAll('img').forEach(c => visit(c, hiddenOk)); return; }
      if (tag === 'UL' || tag === 'OL') {
        const items = [...el.children].filter(li => li.tagName === 'LI' && vis(li)).map(li => clean(li.innerText)).filter(Boolean);
        if (items.length) { const k = 'list|' + items.join('|'); if (!seen.has(k)) { seen.add(k); blocks.push({ t: 'list', items }); } }
        el.querySelectorAll('img').forEach(c => visit(c, hiddenOk)); return;
      }
      if (tag === 'BLOCKQUOTE') { pushText('quote', el.innerText); el.querySelectorAll('img').forEach(c => visit(c, hiddenOk)); return; }
      if (tag === 'P' || tag === 'FIGCAPTION' || tag === 'DT' || tag === 'DD') { pushText('p', el.innerText); el.querySelectorAll('img').forEach(c => visit(c, hiddenOk)); return; }
      if (tag === 'IMG') {
        const r = el.getBoundingClientRect();
        const w = el.naturalWidth || r.width, h = el.naturalHeight || r.height;
        // Size is checked again after download, so lazy/hidden images (size 0 here) are still collected.
        if (hiddenOk || !el.complete || (Math.max(w, r.width) >= 100 && Math.max(h, r.height) >= 80)) pushImg(bestSrc(el), Math.round(w), Math.round(h), el.alt || el.title || '');
        return;
      }
      if (tag === 'A') {
        const href = el.getAttribute('href') || '';
        if (/\.(jpe?g|png|webp)(\?|$)/i.test(href)) { const im = el.querySelector('img'); pushImg(abs(href), im?.naturalWidth || 0, im?.naturalHeight || 0, im?.alt || ''); if (im) return; }
      }
      if (tag === 'TABLE') { for (const tr of el.querySelectorAll('tr')) { const cells = [...tr.children].map(c => clean(c.innerText)).filter(Boolean); if (cells.length) pushText('p', cells.join(' · ')); } return; }
      // Leaf text inside generic containers (page builders put copy in divs/spans)
      const hasBlockChild = [...el.children].some(c => c.matches(BLOCKY) || c.querySelector(BLOCKY));
      if (!hasBlockChild) {
        const own = clean([...el.childNodes].map(n => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 && !n.matches(CHROME) ? n.innerText : '')).join(' '));
        if (own.split(' ').length >= 2 && own.length >= 3) { pushText('p', own); el.querySelectorAll('img').forEach(c => visit(c, hiddenOk)); return; }
      }
      [...el.children].forEach(c => visit(c, hiddenOk));
    };
    visit(root);
    return blocks;
  }

  const body = walk(document.body, true);
  const footEl = document.querySelector('footer, [role="contentinfo"]');
  const footer = footEl ? walk(footEl, false) : [];
  const headerEl = document.querySelector('header, [role="banner"]') || document.body;
  // The logo: an <img> or an inline <svg> (Wix vector logos; Roiretni, run 80, 9 Dec 2026) named "logo" or inside the
  // link to their home page. Never a social or chat icon, and never a tiny one: "the first image in the header" picked
  // Roiretni's Instagram icon.
  const SOCIAL = /instagram|facebook|linkedin|youtube|twitter|x\.com|pinterest|wa\.me|whatsapp|tel:|mailto:/i;
  const home = u => { try { const x = new URL(u, location.href); return x.host === location.host && /^\/?(index\.\w+|home\/?)?$/i.test(x.pathname.replace(/^\//, '')); } catch { return false; } };
  const logoCands = [...headerEl.querySelectorAll('img, svg')].filter(el => !el.parentElement?.closest('svg')).filter(el => {
    const a = el.closest('a[href]'); if (a && SOCIAL.test(a.getAttribute('href'))) return false;
    const r = el.getBoundingClientRect(); return Math.max(r.width, r.height) >= 28 && r.width > 0 && r.height > 0;
  });
  const named = el => /logo/i.test((el.getAttribute('src') || '') + (el.getAttribute('alt') || '') + (el.getAttribute('class') || '') + (el.parentElement?.className || '') + (el.closest('a')?.className || ''));
  const logoEl = logoCands.find(named) || logoCands.find(el => home(el.closest('a[href]')?.getAttribute('href') || 'x:')) || logoCands.find(el => el.tagName === 'IMG');
  const logoOf = el => {
    if (!el) return null;
    if (el.tagName === 'IMG') return { url: bestSrc(el), alt: el.alt };
    // An inline SVG: its markup with the colour it is drawn in (currentColor and unfilled paths take the page's colour).
    const c = el.cloneNode(true), r = el.getBoundingClientRect(), col = getComputedStyle(el).color, fill = getComputedStyle(el.querySelector('path, circle, rect, polygon') || el).fill;
    c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', Math.round(r.width * 4)); c.setAttribute('height', Math.round(r.height * 4));
    const ink = fill && fill !== 'none' && !/^url/.test(fill) ? fill : col; // Roiretni: black paths inside a link-blue <a>
    if (!c.getAttribute('fill')) c.setAttribute('fill', ink);
    return { svg: c.outerHTML.replace(/currentColor/g, ink), alt: el.closest('a')?.getAttribute('aria-label') || '' };
  };
  // The main menu as the visitor sees it: the header/nav block with the most links, top-level items in order,
  // sub-menu links (nested lists) as children. Hidden dropdowns count (they open on hover).
  const menu = (() => {
    const boxes = [...document.querySelectorAll('header nav, nav, header, [role="navigation"]')].filter(b => b.querySelectorAll('a[href]').length >= 3);
    // Older sites build the menu from plain lists: the list near the top of the page with the most links.
    if (!boxes.length) boxes.push(...[...document.querySelectorAll('ul')].filter(u => u.getBoundingClientRect().top + scrollY < 400 && [...u.children].filter(li => li.querySelector('a[href]')).length >= 3 && !u.parentElement.closest('ul')));
    const box = boxes.sort((a, b) => b.querySelectorAll('a[href]').length - a.querySelectorAll('a[href]').length)[0];
    if (!box) return [];
    const item = a => ({ href: abs(a.getAttribute('href')), text: clean(a.textContent).slice(0, 40) });
    // The box's top-level list with the most linked items (headers often hold a logo list and a contact list too).
    const linked = u => [...u.children].filter(li => li.tagName === 'LI' && li.querySelector('a[href]')).length;
    const list = box.matches('ul, ol') ? box : [...box.querySelectorAll('ul, ol')].filter(u => !u.parentElement.closest('ul, ol') || !box.contains(u.parentElement.closest('ul, ol')))
      .sort((a, b) => linked(b) - linked(a))[0];
    if (!list) return [...box.querySelectorAll('a[href]')].map(item);
    return [...list.children].filter(li => li.tagName === 'LI').map(li => {
      const a = li.querySelector('a'), sub = li.querySelector('ul, ol');
      const head = a && (!sub || !sub.contains(a)) ? item(a) : { href: null, text: clean((li.firstElementChild || li).textContent).slice(0, 40) };
      return { ...head, children: sub ? [...sub.querySelectorAll('a[href]')].map(item) : [] };
    }).filter(m => m.text);
  })();
  // Their look: the ground colour under a grid of points over the first screens (photos skipped), so the redesign
  // can keep their light or dark theme: mode, the share of light grounds, their most used and darkest grounds.
  const theme = (() => {
    const rgb = c => { const m = (c || '').match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/); return m && (m[4] === undefined || +m[4] > 0.6) ? [+m[1], +m[2], +m[3]] : null; };
    const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const ground = el => { for (let n = el; n && n !== document.documentElement.parentNode; n = n.parentElement) {
      const s = getComputedStyle(n); if (s.backgroundImage && s.backgroundImage !== 'none' && /url\(/.test(s.backgroundImage)) return null; if (n.tagName === 'IMG' || n.tagName === 'VIDEO') return null;
      const c = rgb(s.backgroundColor); if (c) return c; } return [255, 255, 255]; };
    const H = Math.min(document.documentElement.scrollHeight, innerHeight * 4), seen = new Map(); let light = 0, n = 0;
    for (let y = 0; y < H; y += innerHeight) {
      scrollTo(0, y);
      for (let py = 40; py < innerHeight; py += innerHeight / 6) for (let px = innerWidth * 0.08; px < innerWidth; px += innerWidth / 7) {
        const c = ground(document.elementFromPoint(px, py)); if (!c) continue;
        n++; if (lum(c) > 0.5) light++; const k = hex(c); seen.set(k, (seen.get(k) || 0) + 1);
      }
    }
    scrollTo(0, 0);
    const byUse = [...seen.entries()].sort((a, b) => b[1] - a[1]);
    const dark = byUse.filter(([k]) => lum(rgb(`rgb(${parseInt(k.slice(1, 3), 16)},${parseInt(k.slice(3, 5), 16)},${parseInt(k.slice(5, 7), 16)})`)) < 0.3).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    return n ? { mode: light / n >= 0.5 ? 'light' : 'dark', light: +(light / n).toFixed(2), main: byUse[0]?.[0] || '', dark } : null;
  })();
  const links = [...document.querySelectorAll('a[href]')].map(a => ({ href: abs(a.getAttribute('href')), text: clean(a.innerText).slice(0, 40), nav: !!a.closest('header, nav, [role="navigation"]') }));
  const colorCount = {};
  const addC = c => { const m = c && c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/); if (!m || (m[4] !== undefined && +m[4] < 0.5)) return; const [r, g, b] = [+m[1], +m[2], +m[3]]; if (Math.max(r, g, b) - Math.min(r, g, b) < 18) return; const hex = '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join(''); if (DEFAULT_LINK.has(hex)) return; colorCount[hex] = (colorCount[hex] || 0) + 1; };
  // Only what a visitor sees: hidden builder chrome (Wix's #116dff) and the browser's own link blue/purple on unstyled
  // links are not their brand (Roiretni, run 80, 9 Dec 2026: an all-grey site came out blue).
  const DEFAULT_LINK = new Set(['#0000ee', '#0000ff', '#551a8b', '#ee0000']);
  document.querySelectorAll('header, nav, footer, a, button, h1, h2, h3, [class*="btn"], [class*="button"]').forEach(el => { if (!vis(el)) return; const s = getComputedStyle(el); addC(s.backgroundColor); addC(s.color); addC(s.borderTopColor); });
  const h1 = document.querySelector('h1, h2');
  return {
    title: document.title, metaDesc: document.querySelector('meta[name="description"]')?.content || '',
    body, footer, links, menu, theme,
    logo: logoOf(logoEl),
    text: document.body.innerText,
    tel: [...document.querySelectorAll('a[href^="tel:"]')].map(a => a.getAttribute('href').slice(4)),
    // Their own Google Maps embed (often their exact listing, e.g. /maps/embed?pb=...!2sTheir+Name).
    maps: [...document.querySelectorAll('iframe[src]')].map(f => f.src).filter(u => /^https:\/\/(www\.|maps\.)?google\.[a-z.]+\/maps/.test(u)),
    mail: [...document.querySelectorAll('a[href^="mailto:"]')].map(a => a.getAttribute('href').slice(7).split('?')[0]),
    wa: [...document.querySelectorAll('a[href*="wa.me"], a[href*="whatsapp.com"]')].map(a => a.href),
    social: [...document.querySelectorAll('a[href]')].map(a => a.href).filter(h => /instagram\.com|facebook\.com|linkedin\.com|youtube\.com|pinterest\.|twitter\.com|x\.com\//i.test(h)),
    colors: Object.entries(colorCount).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([c]) => c),
    fonts: { heading: h1 ? getComputedStyle(h1).fontFamily : '', body: getComputedStyle(document.body).fontFamily },
  };
}

// ---------- crawl ----------
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const report = { target: T, started: new Date().toISOString(), pages: [], errors: [], skipped_pages: [] };

await page.goto(T.website, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
const origin = new URL(page.url()).origin, H = host(origin), homeUrl = norm(page.url());
await page.screenshot({ path: 'out/build/before.jpg', type: 'jpeg', quality: 70 });
const disallow = await robots(origin);
const allowed = u => { try { const p = new URL(u).pathname; return !disallow.some(r => r && p.startsWith(r)); } catch { return false; } };
const ok = u => u && host(u) === H && /^https?:/.test(u) && !FILE.test(u) && !SKIP.test(u) && allowed(u);

const key = u => u.toLowerCase(); // IIS/ASP.NET URLs are case-insensitive: /Default.aspx == /default.aspx
const queue = [homeUrl], seen = new Set([key(homeUrl)]), navLabel = new Map();
const contentSeen = new Set();
const enqueue = (u, label, front) => { const n = norm(u); if (!n || !ok(n) || seen.has(key(n))) return; seen.add(key(n)); front ? queue.splice(1, 0, n) : queue.push(n); if (label && !navLabel.has(n)) navLabel.set(n, label); };
const pages = [];
const scroll = () => page.evaluate(async () => { const h = Math.min(document.documentElement.scrollHeight, 40000); for (let y = 0; y < h; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 180)); } scrollTo(0, 0); }).catch(() => {});

for (let i = 0; i < queue.length && pages.length < MAX_PAGES; i++) {
  const url = queue[i];
  if (i > 0) {
    await pause(3000, 5000);
    try {
      const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      if (host(page.url()) !== H) { report.skipped_pages.push(`${url}: redirects off-site`); continue; }
      if (r && r.status() >= 400) {
        const words = await page.evaluate(() => document.body.innerText.split(/\s+/).length).catch(() => 0);
        if (words < 80) { report.skipped_pages.push(`${url}: HTTP ${r.status()}`); continue; }
      }
    } catch (e) { report.errors.push(`${url}: ${e.message.split('\n')[0]}`); continue; }
  }
  await scroll(); await page.waitForTimeout(1200);
  // Tabs/accordions whose content is rendered by JavaScript on click (NA Interior's portfolio rebuilds its
  // photo grid per tab): click each trigger outside header/nav/forms, extract after each, and merge
  // (deduplicated by block). Persistent ARIA panels are also caught by extract's hidden-content handling.
  const TAB_SEL = '[role="tab"], [data-tab], [data-accordion], summary, button[class*="tab" i], button[class*="accordion" i], button[aria-expanded="false"]';
  let d = await page.evaluate(extract);
  const tabCount = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter(el => !el.disabled && !el.closest('header, nav, form') && el.getBoundingClientRect().width > 0 && !(el.tagName === 'A' && el.getAttribute('href') && !el.getAttribute('href').startsWith('#'))).length, TAB_SEL).catch(() => 0);
  for (let t = 0; t < Math.min(tabCount, 12); t++) {
    const clicked = await page.evaluate((sel, idx) => {
      const els = [...document.querySelectorAll(sel)].filter(el => !el.disabled && !el.closest('header, nav, form') && el.getBoundingClientRect().width > 0 && !(el.tagName === 'A' && el.getAttribute('href') && !el.getAttribute('href').startsWith('#')));
      const el = els[idx]; if (!el) return false;
      el.click(); return true;
    }, TAB_SEL, t).catch(() => false);
    if (!clicked) break;
    await page.waitForTimeout(500);
    const d2 = await page.evaluate(extract).catch(() => null);
    if (!d2) break;
    const seen = new Set(d.body.map(b => JSON.stringify(b)));
    for (const b of d2.body) { const k = JSON.stringify(b); if (!seen.has(k)) { d.body.push(b); seen.add(k); } }
  }
  const sig = JSON.stringify(d.body.filter(b => b.t !== 'imgurl')).slice(0, 20000) + '|' + d.body.filter(b => b.t === 'imgurl').length;
  if (i > 0 && contentSeen.has(sig)) { report.skipped_pages.push(`${url}: same content as an earlier page`); continue; }
  contentSeen.add(sig);
  pages.push({ url: i === 0 ? homeUrl : norm(page.url()) || url, ...d });
  report.pages.push({ url, blocks: d.body.length });
  console.log(`page ${pages.length}: ${url} (${d.body.length} blocks)`);
  if (i === 0) {
    d.links.filter(l => l.nav).forEach(l => enqueue(l.href, l.text, false));
    for (const u of await sitemapUrls(origin)) enqueue(u, '', false);
  }
  d.links.forEach(l => enqueue(l.href, l.nav ? l.text : '', false));
}
report.pages_found = seen.size;
if (queue.length > MAX_PAGES) report.truncated = `${queue.length} pages found; first ${MAX_PAGES} harvested`;

// ---------- images: download, convert, dedupe ----------
const allImgUrls = [];
const addUrl = u => { if (u && !allImgUrls.includes(u)) allImgUrls.push(u); };
for (const p of pages) for (const b of [...p.body, ...(p === pages[0] ? p.footer : [])]) if (b.t === 'imgurl') addUrl(b.url);
const logoUrl = pages[0]?.logo?.url;
const media = new Map(); // url -> id
const hashes = []; // {id, hash, area}
const images = [];

async function dhash(buf) {
  const px = await sharp(buf).grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let h = 0n; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { h = (h << 1n) | (px[y * 9 + x] > px[y * 9 + x + 1] ? 1n : 0n); }
  return h;
}
const ham = (a, b) => { let x = a ^ b, n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };

async function download(url) {
  const r = await fetch(url, { headers: { Referer: origin + '/', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

let n = 0;
report.images = { found: allImgUrls.length, saved: 0, merged_duplicates: 0, too_small: 0, failed: [] };
for (const url of allImgUrls.slice(0, MAX_IMAGES)) {
  try {
    const buf = await download(url);
    const meta = await sharp(buf, { animated: false }).metadata();
    if (!meta.width || meta.width < 100 || meta.height < 80) { report.images.too_small++; continue; }
    const h = await dhash(buf);
    const dup = hashes.find(x => ham(x.hash, h) <= 3);
    if (dup) {
      media.set(url, dup.id); report.images.merged_duplicates++;
      if (meta.width * meta.height > dup.area) { // keep the larger copy
        const info = await sharp(buf).rotate().resize({ width: 1920, withoutEnlargement: true }).webp({ quality: 78 }).toFile(`${OUT}/media/${dup.id}.webp`);
        Object.assign(images.find(i => i.id === dup.id), { w: info.width, h: info.height }); dup.area = meta.width * meta.height;
      }
      continue;
    }
    const id = `m${String(++n).padStart(3, '0')}`;
    const info = await sharp(buf).rotate().resize({ width: 1920, withoutEnlargement: true }).webp({ quality: 78 }).toFile(`${OUT}/media/${id}.webp`);
    hashes.push({ id, hash: h, area: meta.width * meta.height }); media.set(url, id);
    images.push({ id, src: `/media/${id}.webp`, w: info.width, h: info.height, alt: '', orig: url });
    report.images.saved++;
  } catch (e) { report.images.failed.push(`${url}: ${e.message}`); }
  await sleep(250);
}
if (allImgUrls.length > MAX_IMAGES) report.images.truncated = `${allImgUrls.length} images found; first ${MAX_IMAGES} processed`;

let logo = null;
if (logoUrl || pages[0]?.logo?.svg) {
  try { const buf = logoUrl ? await download(logoUrl) : Buffer.from(pages[0].logo.svg); await sharp(buf).resize({ height: 160, withoutEnlargement: true }).webp({ quality: 90 }).toFile(`${OUT}/media/logo.webp`); logo = '/media/logo.webp'; }
  catch (e) { report.errors.push(`logo: ${e.message}`); }
}

// ---------- assemble site.json ----------
const usedPaths = new Set();
function sitePath(u, i) {
  if (i === 0) return '/';
  let p = new URL(u).pathname.toLowerCase().replace(/\.(aspx?|php|html?)$/, '').replace(/\/default$/, '').replace(/[^a-z0-9/]+/g, '-').replace(/-+/g, '-').replace(/\/+/g, '/').replace(/(^-|-$)/g, '').replace(/\/$/, '');
  const q = new URL(u).searchParams;
  const named = [...q.entries()].find(([k]) => /^(page|pagename|p|slug|title|name|section|cat|category)$/i.test(k));
  if (named && /[a-z]/i.test(named[1])) p = '/' + named[1].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  else for (const [k, v] of q) p += `-${k}-${v}`.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!p || p === '/') p = `/page-${i}`;
  if (!p.startsWith('/')) p = '/' + p;
  let out = p, k = 2; while (usedPaths.has(out) || out === '/thanks') out = `${p}-${k++}`;
  usedPaths.add(out); return out;
}
const clip = (s, n) => (s.length > n ? s.slice(0, s.lastIndexOf(' ', n) > 8 ? s.lastIndexOf(' ', n) : n).trim() : s);
const stripBrand = t => clip(t.split(/\s[|–—-]\s/)[0].trim() || t, 70);

function toBlocks(raw) {
  const out = []; let pending = [];
  const flush = () => { if (pending.length) { out.push({ t: 'img', ids: [...new Set(pending)] }); pending = []; } };
  for (const b of raw) {
    if (b.t === 'imgurl') { const id = media.get(b.url); if (id) { pending.push(id); const im = images.find(i => i.id === id); if (im && !im.alt && b.alt) im.alt = b.alt; } continue; }
    flush(); out.push(b);
  }
  flush(); return out;
}

// Body text that repeats on 3+ pages is boilerplate: keep its first occurrence only.
const freq = new Map();
for (const p of pages) for (const b of new Set(p.body.filter(b => b.t !== 'imgurl').map(b => JSON.stringify(b)))) freq.set(b, (freq.get(b) || 0) + 1);
const kept = new Set();
const sitePages = pages.map((p, i) => {
  const body = p.body.filter(b => { if (b.t === 'imgurl') return true; const k = JSON.stringify(b); if ((freq.get(k) || 0) < 3) return true; if (kept.has(k)) return false; kept.add(k); return true; });
  const h1 = body.find(b => b.t === 'h' && b.level === 1)?.text;
  const title = i === 0 ? 'Home' : stripBrand(h1 || p.title || `Page ${i}`);
  const label = i === 0 ? 'Home' : clip(navLabel.get(p.url) || title, 24);
  return { path: sitePath(p.url, i), title, label, source_url: p.url, blocks: toBlocks(body) };
});
// Their main menu (home page), pointing at harvested pages by path; links to pages not harvested are left out.
const pathOf = new Map(pages.map((p, i) => [key(p.url), sitePages[i].path]));
const toPath = u => (u ? pathOf.get(key(norm(u) || '')) : undefined);
const menu = (pages[0]?.menu || []).map(m => ({ label: clip(m.text, 30), path: toPath(m.href) || null,
  children: (m.children || []).map(c => ({ label: clip(c.text, 30), path: toPath(c.href) })).filter(c => c.path && c.label) }))
  // A menu link that leads back home under another name ("brochure" -> #) is not a page of theirs.
  .filter((m, i) => m.label && (m.path || m.children.length) && !(m.path === '/' && i > 0 && !m.children.length && !/home/i.test(m.label)));
// Footer of the home page (texts already in a page body are not repeated).
const bodyTexts = new Set(sitePages.flatMap(p => p.blocks.map(b => JSON.stringify(b))));
const footer = toBlocks((pages[0]?.footer || []).filter(b => b.t === 'imgurl' || !bodyTexts.has(JSON.stringify(b))));

// Images that were downloaded but are referenced by no block (e.g. merged later) are appended to their first page.
const referenced = new Set([...sitePages, { blocks: footer }].flatMap(p => p.blocks.flatMap(b => (b.t === 'img' ? b.ids : []))));
const orphans = images.filter(i => !referenced.has(i.id)).map(i => i.id);
if (orphans.length) sitePages[0].blocks.push({ t: 'img', ids: orphans });
images.forEach((im, k) => { if (!im.alt) im.alt = `Photo ${k + 1} from ${T.name}`; });

// Contact facts from every page.
const all = pages.map(p => p.text).join('\n');
const uniq = a => [...new Set(a.map(s => s.trim()).filter(Boolean))];
const phoneNorm = p => p.replace(/[^\d+]/g, '').replace(/^0/, '+91').replace(/^(\d{10})$/, '+91$1');
const phones = uniq([...pages.flatMap(p => p.tel), ...(all.match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|\b0\d{2,4}[\s-]\d{3,4}[\s-]?\d{4}\b/g) || [])]);
const phonesOut = []; const seenP = new Set();
for (const p of phones) { const k = phoneNorm(p).slice(-10); if (k.length === 10 && !seenP.has(k)) { seenP.add(k); phonesOut.push(p.trim()); } }
const emails = uniq([...pages.flatMap(p => p.mail), ...(all.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/g) || [])]).filter(e => !/\.(png|jpe?g|webp|gif)$/i.test(e) && !/sentry|wixpress|example/i.test(e)).map(e => e.toLowerCase());
const waLink = pages.flatMap(p => p.wa)[0] || '';
const wa = (waLink.match(/(?:wa\.me\/|phone=)(\+?\d{10,13})/) || [])[1] || '';
const addrLine = (all.match(/[^\n]{0,160}(?:Hyderabad|Secunderabad|Telangana)[^\n]{0,60}\b5\d{5}\b[^\n]{0,20}/i) || all.match(/[^\n]{10,160}\b50\d{4}\b/) || [''])[0].replace(/^(address|location|office)\s*[:\-]\s*/i, '').trim();
const hours = (all.match(/(?:mon(?:day)?|open)[^\n]{0,60}\d{1,2}(?::\d{2})?\s*(?:am|a\.m\.)[^\n]{0,30}\d{1,2}(?::\d{2})?\s*(?:pm|p\.m\.)[^\n]{0,30}/i) || [''])[0].trim();
const socials = {};
for (const u of uniq(pages.flatMap(p => p.social))) {
  const k = /instagram/i.test(u) ? 'instagram' : /facebook/i.test(u) ? 'facebook' : /linkedin/i.test(u) ? 'linkedin' : /youtube/i.test(u) ? 'youtube' : /pinterest/i.test(u) ? 'pinterest' : 'x';
  if (!socials[k] && !/sharer|share\?|intent\/tweet/i.test(u)) socials[k] = u;
}
const home0 = pages[0];
const firstP = sitePages[0].blocks.find(b => b.t === 'p')?.text || '';
const site = {
  business: {
    name: T.name.replace(/\s+/g, ' ').trim(), tagline: clip(home0.metaDesc || '', 160), description: clip(home0.metaDesc || firstP, 400),
    website: T.website, phones: phonesOut.slice(0, 4), emails: emails.slice(0, 3), whatsapp: wa, address: addrLine.slice(0, 220), hours: hours.slice(0, 120), socials,
    // A map of their exact place: an embed that names a place ("!1s0x..." place id or "!2s<name>") wins over a plain area search.
    map: (() => { const all = [...new Set(pages.flatMap(p => p.maps || []))]; return all.find(u => /!1s0x|!2s/.test(u)) || ''; })(),
  },
  logo, menu, pages: sitePages.map(({ source_url, ...p }) => p), footer, images: images.map(({ orig, ...i }) => i),
};
fs.writeFileSync(`${OUT}/site.json`, JSON.stringify(site, null, 1));
fs.writeFileSync('out/build/brand.json', JSON.stringify({ colors: home0.colors, fonts: home0.fonts, theme: home0.theme, title: home0.title, metaDesc: home0.metaDesc }, null, 1));
fs.writeFileSync('out/build/sources.json', JSON.stringify({ pages: sitePages.map(p => ({ path: p.path, source_url: p.source_url })), images: images.map(i => ({ id: i.id, orig: i.orig })) }, null, 1));
report.finished = new Date().toISOString();
report.summary = { pages: sitePages.length, text_blocks: sitePages.reduce((n, p) => n + p.blocks.filter(b => b.t !== 'img').length, 0) + footer.length, images: images.length, logo: !!logo,
  words: JSON.stringify(sitePages.map(p => p.blocks)).split(/\s+/).length, phones: site.business.phones.length, emails: site.business.emails.length };
// Sanity check against what the content gate saw on the same site: stop before any model work if the
// harvest clearly missed content (a crawler problem must never become a site with missing data).
const gate = T.gate || {};
const problems = [];
if (gate.photos && images.length < Math.min(gate.photos, 4)) problems.push(`only ${images.length} images harvested; the content gate saw ${gate.photos}`);
if (gate.photos >= 8 && images.length < gate.photos * 0.5) problems.push(`only ${images.length} images harvested vs ${gate.photos} seen by the content gate`);
if (gate.words && report.summary.words < gate.words * 0.4) problems.push(`only ~${report.summary.words} words harvested vs ${gate.words} seen by the content gate`);
if (gate.pages >= 4 && report.summary.pages < gate.pages * 0.5) problems.push(`only ${report.summary.pages} pages harvested vs ${gate.pages} seen by the content gate`);
report.sanity = problems.length ? { ok: false, problems } : { ok: true, gate };
fs.writeFileSync('out/build/harvest-report.json', JSON.stringify(report, null, 1));
if (problems.length) { console.log('HARVEST INCOMPLETE: ' + problems.join('; ')); await browser.close(); process.exit(2); }
console.log('Harvest:', JSON.stringify(report.summary), 'images', JSON.stringify({ ...report.images, failed: report.images.failed.length }));
await browser.close();
