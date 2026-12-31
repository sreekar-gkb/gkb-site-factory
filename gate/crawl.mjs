// Content-gate crawler. Visits each target site politely and records what it really contains.
// Usage: node gate/crawl.mjs   (reads out/targets.json, writes out/gate/<slug>.json + out/shots/<slug>.jpg)
//
// Politeness rules (the user asked for slow, careful scraping):
//  - one site at a time, one page at a time
//  - 4-7 s random pause between pages, 6-10 s between sites
//  - at most 7 pages per site
//  - robots.txt is fetched and its Disallow rules for "*" are respected
// Never invents values: anything that fails to load is recorded as an error.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { botCheck } from '../build/botcheck.mjs';

const MAX_PAGES = 7;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pause = (a, b) => sleep(a + Math.random() * (b - a));
const targets = JSON.parse(fs.readFileSync('out/targets.json', 'utf8'));
fs.mkdirSync('out/gate', { recursive: true });
fs.mkdirSync('out/shots', { recursive: true });

const PARKED = /domain (is )?for sale|buy this domain|this domain (has expired|may be for sale)|parked (free|domain)|coming soon|under construction|website is under maintenance|account (has been )?suspended|index of \/|default web site page|hello world!|this site can.t be reached|future home of something/i;
const LOREM = /lorem ipsum|dolor sit amet/i;
const STOCK = /unsplash|pexels|pixabay|freepik|shutterstock|istockphoto|gettyimages|stock\.adobe|depositphotos|dreamstime|123rf|envato|placeholder|placehold|dummyimage|via\.placeholder/i;
const PRIORITY = /about|service|project|portfolio|gallery|work|design|interior|kitchen|wardrobe|residential|commercial|contact|team|testimonial|review|client/i;

const host = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

async function robotsFor(origin) {
  try {
    const r = await fetch(origin + '/robots.txt', { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return [];
    const lines = (await r.text()).split(/\r?\n/);
    const rules = []; let applies = false, sawRule = false;
    for (const raw of lines) {
      const line = raw.replace(/#.*/, '').trim();
      const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
      const [, k, v] = m; const key = k.toLowerCase();
      if (key === 'user-agent') { if (sawRule) { applies = false; sawRule = false; } if (v.trim() === '*') applies = true; }
      else if (key === 'disallow' || key === 'allow') { sawRule = true; if (applies && key === 'disallow' && v.trim()) rules.push(v.trim()); }
    }
    return rules;
  } catch { return []; }
}
const allowed = (url, rules) => { const p = new URL(url).pathname; return !rules.some(r => p.startsWith(r.replace(/\*.*$/, ''))); };

async function inspect(page) {
  // scroll slowly so lazy images load
  await page.evaluate(async () => {
    const step = innerHeight * 0.8;
    for (let y = 0; y < document.body.scrollHeight && y < 30000; y += step) { scrollTo(0, y); await new Promise(r => setTimeout(r, 250)); }
    scrollTo(0, 0);
  }).catch(() => {});
  await page.waitForTimeout(1200);
  return page.evaluate(() => {
    const abs = u => { try { return new URL(u, location.href).href; } catch { return null; } };
    const text = document.body?.innerText || '';
    const imgs = [...document.images].map(i => ({ src: abs(i.currentSrc || i.src), w: i.naturalWidth, h: i.naturalHeight, alt: (i.alt || '').slice(0, 120) }));
    const bgs = [];
    for (const el of document.querySelectorAll('body *')) {
      const bg = getComputedStyle(el).backgroundImage;
      if (!bg || bg === 'none' || !bg.includes('url(')) continue;
      const r = el.getBoundingClientRect();
      for (const m of bg.matchAll(/url\(["']?([^"')]+)["']?\)/g)) bgs.push({ src: abs(m[1]), w: Math.round(r.width), h: Math.round(r.height), alt: '', bg: true });
      if (bgs.length > 200) break;
    }
    const navLinks = [...document.querySelectorAll('header a[href], nav a[href]')].map(a => abs(a.getAttribute('href')));
    const allLinks = [...document.querySelectorAll('a[href]')].map(a => ({ href: abs(a.getAttribute('href')), text: (a.innerText || '').trim().slice(0, 60) }));
    return {
      title: document.title, text, imgs: imgs.concat(bgs), navLinks, allLinks,
      h: { h1: document.querySelectorAll('h1').length, h2: document.querySelectorAll('h2').length, h3: document.querySelectorAll('h3').length },
      sections: document.querySelectorAll('section, [class*="section"]').length,
      forms: [...document.forms].filter(f => f.querySelector('input, textarea')).length,
      tel: [...document.querySelectorAll('a[href^="tel:"]')].map(a => a.getAttribute('href')).slice(0, 5),
      mail: [...document.querySelectorAll('a[href^="mailto:"]')].map(a => a.getAttribute('href')).slice(0, 5),
      whatsapp: !!document.querySelector('a[href*="wa.me"], a[href*="whatsapp.com"]'),
      generator: document.querySelector('meta[name="generator"]')?.content || '',
      lang: document.documentElement.lang || '',
    };
  });
}

function pickLinks(home, origin) {
  const h = host(origin); const seen = new Set();
  const ok = u => u && host(u) === h && /^https?:/.test(u) && !/\.(pdf|jpe?g|png|webp|gif|zip|docx?|mp4)(\?|$)/i.test(u) && !/\/(wp-admin|wp-login|cart|checkout|my-account|feed)\b/i.test(u);
  const norm = u => u.split('#')[0].replace(/\/$/, '');
  const out = [];
  const add = u => { if (!ok(u)) return; const n = norm(u); if (seen.has(n) || n === norm(origin)) return; seen.add(n); out.push(n); };
  home.navLinks.forEach(add);
  home.allLinks.filter(l => PRIORITY.test(l.href + ' ' + l.text)).forEach(l => add(l.href));
  home.allLinks.forEach(l => add(l.href));
  return out;
}

const browser = await chromium.launch({ headless: true });
for (const [i, t] of targets.entries()) {
  const out = { slug: t.slug, name: t.name, website: t.website, checked_at: new Date().toISOString(), pages: [], errors: [] };
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, ignoreHTTPSErrors: false });
  const page = await ctx.newPage();
  // A site whose every page is a JavaScript bot check is rejected without crawling (build/botcheck.mjs):
  // the factory does not get past those, so it could never harvest the site.
  out.bot_check = await botCheck(t.website);
  if (out.bot_check) out.errors.push(`behind a ${out.bot_check} bot check`);
  else try {
    let resp;
    try { resp = await page.goto(t.website, { waitUntil: 'domcontentloaded', timeout: 45000 }); }
    catch (e) { out.errors.push('home: ' + e.message.split('\n')[0]); }
    if (resp) {
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      const origin = new URL(page.url()).origin;
      out.final_url = page.url(); out.status = resp.status();
      out.robots_disallow = await robotsFor(origin);
      const home = await inspect(page);
      await page.screenshot({ path: `out/shots/${t.slug}.jpg`, type: 'jpeg', quality: 60 }).catch(() => {});
      out.pages.push({ url: page.url(), ...home, navLinks: undefined, allLinks: undefined });
      out.generator = home.generator;
      const links = pickLinks(home, origin).filter(u => allowed(u, out.robots_disallow));
      out.internal_links_found = links.length;
      for (const u of links.slice(0, MAX_PAGES - 1)) {
        await pause(4000, 7000);
        try {
          const r = await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
          if (!r) { out.errors.push(`${u}: no response`); continue; }
          if (host(page.url()) !== host(origin)) continue;
          const d = await inspect(page);
          // Some builders (SPA routers) answer 404/500 yet render the page; keep it only if real text shows.
          if (r.status() >= 400 && d.text.split(/\s+/).length < 80) { out.errors.push(`${u}: HTTP ${r.status()}`); continue; }
          out.pages.push({ url: page.url(), ...d, navLinks: undefined, allLinks: undefined });
        } catch (e) { out.errors.push(`${u}: ${e.message.split('\n')[0]}`); }
      }
    }
  } catch (e) { out.errors.push('crawl: ' + e.message.split('\n')[0]); }
  await ctx.close();

  // ---- summarise (facts only) ----
  const lineCount = new Map();
  for (const p of out.pages) for (const l of new Set(p.text.split('\n').map(s => s.trim()).filter(s => s.length > 2))) lineCount.set(l, (lineCount.get(l) || 0) + 1);
  const uniqueLines = [...lineCount.keys()];
  const words = uniqueLines.join(' ').split(/\s+/).filter(w => /[a-z]{2,}/i.test(w)).length;
  const imgMap = new Map();
  for (const p of out.pages) for (const im of p.imgs) {
    if (!im.src || im.src.startsWith('data:') || /\.svg(\?|$)/i.test(im.src)) continue;
    const k = im.src.split('?')[0];
    const prev = imgMap.get(k); if (!prev || (im.w * im.h) > (prev.w * prev.h)) imgMap.set(k, im);
  }
  const imgs = [...imgMap.values()];
  const big = imgs.filter(im => im.w >= 300 && im.h >= 200 && !/logo|icon|favicon|sprite|avatar|badge|flag/i.test(im.src));
  const stock = big.filter(im => STOCK.test(im.src));
  const allText = out.pages.map(p => p.text).join('\n');
  out.summary = {
    loaded: out.pages.length > 0,
    pages: out.pages.length,
    real_pages: out.pages.filter(p => p.text.split(/\s+/).length >= 80).length,
    sections_home: out.pages[0] ? Math.max(out.pages[0].h.h2, Math.min(out.pages[0].sections, 20)) : 0,
    words,
    images_total: imgs.length,
    photos: big.length,
    stock_photos: stock.length,
    own_photos: big.length - stock.length,
    contact: {
      tel: out.pages.some(p => p.tel.length) || /(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(allText),
      email: out.pages.some(p => p.mail.length) || /[\w.+-]+@[\w-]+\.[\w.]+/.test(allText),
      whatsapp: out.pages.some(p => p.whatsapp),
      form: out.pages.some(p => p.forms > 0),
    },
    parked: PARKED.test((out.pages[0]?.title || '') + '\n' + (out.pages[0]?.text || '').slice(0, 3000)),
    lorem: LOREM.test(allText),
  };
  out.sample = {
    titles: out.pages.map(p => p.title).slice(0, 7),
    page_urls: out.pages.map(p => p.url),
    text: uniqueLines.filter(l => lineCount.get(l) === 1 || out.pages.length === 1).join('\n').slice(0, 3000),
    image_names: big.slice(0, 25).map(im => (im.alt ? im.alt + ' | ' : '') + im.src.split('/').pop().slice(0, 60)),
  };
  out.photo_urls = big.map(im => im.src);
  for (const p of out.pages) { p.words = p.text.split(/\s+/).filter(Boolean).length; delete p.text; delete p.imgs; }
  fs.writeFileSync(`out/gate/${t.slug}.json`, JSON.stringify(out, null, 1));
  const s = out.summary;
  console.log(`[${i + 1}/${targets.length}] ${t.slug}: pages=${s.pages} words=${s.words} photos=${s.own_photos}(+${s.stock_photos} stock) parked=${s.parked} errors=${out.errors.length}`);
  await pause(6000, 10000);
}
await browser.close();
