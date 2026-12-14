// Side-by-side comparison of the new site against the business's original site, page by page.
// Takes full-page screenshots of the built site (desktop 1440, phone 390) and places each one next to the
// matching original screenshot from pipeline/original.mjs. Output: out/build/compare/<page>-<desktop|phone>.png
// Usage: node pipeline/compare.mjs
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import sharp from 'sharp';
import { chromium } from 'playwright';

const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const DIST = path.resolve('out/sites', T.project, 'dist');
const ORIG = 'out/build/original', OUT = 'out/build/compare';
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) fs.rmSync(path.join(OUT, f), { force: true });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, r));
const BASE = `http://127.0.0.1:${server.address().port}`;

// New page -> original screenshot names to try, in order (original.mjs names files NN-<path>-<kind>.png).
const pages = [['/', ['home']], ['/about', ['about']], ['/products', ['products']], ['/services', ['services']],
  ['/services/wall-paneling', ['wall-paneling']], ['/process', ['our-20process', 'process']], ['/careers', ['careers']],
  ['/gallery', ['portfolio', 'gallery', 'recent-projects']], ['/clients', ['clients']], ['/team', ['team']], ['/news', ['news-events', 'news']],
  ['/blog', ['blog']], ['/contact', ['contact']]]
  .filter(([p]) => fs.existsSync(path.join(DIST, p, 'index.html')) && !fs.readFileSync(path.join(DIST, p, 'index.html'), 'utf8').includes('http-equiv="refresh"'))
  .map(([p, keys]) => [p, keys]);
const origFiles = fs.existsSync(ORIG) ? fs.readdirSync(ORIG) : [];
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const [kind, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: kind === 'phone', hasTouch: kind === 'phone' });
  const page = await ctx.newPage();
  for (const [p, keys] of pages) {
    const key = keys[0];
    await page.goto(BASE + p, { waitUntil: 'load' });
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += 300) { scrollTo(0, y); await new Promise(r => setTimeout(r, 90)); }
      document.querySelectorAll('img, iframe').forEach(i => { i.loading = 'eager'; });
      await Promise.race([Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))), new Promise(r => setTimeout(r, 6000))]);
      scrollTo(0, 0);
      document.querySelectorAll('[data-reveal]').forEach(e => e.classList.add('is-in', 'rv-done'));
      // Fixed overlays (GKB badge, chat button, phone bar) would sit over content in a full-page capture.
      document.querySelectorAll('[data-gkb="watermark"], [data-gkb="chatbot"], .mbar').forEach(e => { e.style.display = 'none'; });
      // Sticky blocks sit where a visitor at the top of the page sees them, and every photo is decoded before the
      // capture: a full-page capture painted the photos of a sticky column as empty frames (Vicky Infra's About,
      // dry run 152, 14 Dec 2026), and both design reviewers then held the site for "empty placeholder boxes".
      for (const e of document.querySelectorAll('main *')) if (getComputedStyle(e).position === 'sticky') { e.style.position = 'relative'; e.style.top = 'auto'; }
      await Promise.all([...document.images].map(i => i.decode().catch(() => {})));
    });
    await page.waitForTimeout(1200);
    if (await page.$('iframe')) await page.waitForTimeout(4000);
    const mine = await page.screenshot({ fullPage: true });
    const orig = keys.map(k => origFiles.find(f => new RegExp(`^\\d+-${k}-${kind}\\.png$`).test(f))).find(Boolean);
    const name = p === '/' ? 'home' : p.slice(1).replace(/\//g, '-');
    const W = kind === 'desktop' ? 720 : 390;
    const a = orig ? await sharp(path.join(ORIG, orig)).resize({ width: W }).png().toBuffer() : null;
    const b = await sharp(mine).resize({ width: W }).png().toBuffer();
    const [ha, hb] = [a ? (await sharp(a).metadata()).height : 0, (await sharp(b).metadata()).height];
    const H = Math.max(ha, hb) + 60;
    const label = (text, x) => ({ input: Buffer.from(`<svg width="${W}" height="50"><text x="10" y="32" font-family="Arial" font-size="22" font-weight="bold" fill="#222">${text}</text></svg>`), left: x, top: 5 });
    const comps = [label('BEFORE (their site)', 0), label('AFTER (concept)', W + 30), { input: b, left: W + 30, top: 60 }];
    if (a) comps.push({ input: a, left: 0, top: 60 });
    await sharp({ create: { width: W * 2 + 30, height: H, channels: 3, background: '#ffffff' } }).composite(comps).png().toFile(`${OUT}/${name}-${kind}.png`);
  }
  await ctx.close();
}
await browser.close(); server.close();
console.log(`Comparisons written to ${OUT}: ${pages.length} pages x desktop/phone`);
