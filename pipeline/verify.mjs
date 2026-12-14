// Step 5 of the daily pipeline: check the built site in a real browser before anything is published.
// Serves out/sites/<project>/dist locally (applying public/_headers like Cloudflare does) and checks:
//   pages load without errors · noindex · GKB strip, watermark and credit · every photo renders ·
//   every text block and contact fact is present · links resolve · no sideways scrolling at 6 widths ·
//   3D moment draws (or falls back) · accessibility (axe: no serious/critical issues) · page transitions ·
//   home page weight and LCP · llms.txt and structured data · every page of their site has a page here (and no others).
// Writes out/build/verify.json and screenshots in out/build/shots/. Exit 0 only if every check passes.
// Usage: node pipeline/verify.mjs
//   VERIFY_URL=https://...  check that deployed copy instead of a local server (Cloudflare preview before going
//                           live, production after, the daily live check). Same checks except the timed ones
//                           (LCP on a throttled phone, smooth scrolling, Lighthouse): over the internet they measure
//                           the runner's network, and deploy.mjs measures the live URL with Lighthouse anyway.
//                           Pages come from content.json's page list.
//   VERIFY_OUT=file         write the result there instead of out/build/verify.json
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { isErrorPage, isTheirPage } from './lib/map.mjs';
import { uiChecks } from './ui-checks.mjs';
import { eachPage } from './lib/parallel.mjs';

const require = createRequire(import.meta.url);
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const site = JSON.parse(fs.readFileSync('out/build/content.json', 'utf8'));
const DIST = path.resolve('out/sites', T.project, 'dist');
const SHOTS = 'out/build/shots';
fs.mkdirSync(SHOTS, { recursive: true });
// No result file until this run writes one: a run that crashes leaves none (pipeline/lib/verify-result.mjs reads that as a crash).
fs.rmSync(process.env.VERIFY_OUT || 'out/build/verify.json', { force: true });
for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f), { force: true }); // keep the folder (it may be open elsewhere)

// ---------- tiny static server with Cloudflare-style _headers ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.xml': 'application/xml', '.ico': 'image/x-icon' };
const headerRules = (() => {
  const f = path.join(DIST, '_headers'); if (!fs.existsSync(f)) return [];
  const rules = []; let cur = null;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) { cur = { pat: new RegExp('^' + line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'), h: {} }; rules.push(cur); }
    else if (cur) { const [k, ...v] = line.trim().split(':'); cur.h[k.trim()] = v.join(':').trim(); }
  }
  return rules;
})();
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let f = path.join(DIST, url);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  else if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
  const ok = fs.existsSync(f) && fs.statSync(f).isFile();
  if (!ok) f = path.join(DIST, '404.html');
  for (const r of headerRules) if (r.pat.test(url)) for (const [k, v] of Object.entries(r.h)) res.setHeader(k, v);
  res.writeHead(ok ? 200 : 404, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, r));
const REMOTE = (process.env.VERIFY_URL || '').replace(/\/+$/, '');
const BASE = REMOTE || `http://127.0.0.1:${server.address().port}`;
if (REMOTE) console.log(`Checking the deployed copy at ${REMOTE}`);
// VERIFY_SKIP_TIMED=1 (pipeline/regress.mjs): leave out the timed checks (LCP, smooth scrolling, Lighthouse). They measure
// the machine as much as the site, and the regression suite looks for code that breaks a site, not for a slow runner.
const TIMED = !REMOTE && process.env.VERIFY_SKIP_TIMED !== '1';

// ---------- checks ----------
const results = [];
const add = (check, pass, details = '') => { results.push({ check, pass: !!pass, details }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${check}${details ? '  -  ' + details : ''}`); };
const norm = s => (s || '').toLowerCase().replace(/[‘’“”"'`]/g, '').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();

// Every page the site builds (every dist/**/index.html), except the 404 page and redirect stubs of pages
// the business does not have.
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'index.html' ? [path.join(d, e.name)] : []);
// A deployed copy is checked against its own records (content.json), never against whatever build is on disk.
const paths = (!process.env.VERIFY_URL && fs.existsSync(DIST) ? walk(DIST)
  .filter(f => !fs.readFileSync(f, 'utf8').includes('http-equiv="refresh"'))
  .map(f => '/' + path.relative(DIST, path.dirname(f)).split(path.sep).join('/'))
  .map(p => p === '/' || p === '/.' ? '/' : p.replace(/\/$/, '')).filter(p => p !== '/404')
  : (site.pages || []).map(p => p.path))
  .sort((a, b) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)));
// VERIFY_NO_GPU=1: a machine whose Chromium GPU process hangs (opening a page never returns) runs without it.
const NO_GPU = process.env.VERIFY_NO_GPU === '1' ? ['--disable-gpu'] : [];
const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...NO_GPU] });
const errors = [];
const watch = (pg, where) => {
  // Chrome's "Failed to load resource: ... 404" console line names no file, so HTTP errors are logged from the
  // response instead (with the URL) and that console line is skipped as a duplicate. "Permissions policy violation"
  // comes from YouTube's own player code once a video starts (it asks for compute-pressure), not from the site.
  const noise = /^Failed to load resource: the server responded with a status of|^Permissions policy violation: compute-pressure/;
  pg.on('console', m => { if (m.type() === 'error' && !noise.test(m.text())) errors.push(`${where}: ${m.text().slice(0, 200)}`); });
  pg.on('response', r => { if (r.status() >= 400) errors.push(`${where}: HTTP ${r.status()} ${r.url().startsWith(BASE) ? r.url().replace(BASE, '') : r.url().slice(0, 200)}`); });
  pg.on('pageerror', e => errors.push(`${where}: ${String(e).slice(0, 300)}`));
  // Only the site's own files count; third-party embeds (e.g. Google Maps tiles) cancel requests routinely,
  // and requests cancelled because the test moved to the next page are not failures.
  pg.on('requestfailed', r => { if (r.url().startsWith(BASE) && !/ERR_ABORTED/.test(r.failure()?.errorText || '')) errors.push(`${where}: request failed ${r.url().replace(BASE, '')}`); });
};
const scrollAll = pg => pg.evaluate(async () => {
  for (let y = 0; y < document.documentElement.scrollHeight; y += 400) { scrollTo(0, y); await new Promise(r => setTimeout(r, 40)); }
  document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; });
  await Promise.race([Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))), new Promise(r => setTimeout(r, 8000))]);
  scrollTo(0, 0);
});

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage(); watch(page, 'desktop');
let allText = '';
const imgSeen = new Map();
const links = new Set();
const gkbFails = [], loadFails = [];
// Every page, several tabs at once (lib/parallel.mjs); each page's findings are gathered in page order.
const loaded = await eachPage(paths, async () => { const c = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const pg = await c.newPage(); watch(pg, 'desktop'); return { c, pg }; }, async (p, _i, { pg: page }) => {
  const gkbFails = [], loadFails = [];
  const r = await page.goto(BASE + p, { waitUntil: 'load' }).catch(e => null);
  if (!r || r.status() !== 200) { loadFails.push(`${p} (${r ? r.status() : 'no response'})`); return { gkbFails, loadFails }; }
  await scrollAll(page);
  await page.waitForTimeout(1800); // let count-up numbers finish
  const d = await page.evaluate(() => {
    const q = s => document.querySelector(s);
    const vis = el => { if (!el) return false; const b = el.getBoundingClientRect(), s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    return {
      robots: q('meta[name="robots"]')?.content || '',
      strip: vis(q('[data-gkb="strip"]')) && /Unofficial redesign concept by GKB Labs/.test(q('[data-gkb="strip"]').textContent),
      wm: q('[data-gkb="watermark"]')?.getAttribute('href') === 'tel:+919121235038',
      credit: vis(q('[data-gkb="credit"]')) && /\+91 91212 35038/.test(q('[data-gkb="credit"]').textContent) && /Talk to our expert/.test(q('[data-gkb="credit"]').textContent),
      // textContent includes inactive tabs and carousel slides; data-value is a counting number's real figure (motion.ts)
      text: document.body.innerText + ' ' + document.body.textContent + ' ' + [...document.querySelectorAll('[data-value]')].map(e => e.dataset.value).join(' '),
      imgs: [...document.images].filter(i => i.currentSrc || i.getAttribute("src")).map(i => ({ src: new URL(i.currentSrc || i.src).pathname.replace(/-(480|960)\.webp$/, '.webp'), ok: i.naturalWidth > 0 })),
      links: [...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href')),
      ld: !!q('script[type="application/ld+json"]'),
    };
  });
  const xr = r.headers()['x-robots-tag'] || '';
  if (!/noindex/.test(d.robots) || !/noindex/.test(xr)) gkbFails.push(`${p}: noindex meta "${d.robots}" header "${xr}"`);
  if (!d.strip) gkbFails.push(`${p}: concept strip`); if (!d.wm) gkbFails.push(`${p}: watermark`); if (!d.credit) gkbFails.push(`${p}: credit band`);
  if (p === '/' && !d.ld) gkbFails.push('/: structured data missing');
  allText += ' ' + d.text;
  d.imgs.forEach(i => imgSeen.set(i.src, (imgSeen.get(i.src) || false) || i.ok));
  d.links.forEach(l => links.add(l.split('#')[0]));
  return { gkbFails, loadFails };
}, t => t.c.close());
for (const x of loaded) { gkbFails.push(...x.gkbFails); loadFails.push(...x.loadFails); }
add(`all ${paths.length} pages load`, !loadFails.length, loadFails.join(', '));
add('noindex, GKB strip, watermark and credit band on every page', !gkbFails.length, gkbFails.slice(0, 6).join('; '));

// The photos the build shipped: it leaves out a small photo that no section shows (pipeline/build.mjs, tooSmall), and
// out/build/content.json still lists it (Vamshi's 245 px m003 failed every regression check from 9 to 14 Dec 2026).
const BUILT = path.resolve('out/sites', T.project, 'src/content/site.json');
const need = (fs.existsSync(BUILT) ? JSON.parse(fs.readFileSync(BUILT, 'utf8')) : site).images.map(i => i.src);
const missingImg = need.filter(s => !imgSeen.has(s)), brokenImg = need.filter(s => imgSeen.has(s) && !imgSeen.get(s));
add(`all ${need.length} photos appear and load`, !missingImg.length && !brokenImg.length, `missing ${missingImg.length} ${missingImg.slice(0, 6).join(' ')}; broken ${brokenImg.length} ${brokenImg.slice(0, 6).join(' ')}`);

// Every piece of text in the content file must appear on some page (photo ids, links and icon names excluded).
// business.tagline, like description, is their meta description: the kit puts it in meta tags only, never on a page
// (Lucky Interiors, run 64: a cut-off tagline failed this check in every round).
const SKIP = new Set(['pages', 'menu', 'map', 'src', 'alt', 'id', 'slug', 'logos', 'youtube', 'labels', 'about', 'description', 'tagline', 'image', 'images', 'icon', 'website', 'socials', 'city', 'logo', 'ctas', 'eyebrow', 'link', 'whatsapp']);
const texts = [];
(function walk(v, k) {
  if (SKIP.has(k)) return;
  if (typeof v === 'string') { if (v.trim()) texts.push(v); return; }
  if (Array.isArray(v)) return v.forEach(x => walk(x, k));
  if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, kk);
})(site, '');
const NT = norm(allText);
const missingText = texts.filter(t => !NT.includes(norm(t)));
add(`all ${texts.length} text blocks and contact facts present`, !missingText.length, missingText.slice(0, 5).map(t => `"${t.slice(0, 60)}"`).join('; '));

// Page parity: every page of their site (out/build/site/site.json, except error pages) has its concept page at the path
// the content file gives it (site.pages), and the concept site has no page their site does not have.
{
  const H = fs.existsSync('out/build/site/site.json') ? JSON.parse(fs.readFileSync('out/build/site/site.json', 'utf8')) : null;
  const theirs = H ? H.pages.filter(isTheirPage) : [];
  const plan = site.pages || [];
  const built = new Set(paths);
  const missing = theirs.filter(p => { const e = plan.find(x => x.from === p.path); return !e || !built.has(e.path); }).map(p => p.path);
  const routes = new Set(plan.map(e => e.path));
  const extra = paths.filter(p => !routes.has(p));
  const ok = !!H && plan.length > 0 && !missing.length && !extra.length;
  add(`every page of their site has a page here (${theirs.length} pages)`, ok,
    !H ? 'no harvest (out/build/site/site.json)' : !plan.length ? 'content.json has no page list (site.pages)' : `${missing.length ? `missing: ${missing.join(', ')}` : ''}${missing.length && extra.length ? '; ' : ''}${extra.length ? `not on their site: ${extra.join(', ')}` : ''}` || theirs.map(p => { const e = plan.find(x => x.from === p.path); return e.path === p.path ? p.path : `${p.path} -> ${e.path}`; }).join(', '));
}

const exists = l => { const f = path.join(DIST, l); return fs.existsSync(f) || fs.existsSync(path.join(f, 'index.html')) || fs.existsSync(f + '.html'); };
// A deployed copy: each link is asked of the server (HEAD, 8 at a time).
const remoteOk = async l => { for (const method of ['HEAD', 'GET']) { const r = await fetch(BASE + l, { method, redirect: 'follow', signal: AbortSignal.timeout(20000) }).catch(() => null); if (r?.ok) return true; if (r && r.status !== 405) return false; } return false; };
const badLinks = [];
if (REMOTE) { const all = [...links]; for (let i = 0; i < all.length; i += 8) { const ok = await Promise.all(all.slice(i, i + 8).map(remoteOk)); all.slice(i, i + 8).forEach((l, k) => { if (!ok[k]) badLinks.push(l); }); } }
else badLinks.push(...[...links].filter(l => !exists(l)));
add('no broken internal links', !badLinks.length, badLinks.join(', '));

// Sideways scrolling: every page at phone and desktop widths, home at the rest.
const overflow = [];
for (const w of [360, 390, 768, 1024, 1440, 1920]) {
  const c = await browser.newContext({ viewport: { width: w, height: w < 768 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768 });
  const pg = await c.newPage(); watch(pg, `${w}px`);
  for (const p of (w === 390 || w === 1440) ? paths : ['/']) {
    await pg.goto(BASE + p, { waitUntil: 'load' }); await scrollAll(pg);
    const measure = () => pg.evaluate(() => {
      const W = document.documentElement.clientWidth;
      const inFixed = e => { for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') return true; return false; };
      const bad = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.right > W + 1 && r.width > 0 && !e.closest('[class*="gr"],[class*="tm"],dialog') && !inFixed(e); });
      return { scroll: document.documentElement.scrollWidth > W + 1, el: bad.slice(0, 3).map(e => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`) };
    });
    let o = await measure();
    if (o.scroll) { await pg.waitForTimeout(1200); o = await measure(); } // a reading taken mid-animation settles; a real overflow stays
    if (o.scroll) overflow.push(`${w}px ${p}: ${o.el.join(', ')}`);
    // Full-page shots show every section as a visitor sees it once scrolled to (a full-page capture does not scroll,
    // so reveals are finished first); looks.mjs compares these with earlier sites.
    if (p === '/' && (w === 390 || w === 1440)) {
      // Counting numbers show their real figure (a shot taken mid-count read "2001" for "2015": pipeline/looks.mjs self).
      await pg.evaluate(() => { document.querySelectorAll('[data-reveal]').forEach(e => e.classList.add('is-in', 'rv-done')); document.querySelectorAll('[data-count][data-value]').forEach(e => { e.textContent = e.dataset.value; }); });
      await pg.waitForTimeout(300);
      await pg.screenshot({ path: `${SHOTS}/home-${w}.png`, fullPage: true });
      // The same page with every photo hidden: the design alone (grounds, bands, type, shapes), for looks.mjs. The blurred
      // copy behind a photo shown whole (.has-whole, kit ui.ts) is a photo too.
      await pg.addStyleTag({ content: 'img,video,canvas,iframe,.has-whole::before{opacity:0!important}' }); await pg.waitForTimeout(200);
      await pg.screenshot({ path: `${SHOTS}/home-${w}-plain.png`, fullPage: true });
    }
  }
  await c.close();
}
add('no sideways scrolling at 360-1920 px', !overflow.length, overflow.slice(0, 5).join('; '));

// 3D moment: a WebGL scene ([data-scene]) must mount and draw; a CSS depth layer ([data-depth]) must move with
// the pointer. Either way it must not slow scrolling (next check).
await page.goto(BASE + '/', { waitUntil: 'load' });
let threeD = false, threeWhy = 'no 3D moment on the home page';
if (await page.$('[data-scene]')) {
  await page.locator('[data-scene]').scrollIntoViewIfNeeded();
  const ready = await page.waitForSelector('[data-scene][data-ready="true"]', { timeout: 20000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(2500);
  const drew = ready && (await page.locator('[data-scene] canvas').screenshot({ path: `${SHOTS}/scene.png` })).length > 15000; // a blank canvas compresses to a few KB
  threeD = drew; threeWhy = ready ? (drew ? 'WebGL scene draws' : 'canvas looks blank') : 'scene did not mount';
} else if (await page.$('[data-depth] [data-depth-layer]')) {
  const box = await page.locator('[data-depth]').first().boundingBox();
  const before = await page.locator('[data-depth-layer]').first().evaluate(e => getComputedStyle(e).transform);
  for (let i = 0; i < 12; i++) { await page.mouse.move(box.x + box.width * (0.1 + i * 0.07), box.y + box.height * (0.2 + i * 0.05)); await page.waitForTimeout(40); }
  await page.waitForTimeout(600);
  const after = await page.locator('[data-depth-layer]').first().evaluate(e => getComputedStyle(e).transform);
  threeD = before !== after; threeWhy = threeD ? 'CSS depth layer follows the pointer' : 'depth layer did not move';
}
add('3D moment loads and responds', threeD, threeWhy);

// Reveals: scroll every page like a visitor; every section that fades in must end up visible.
{
  const notShown = [];
  // A fresh tab per page: a reused tab restores its old scroll position on reload and would skip sections.
  // Several pages at once (lib/parallel.mjs), each in its own context.
  const seen = await eachPage(paths, () => browser.newContext({ viewport: { width: 1440, height: 900 } }), async (p, _i, rc) => {
    const rp = await rc.newPage();
    await rp.goto(BASE + p, { waitUntil: 'load' }); await rp.waitForTimeout(400);
    await rp.mouse.move(700, 450);
    const h = await rp.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += 300) { await rp.mouse.wheel(0, 300); await rp.waitForTimeout(90); }
    await rp.waitForTimeout(1800);
    const hidden = await rp.evaluate(() => [...document.querySelectorAll('[data-reveal]')].filter(e => {
      const t = e.dataset.reveal === 'stagger' ? e.firstElementChild : e; return t && Number(getComputedStyle(t).opacity) < 0.9 && e.getBoundingClientRect().height > 0;
    }).map(e => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`));
    await rp.close();
    return hidden.length ? `${p}: ${hidden.slice(0, 3).join(', ')}` : null;
  }, rc => rc.close());
  notShown.push(...seen.filter(Boolean));
  add('every section appears when scrolled to', !notShown.length, notShown.slice(0, 5).join('; '));
}

// Accessibility (axe): no serious or critical problems on home and one inner page.
// Reduced motion for this check, so axe never measures text halfway through a fade-in.
const axeIssues = [];
await page.emulateMedia({ reducedMotion: 'reduce' });
// Home, the main inner pages this site actually has, and one more page (sites differ in which pages exist).
const axePages = [...new Set(['/', '/services', '/about', '/contact', ...paths.filter(p => p !== '/').slice(0, 1)].filter(p => paths.includes(p)))];
for (const p of axePages) {
  await page.goto(BASE + p, { waitUntil: 'load' }); await scrollAll(page);
  await page.addScriptTag({ content: AXE });
  const v = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.filter(x => ['serious', 'critical'].includes(x.impact)).map(x => `${x.id} (${x.nodes.length}): ${x.nodes[0]?.target}`));
  v.forEach(x => axeIssues.push(`${p} ${x}`));
}
await page.emulateMedia({ reducedMotion: 'no-preference' });
add('accessibility: no serious/critical axe issues', !axeIssues.length, axeIssues.slice(0, 6).join('; '));

// Demo chat assistant (mandatory GKB element): opens, answers a contact question from the site's own facts,
// and answers a service question with that service's details.
{
  const cp = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage(); watch(cp, 'chat');
  await cp.goto(BASE + '/', { waitUntil: 'load' });
  let chatOk = false, why = 'no chat button';
  const t = cp.locator('[data-gkb="chat-toggle"]');
  if (await t.isVisible().catch(() => false)) {
    await t.click();
    await cp.waitForSelector('.gkb-chat__msg--bot', { timeout: 8000 }).catch(() => {});
    const ask = async q => { await cp.fill('[data-gkb="chat-input"]', q); await cp.press('[data-gkb="chat-input"]', 'Enter'); await cp.waitForTimeout(300);
      return (await cp.locator('.gkb-chat__msg--bot').last().innerText()).trim(); };
    const phoneAns = await ask('what is your phone number?');
    const svc = site.services.items[0].title;
    const svcAns = await ask(`tell me about ${svc.toLowerCase()}`);
    const priceAns = await ask('how much does it cost?');
    // A price is a rupee sign, "Rs 5..." or "5 lakh"; "rs" must start a word, or an email such as
    // immaculateinteriors7@gmail.com read as "Rs 7" and failed a correct "we quote each project" answer (Immaculate,
    // One Space, Sri Aaradhya, 7-13 Dec 2026, every round).
    const PRICE = /₹|\brs\.?\s?\d|\binr\s?\d|\d+\s?(?:lakh|lac)s?\b/i;
    // Any of their numbers (SRI AARADHYA, run 77, 9 Dec 2026: it answered with their second number, every round).
    const phs = (site.business.phones || []).map(x => String(x).replace(/\D/g, '').slice(-6)).filter(Boolean);
    chatOk = (!phs.length || phs.some(ph => phoneAns.replace(/\D/g, '').includes(ph))) && svcAns.toLowerCase().includes(svc.toLowerCase().slice(0, 12)) && !PRICE.test(priceAns);
    why = chatOk ? 'ok' : `phone: "${phoneAns.slice(0, 80)}" | service: "${svcAns.slice(0, 80)}" | price: "${priceAns.slice(0, 80)}"`;
  }
  add('demo chat assistant opens and answers from site facts', chatOk, why);
  await cp.context().close();
}

// Page transition: click the first inner page in the nav; the new page must arrive (with its heading) without errors.
await page.goto(BASE + '/', { waitUntil: 'load' });
const before = errors.length;
const target = (await page.locator('header nav a[href^="/"]').evaluateAll(as => as.map(a => a.getAttribute('href')))).find(h => h !== '/' && paths.includes(h.replace(/\/$/, '')));
let transOk = false, transWhy = '';
if (target) try {
  // The bar may show the menu button instead of the links (a menu too long for one row): then through that menu.
  const inBar = page.locator(`header nav a[href="${target}"]`).first();
  if (await inBar.isVisible()) await inBar.click({ timeout: 10000 });
  else { await page.locator('[data-menu-toggle]').first().click({ timeout: 10000 }); await page.locator(`[data-menu] a[href="${target}"]`).first().click({ timeout: 10000 }); }
  await page.waitForURL(u => new URL(u).pathname.replace(/\/$/, '') === target.replace(/\/$/, ''), { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1200);
  transOk = new URL(page.url()).pathname.replace(/\/$/, '') === target.replace(/\/$/, '') && (await page.locator('h1').count()) > 0 && errors.length === before;
} catch (e) { transWhy = `could not click it: ${String(e.message).split('\n')[0].slice(0, 120)}`; }
// A one-page site (their site has only a home page: Vemanachary, run 66, 8 Dec 2026) has no page to move to.
if (!target && !paths.some(p => p !== '/')) add('page transition (nav click) works', true, 'one-page site: no inner page to move to');
else add('page transition (nav click) works', transOk, transOk ? `ok (${target})` : transWhy || `url ${page.url()}, wanted ${target || 'an inner page in the menu'}`);

// Navigation reads well (Rainbow went live with "wpr-mega-menu-item-14", "use-of-equipment.jpg (1024×683)", two
// "Home" and two "Projects" links, and labels wrapping onto three lines): at every desktop width the bar shows,
// each top-level label sits on one line, nothing overlaps the logo or the call button or runs off the bar, there
// are at most 8 top-level entries, no label repeats, and every label in the menu and the footer reads as words.
{
  const BAD = /\.(jpe?g|png|webp|gif|svg|pdf)\b|\(\s*\d+\s*[×x]\s*\d+\s*\)|^wpr-|mega-?menu|elementor|^[a-z0-9]+(-[a-z0-9]+){2,}$|^page[- ]?\d+$/i;
  const navFails = [];
  const np = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); watch(np, 'nav');
  for (const w of [1100, 1280, 1440, 1920]) {
    await np.setViewportSize({ width: w, height: 900 });
    await np.goto(BASE + '/', { waitUntil: 'load' }); await np.waitForTimeout(300);
    const n = await np.evaluate(() => {
      const nav = document.querySelector('header nav[aria-label="Main"]');
      if (!nav) return null;
      const r = el => el?.getBoundingClientRect();
      const over = (a, b) => a && b && a.width && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const top = [...nav.querySelectorAll(':scope > ul > li > a')];
      const sub = [...nav.querySelectorAll('ul ul a')];
      const brand = r(document.querySelector('header .nav__brand')), cta = r(document.querySelector('header .nav__cta'));
      const bar = r(document.querySelector('header'));
      return {
        shown: nav.getBoundingClientRect().width > 0, // else the bar shows the menu button at this width
        top: top.map(a => { const b = r(a), lh = parseFloat(getComputedStyle(a).lineHeight) || parseFloat(getComputedStyle(a).fontSize) * 1.2;
          return { label: a.textContent.trim(), wraps: b.height > lh * 1.6 + 20, hitsLogo: over(b, brand), hitsCta: over(b, cta), off: b.right > innerWidth || b.left < 0 }; }),
        sub: sub.map(a => a.textContent.trim()),
        footer: [...document.querySelectorAll('footer a[href^="/"]')].map(a => a.textContent.trim()).filter(Boolean),
        tall: bar && bar.height > 140,
      };
    });
    if (!n) continue;
    const at = `${w}px`;
    // On a desktop screen the menu itself shows; the menu button is for phones and tablets (and a squeezed laptop).
    if (w >= 1280 && !n.shown) navFails.push(`${at}: the menu does not fit (only the menu button shows on a desktop screen)`);
    for (const t of n.shown ? n.top : []) {
      if (t.wraps) navFails.push(`${at}: "${t.label}" wraps onto more than one line`);
      if (t.hitsLogo || t.hitsCta) navFails.push(`${at}: "${t.label}" overlaps the ${t.hitsLogo ? 'logo' : 'call button'}`);
      if (t.off) navFails.push(`${at}: "${t.label}" runs off the screen`);
    }
    if (n.tall) navFails.push(`${at}: the header is taller than 140 px (the menu does not fit one row)`);
    if (w === 1440) {
      if (n.top.length > 8) navFails.push(`${n.top.length} top-level menu entries (at most 8)`);
      const all = [...n.top.map(t => t.label), ...n.sub];
      const dup = [...new Set(n.top.map(t => t.label.toLowerCase()).filter((l, i, a) => a.indexOf(l) !== i))];
      if (dup.length) navFails.push(`repeated menu labels: ${dup.join(', ')}`);
      // Top bar: short words; dropdown and footer entries may be longer page names, never sentences.
      const bad = [...new Set([...n.top.map(t => t.label).filter(l => l.length > 28), ...[...all, ...n.footer].filter(l => BAD.test(l) || l.length > 48)])];
      if (bad.length) navFails.push(`labels that are not words: ${bad.map(l => `"${l}"`).join(', ')}`);
    }
  }
  // Phones and tablets (as devices: touch, mobile viewport): the menu button shows, opens a menu with every page
  // link visible, and closes again.
  for (const [w, h] of [[390, 844], [768, 1024]]) {
    const mp = await (await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: true })).newPage(); watch(mp, `${w}px`);
    const dev = w < 768 ? 'phone' : 'tablet';
    try {
      await mp.goto(BASE + '/', { waitUntil: 'load' }); await mp.waitForTimeout(400);
      const btn = mp.locator('[data-menu-toggle]').first();
      if (!(await btn.isVisible().catch(() => false))) { navFails.push(`${w}px: no menu button on a ${dev}`); continue; }
      if (await mp.locator('header nav[aria-label="Main"]').isVisible().catch(() => false)) navFails.push(`${w}px: the desktop menu shows on a ${dev}`);
      // A real tap (it fails when something covers the button, as the open menu once did).
      const tap = () => btn.tap({ timeout: 5000 });
      await tap(); await mp.waitForTimeout(500);
      // Every link is really usable: the first sits below the bar and is what a finger hits at its spot (not hidden
      // behind the bar, as when a long centred menu pushed Home and About above the screen), and scrolling the menu
      // reaches the last one the same way.
      const open = await mp.evaluate(async () => {
        const m = document.querySelector('[data-menu]'); const links = m ? [...m.querySelectorAll('a[href^="/"]')] : [];
        const bar = document.querySelector('[data-nav-bar]')?.getBoundingClientRect().bottom || 0;
        // The first line box of the link: a link wrapping onto two lines has a gap between its lines.
        const hit = a => { const r = a.getClientRects()[0] || a.getBoundingClientRect(); const el = document.elementFromPoint(r.left + Math.min(r.width / 2, 20), r.top + r.height / 2); return r.top >= bar - 1 && r.bottom <= innerHeight + 1 && (el === a || a.contains(el)); };
        if (!m?.hasAttribute('data-open') || !links.length) return { open: false };
        m.scrollTop = 0; await new Promise(r => setTimeout(r, 100));
        const first = hit(links[0]);
        links.at(-1).scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 150));
        const last = hit(links.at(-1)); m.scrollTop = 0;
        return { open: true, links: links.length, first, last, firstText: links[0].textContent.trim(), lastText: links.at(-1).textContent.trim() };
      });
      if (!open.open) navFails.push(`${w}px: the menu button does not open the menu on a ${dev}`);
      else {
        if (!open.first) navFails.push(`${w}px: the first menu link ("${open.firstText}") is hidden or behind the bar on a ${dev}`);
        if (!open.last) navFails.push(`${w}px: the last menu link ("${open.lastText}") cannot be reached on a ${dev}`);
      }
      try { await tap(); } catch { navFails.push(`${w}px: the menu button cannot be tapped again to close the menu on a ${dev} (something covers it)`); }
      await mp.waitForTimeout(300);
      if (await mp.evaluate(() => document.querySelector('[data-menu]')?.hasAttribute('data-open'))) navFails.push(`${w}px: the menu does not close again on a ${dev}`);
    } catch (e) { navFails.push(`${w}px: the ${dev} menu could not be used: ${String(e.message).split('\n')[0].slice(0, 120)}`); }
    finally { await mp.context().close(); }
  }
  const uniq = [...new Set(navFails)];
  add('navigation reads well (one row, no overlaps, no repeats, real labels)', !uniq.length, uniq.slice(0, 8).join(' | '));
}


// Weight and speed of the home page (desktop, local network; real-world numbers come from Lighthouse in CI).
const perfPage = await (await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })).newPage(); // a real phone: touch, so no 3D layer
const cdp = await perfPage.context().newCDPSession(perfPage);
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8 * 4, uploadThroughput: 750e3 / 8 });
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
let bytes = 0, js = 0;
perfPage.on('response', async r => { const len = Number(r.headers()['content-length'] || 0) || (await r.body().catch(() => Buffer.alloc(0))).length; bytes += len; if (/\.js$/.test(r.url())) js += len; });
await perfPage.goto(BASE + '/', { waitUntil: 'load' });
await perfPage.waitForTimeout(3000);
const readLcp = () => perfPage.evaluate(() => new Promise(r => { new PerformanceObserver(l => { const e = l.getEntries(); r(e[e.length - 1]?.startTime || 0); }).observe({ type: 'largest-contentful-paint', buffered: true }); setTimeout(() => r(0), 2000); }));
let lcp = await readLcp();
// Lighthouse runs at the same time and can steal CPU from this throttled page: a slow first reading is
// measured once more (cold cache) and the better of the two counts.
if (!(lcp > 0 && lcp < 2500)) {
  await cdp.send('Network.clearBrowserCache'); bytes = 0; js = 0;
  await perfPage.goto(BASE + '/?again', { waitUntil: 'load' }); await perfPage.waitForTimeout(3000);
  const again = await readLcp(); if (again > 0 && (lcp === 0 || again < lcp)) lcp = again;
}
if (TIMED) add('home: LCP under 2.5 s on a throttled phone', lcp > 0 && lcp < 2500, `LCP ${(lcp / 1000).toFixed(2)} s, ${(bytes / 1024).toFixed(0)} KB loaded before scrolling (${(js / 1024).toFixed(0)} KB JS)`);

const llms = await (await fetch(BASE + '/llms.txt')).text().catch(() => '');
add('llms.txt describes the business', llms.includes(site.business.name) && llms.includes('unofficial redesign concept'), `${llms.length} chars`);

// Every component on every page, end to end (pipeline/ui-checks.mjs): frames and sections filled, map pin, phone layers,
// dropdowns, carousels, rails, tabs, filters, accordions, lightbox, video, form, contact links, titles, 404, weight.
await uiChecks({ browser, BASE, paths, site, add, watch });
add('no console or network errors', !errors.length, errors.slice(0, 6).join(' | '));
const chromePath = chromium.executablePath();
await browser.close();

// Smoothness (after the main browser has closed, so nothing else is animating): scroll the home page with the mouse wheel on desktop and time every frame.
if (TIMED) {
  // Own browser with default (GPU-style) compositing: the main one runs software WebGL (swiftshader) for the 3D
  // check, which makes every composited frame slow and would make this measurement meaningless.
  const sb = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined, args: NO_GPU });
  const sp = await (await sb.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await sp.goto(BASE + '/', { waitUntil: 'load' }); await sp.waitForTimeout(2500);
  await sp.evaluate(() => { window.__f = []; let last = performance.now(); const loop = n => { window.__f.push(n - last); last = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
  await sp.mouse.move(700, 450);
  for (let i = 0; i < 50; i++) { await sp.mouse.wheel(0, 140); await sp.waitForTimeout(60); }
  await sp.waitForTimeout(800);
  const f = await sp.evaluate(() => window.__f.slice(5));
  const slow = f.filter(x => x > 50).length, s95 = [...f].sort((x, y) => x - y)[Math.floor(f.length * 0.95)];
  add('smooth scrolling (home page, mouse wheel)', slow <= f.length * 0.05, `${f.length} frames, 95th percentile ${s95.toFixed(1)} ms, ${slow} over 50 ms`);
  await sb.close();
}

// Lighthouse (mobile, same tool and settings as the audit of their current site), so the email can compare
// like with like. SEO is not scored: concept sites are noindex on purpose.
let lighthouse = null;
if (TIMED) try {
  // Async on purpose: the local server runs in this process and must keep answering while Lighthouse loads pages.
  const { execFile } = await import('node:child_process');
  const run = (...a) => new Promise((ok, bad) => execFile(...a, (e, so, se) => e ? bad(new Error(`${e.message}
${se}`.slice(0, 600))) : ok(so)));
  const out = 'out/build/lighthouse.json';
  const once = async () => {
    await run(process.execPath, [require.resolve('lighthouse/cli/index.js'), BASE + '/', '--quiet', '--output=json', `--output-path=${out}`,
      '--only-categories=performance,accessibility,best-practices', '--chrome-flags=--headless=new --no-sandbox'],
      { env: { ...process.env, CHROME_PATH: chromePath }, timeout: 240000 });
    const lh = JSON.parse(fs.readFileSync(out, 'utf8'));
    return { perf: Math.round(lh.categories.performance.score * 100), a11y: Math.round(lh.categories.accessibility.score * 100), bp: Math.round(lh.categories['best-practices'].score * 100),
      lcp_s: +(lh.audits['largest-contentful-paint'].numericValue / 1000).toFixed(1), cls: +lh.audits['cumulative-layout-shift'].numericValue.toFixed(3),
      tbt_ms: Math.round(lh.audits['total-blocking-time'].numericValue), weight_kb: Math.round(lh.audits['total-byte-weight'].numericValue / 1024) };
  };
  // Lighthouse itself sometimes crashes (Chrome start-up or temp-folder clean-up on a busy machine): one more try.
  const safe = () => once().catch(e => { console.log(`Lighthouse crashed (${String(e.message).split('\n').pop().slice(0, 120)}): running it once more`); return once(); });
  // Scores move many points between runs on a busy machine (the same build: 61 and 89): three runs, and the run with
  // the median performance counts (all three recorded). One noisy run neither fails nor passes a site.
  const runs = [await safe(), await safe(), await safe()].sort((a, b) => a.perf - b.perf);
  lighthouse = { ...runs[1], runs: runs.map(r => r.perf) };
  // (kept: out/build/lighthouse.json, for debugging)
  add('Lighthouse mobile: performance 80+, accessibility 90+', lighthouse.perf >= 80 && lighthouse.a11y >= 90, JSON.stringify(lighthouse));
} catch (e) { add('Lighthouse mobile ran', false, String(e.message || e).slice(0, 300)); }
server.close();
const passed = results.every(r => r.pass);
fs.writeFileSync(process.env.VERIFY_OUT || 'out/build/verify.json', JSON.stringify({ passed, at: new Date().toISOString(), url: REMOTE || undefined, lighthouse, results }, null, 1));
console.log(passed ? '\nALL CHECKS PASSED' : `\n${results.filter(r => !r.pass).length} CHECK(S) FAILED`);
process.exit(passed ? 0 : 1);
