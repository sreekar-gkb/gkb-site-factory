// Step 1b of the pipeline: record what the business's CURRENT site looks like, so the new site can be
// judged against it. Full-page screenshots of every harvested page (desktop 1440 and phone 390), plus a
// section inventory per page: each visible block, its background, and what it contains.
// Polite: one page at a time, a few seconds apart.
// Usage: node pipeline/original.mjs     writes out/build/original/<page>-desktop.png, -phone.png, inventory.json
import fs from 'node:fs';
import { chromium } from 'playwright';

const sources = JSON.parse(fs.readFileSync('out/build/sources.json', 'utf8')).pages;
const OUT = 'out/build/original';
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ headless: true });
const inventory = [];

for (const [i, p] of sources.entries()) {
  const name = (p.path === '/' ? 'home' : p.path.slice(1).replace(/[^a-z0-9]+/gi, '-')).slice(0, 40);
  for (const [kind, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp, isMobile: kind === 'phone', hasTouch: kind === 'phone' });
    const page = await ctx.newPage();
    try {
      await page.goto(p.source_url, { waitUntil: 'networkidle', timeout: 60000 });
      // Scroll through once so lazy images and scroll animations have run.
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } scrollTo(0, 0); });
      await sleep(1500);
      await page.screenshot({ path: `${OUT}/${String(i).padStart(2, '0')}-${name}-${kind}.png`, fullPage: true });
      if (kind === 'desktop') {
        const sections = await page.evaluate(() => {
          const out = [];
          const blocks = [...document.querySelectorAll('header, nav, section, footer, main > div, body > div > div, [class*="section"], [class*="banner"], [class*="slider"]')]
            .filter(e => { const r = e.getBoundingClientRect(); return r.height > 80 && r.width > 600; });
          const seen = new Set();
          for (const e of blocks) {
            if ([...seen].some(s => s.contains(e))) continue;
            seen.add(e);
            const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
            out.push({
              tag: e.tagName.toLowerCase(), cls: (e.className && e.className.baseVal === undefined ? e.className : '').toString().slice(0, 60),
              top: Math.round(r.top + scrollY), height: Math.round(r.height), bg: cs.backgroundColor, bgImage: cs.backgroundImage !== 'none',
              heading: e.querySelector('h1,h2,h3')?.textContent.trim().slice(0, 80) || '',
              images: e.querySelectorAll('img').length, buttons: [...e.querySelectorAll('a.btn, button, a[class*="btn"], a[href^="tel:"], a[href*="wa.me"]')].map(b => b.textContent.trim()).filter(Boolean).slice(0, 6),
              forms: e.querySelectorAll('form').length, iframes: e.querySelectorAll('iframe').length,
              carousel: !!e.querySelector('[class*="carousel"],[class*="slick"],[class*="swiper"],[class*="owl"]'),
            });
          }
          const fixed = [...document.querySelectorAll('body *')].filter(el => ['fixed', 'sticky'].includes(getComputedStyle(el).position) && el.getBoundingClientRect().height > 20)
            .map(el => ({ tag: el.tagName.toLowerCase(), text: el.textContent.trim().slice(0, 60), cls: String(el.className).slice(0, 40) })).slice(0, 8);
          return { sections: out.sort((a, b) => a.top - b.top), fixed, height: document.body.scrollHeight, fonts: [...new Set([...document.querySelectorAll('h1,h2,p,a')].map(e => getComputedStyle(e).fontFamily.split(',')[0]))].slice(0, 4) };
        });
        inventory.push({ path: p.path, url: p.source_url, name, ...sections });
      }
    } catch (e) { inventory.push({ path: p.path, url: p.source_url, error: e.message.slice(0, 200) }); }
    await ctx.close();
    await sleep(3000 + Math.random() * 2000);
  }
}
await browser.close();
fs.writeFileSync(`${OUT}/inventory.json`, JSON.stringify(inventory, null, 1));
console.log(`Original site recorded: ${sources.length} pages, screenshots in ${OUT}`);
