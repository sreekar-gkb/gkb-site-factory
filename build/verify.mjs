// Runtime verification of a built concept site (served by `next start`). Every check is evidence-based;
// failures carry the design file most likely responsible so the fixer can target it.
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const WIDTHS = [320, 375, 390, 768, 1024, 1440, 1920];
const norm = s => (s || '').toLowerCase().replace(/[‘’“”"'`]/g, '').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();

/** Which design file owns a CSS class (by the class names each file uses). */
function ownerOf(dir, classes) {
  const files = ['Nav.tsx', 'Hero.tsx', 'Section.tsx', 'Gallery.tsx', 'Close.tsx', 'Scene.tsx'];
  for (const c of classes) for (const f of files) {
    const src = fs.readFileSync(`${dir}/src/design/${f}`, 'utf8');
    if (c && src.includes(c)) return f;
  }
  return 'theme.css';
}

export async function verify({ dir, base, site, previous = [] }) {
  const results = [];
  const add = (check, pass, details, file) => results.push({ check, pass, details, file });
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const watch = (page, where) => {
    page.on('console', m => { if (m.type() === 'error' && !/favicon|Download the React DevTools/i.test(m.text())) errors.push(`${where}: console: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', e => errors.push(`${where}: page error: ${String(e.stack || e).slice(0, 500)}`));
  };
  // Scrolls the page to trigger lazy content. Never throws: if the page navigates mid-scroll, wait and retry once.
  const scrollAll = async page => { for (let t = 0; t < 2; t++) { try { await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {}); await scrollOnce(page); return; } catch { await page.waitForTimeout(1500); } } };
  const scrollOnce = page => page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } scrollTo(0, document.documentElement.scrollHeight); await new Promise(r => setTimeout(r, 600)); scrollTo(0, 0); });

  // ---- 1. every page: status, noindex, mandatory GKB elements, text, images, links ----
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage(); watch(page, 'desktop');
  let allText = '';
  const seenImgs = new Map(); // id -> ok
  const internalLinks = new Set();
  const navHrefs = new Set();
  for (const p of site.pages.concat([{ path: '/thanks', title: 'Thanks', label: 'Thanks', blocks: [] }])) {
    const resp = await page.goto(base + p.path, { waitUntil: 'networkidle', timeout: 60000 }).catch(e => { add(`page ${p.path} loads`, false, e.message); return null; });
    if (!resp) continue;
    if (resp.status() !== 200) { add(`page ${p.path} loads`, false, `HTTP ${resp.status()}`); continue; }
    await scrollAll(page);
    // Lazy images inside sideways carousels or closed tabs never enter the viewport during a vertical scroll.
    // Force them to load so "broken" means the file really failed, not "not requested yet".
    await page.evaluate(async () => {
      const imgs = [...document.querySelectorAll('img[data-media-id]')];
      imgs.forEach(i => { i.loading = 'eager'; });
      await Promise.race([Promise.all(imgs.map(i => i.complete ? null : new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))), new Promise(r => setTimeout(r, 15000))]);
    }).catch(() => {});
    const d = await page.evaluate(() => {
      const q = s => document.querySelector(s);
      const vis = el => { if (!el) return false; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
      return {
        robots: q('meta[name="robots"]')?.getAttribute('content') || '',
        strip: q('[data-gkb="strip"]')?.textContent || '', stripVis: vis(q('[data-gkb="strip"]')),
        wm: q('[data-gkb="watermark"]')?.getAttribute('href') || '',
        credit: q('[data-gkb="credit"]')?.textContent || '', creditVis: vis(q('[data-gkb="credit"]')),
        gkbLogo: [...document.querySelectorAll('.gkb-logo img')].every(i => i.complete ? i.naturalWidth > 0 : true) && document.querySelectorAll('.gkb-logo img').length >= 1,
        chat: !!q('[data-gkb="chat-toggle"]'),
        text: document.body.innerText,
        imgs: [...document.querySelectorAll('[data-media-id]')].map(i => ({ id: i.getAttribute('data-media-id'), ok: i.complete && i.naturalWidth > 0, vis: vis(i) })),
        links: [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')).filter(h => h.startsWith('/')),
        nav: [...document.querySelectorAll('nav a[href]')].map(a => a.getAttribute('href')),
      };
    });
    const header = resp.headers()['x-robots-tag'] || '';
    if (!/noindex/i.test(d.robots) || !/noindex/i.test(header)) add(`noindex on ${p.path}`, false, `meta "${d.robots}", header "${header}"`, 'theme.css');
    if (!/Unofficial redesign concept by GKB Labs/i.test(d.strip) || !d.stripVis) add(`concept strip on ${p.path}`, false, 'missing or hidden', 'theme.css');
    if (d.wm !== 'tel:+917595022726') add(`GKB watermark on ${p.path}`, false, 'missing', 'theme.css');
    if (!/Talk to our expert/i.test(d.credit) || !/\+91 75950 22726/.test(d.credit) || !d.creditVis) add(`GKB footer credit on ${p.path}`, false, 'missing or hidden', 'theme.css');
    if (!d.gkbLogo) add(`GKB logo loads on ${p.path}`, false, 'logo image missing or broken', 'theme.css');
    if (!d.chat) add(`chatbot on ${p.path}`, false, 'missing', 'theme.css');
    allText += '\n' + d.text;
    for (const i of d.imgs) { const prev = seenImgs.get(i.id); if (!prev || (!prev.ok && i.ok) || (!prev.vis && i.vis)) seenImgs.set(i.id, i); }
    d.links.forEach(l => internalLinks.add(l.split('#')[0].split('?')[0] || '/'));
    if (p.path === '/') d.nav.forEach(h => navHrefs.add(h));
  }
  const pageFails = results.filter(r => !r.pass && /^page .* loads$/.test(r.check)).length;
  add('noindex + GKB strip/watermark/credit/logo/chatbot on every page', !pageFails && !results.some(r => /^(noindex|concept strip|GKB|chatbot)/.test(r.check) && !r.pass),
    pageFails ? `${pageFails} page(s) did not load, so they could not be checked` : 'all pages', 'theme.css');

  // ---- 2. all images present, loading and visible ----
  const need = site.images.map(i => i.id).concat(site.logo ? ['logo'] : []);
  const missing = need.filter(id => !seenImgs.has(id));
  const broken = need.filter(id => seenImgs.has(id) && !seenImgs.get(id).ok);
  const hidden = need.filter(id => seenImgs.has(id) && seenImgs.get(id).ok && !seenImgs.get(id).vis);
  add(`all ${need.length} original images rendered, loading and visible`, !missing.length && !broken.length && !hidden.length,
    `missing ${missing.length}${missing.length ? ' (' + missing.slice(0, 20).join(', ') + ')' : ''}; broken ${broken.length}${broken.length ? ' (' + broken.slice(0, 20).join(', ') + ': the <img> src does not load; keep the src exactly as the Img component / img() helper returns it)' : ''}; hidden ${hidden.length}${hidden.length ? ' (' + hidden.slice(0, 20).join(', ') + ')' : ''}`, 'Gallery.tsx');

  // ---- 3. all original text present ----
  const T = norm(allText);
  const req = [];
  const pushB = (b, where) => { if (b.t === 'list') b.items.forEach(x => req.push([x, where])); else if (b.t !== 'img') req.push([b.text, where]); };
  site.pages.forEach(p => p.blocks.forEach(b => pushB(b, p.path)));
  site.footer.forEach(b => pushB(b, 'footer'));
  const bz = site.business;
  [...bz.phones, ...bz.emails, bz.address, bz.hours].filter(Boolean).forEach(x => req.push([x, 'contact']));
  const missText = req.filter(([t]) => !T.includes(norm(t)));
  add(`all ${req.length} original text blocks and contact facts present`, !missText.length,
    missText.length ? `missing ${missText.length}: ` + missText.slice(0, 12).map(([t, w]) => `[${w}] "${t.slice(0, 80)}"`).join('; ') : 'all present',
    missText.some(([, w]) => w === 'footer' || w === 'contact') ? 'Close.tsx' : 'Section.tsx');

  // ---- 4. navigation reaches every page; internal links resolve ----
  const unreachable = site.pages.map(p => p.path).filter(pth => pth !== '/' && !navHrefs.has(pth));
  add('every page reachable from the main navigation', !unreachable.length, unreachable.length ? 'not in nav: ' + unreachable.join(', ') : 'ok', 'Nav.tsx');
  const known = new Set(site.pages.map(p => p.path).concat(['/thanks']));
  const badLinks = [...internalLinks].filter(l => !known.has(l.replace(/\/$/, '') || '/') && !l.startsWith('/media/') && !l.startsWith('/gkb/'));
  add('no broken internal links', !badLinks.length, badLinks.length ? badLinks.join(', ') : 'ok', 'Nav.tsx');

  // ---- 5. widths: overflow + 3D on home; overflow on every page at phone/desktop ----
  const overflowFails = [], sceneFails = [];
  for (const w of WIDTHS) {
    const c = await browser.newContext({ viewport: { width: w, height: w < 768 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: 1 });
    const pg = await c.newPage(); watch(pg, `${w}px`);
    const paths = (w === 390 || w === 1440) ? site.pages.map(p => p.path) : ['/'];
    for (const pth of paths) {
      await pg.goto(base + pth, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
      await scrollAll(pg);
      const o = await pg.evaluate(() => {
        const vw = document.documentElement.clientWidth, sw = document.documentElement.scrollWidth;
        const culprits = sw > vw + 1 ? [...document.querySelectorAll('body *')].filter(el => { const r = el.getBoundingClientRect(); return r.right > vw + 1 && r.width > 0 && getComputedStyle(el).position !== 'fixed'; }).slice(0, 5).map(el => `${el.tagName.toLowerCase()}.${(typeof el.className === 'string' ? el.className : '').split(' ').join('.')}`) : [];
        return { vw, sw, culprits };
      });
      if (o.sw > o.vw + 1) overflowFails.push(`${pth} at ${w}px: page ${o.sw}px wide in ${o.vw}px (${o.culprits.join(', ')})`);
      if (pth === '/') {
        const box = await pg.locator('.hero__scene canvas').first().boundingBox().catch(() => null);
        if (!box || box.width < 50 || box.height < 50) sceneFails.push(`${w}px: no visible 3D canvas in .hero__scene`);
        else {
          await pg.waitForTimeout(1200);
          const shot = await pg.screenshot({ clip: { x: box.x, y: box.y, width: Math.min(box.width, w), height: Math.min(box.height, 700) } }).catch(() => null);
          if (shot) { const st = await sharp(shot).stats(); const sd = st.channels.slice(0, 3).reduce((n, ch) => n + ch.stdev, 0) / 3; if (sd < 2) sceneFails.push(`${w}px: 3D canvas is blank (uniform colour)`); }
        }
      }
    }
    if (w === 390) { // phone screenshot for the report
      await pg.goto(base + '/', { waitUntil: 'networkidle' }).catch(() => {}); await pg.waitForTimeout(1500);
      await pg.screenshot({ path: 'out/build/after-phone.jpg', type: 'jpeg', quality: 70 });
    }
    if (w === 1440) {
      await pg.goto(base + '/', { waitUntil: 'networkidle' }).catch(() => {}); await pg.waitForTimeout(1500);
      await pg.screenshot({ path: 'out/build/after.jpg', type: 'jpeg', quality: 70 });
    }
    await c.close();
  }
  const ovClasses = overflowFails.join(' ').match(/\.[a-z][\w-]*/gi)?.map(c => c.slice(1)) || [];
  add('no horizontal overflow at 320-1920px', !overflowFails.length, overflowFails.slice(0, 8).join('; ') || 'ok', ownerOf(dir, ovClasses));
  add('3D scene visible and drawing on phone and desktop', !sceneFails.length, sceneFails.join('; ') || 'ok', 'Scene.tsx');

  // ---- 6. chatbot answers; demo form reaches /thanks ----
  const chatOk = await page.goto(base + '/', { waitUntil: 'networkidle' }).then(async () => {
    await page.click('[data-gkb="chat-toggle"]');
    const before = await page.locator('.gkb-chat__msg').count();
    await page.fill('[data-gkb="chat-input"]', 'where are you located');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    return (await page.locator('.gkb-chat__msg').count()) >= before + 2;
  }).catch(() => false);
  add('chatbot opens and answers', chatOk, chatOk ? 'ok' : 'no reply', 'theme.css');
  const formOk = await page.goto(base + '/', { waitUntil: 'networkidle' }).then(async () => {
    const f = page.locator('[data-gkb="enquiry-form"]');
    await f.locator('input[name="name"]').fill('Test'); await f.locator('input[name="phone"]').fill('9000000000');
    await f.locator('button[type="submit"]').click();
    await page.waitForURL('**/thanks', { timeout: 10000 }); return true;
  }).catch(() => false);
  add('demo enquiry form submits to the thank-you page (stores nothing)', formOk, formOk ? 'ok' : 'did not reach /thanks', 'Close.tsx');

  // ---- 7. accessibility (axe): no critical or serious violations outside the fixed GKB elements ----
  const axeFails = [];
  const contrastNodes = []; // {sel, fg, bg, need} for the automatic colour repair in make.mjs
  for (const pth of site.pages.slice(0, 6).map(p => p.path)) {
    await page.goto(base + pth, { waitUntil: 'networkidle' }).catch(() => {});
    await scrollAll(page);
    try {
      await page.addScriptTag({ content: AXE });
      const r = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations
        .filter(v => v.impact === 'critical' || v.impact === 'serious')
        .map(v => ({ id: v.id, impact: v.impact, targets: v.nodes.map(n => {
          const t = n.target.join(' ');
          // Give the fixer what it needs: the measured colours and where the element sits (ancestor classes).
          const c = (n.any || []).find(a => a.data && a.data.fgColor)?.data;
          let path = '';
          try { let el = document.querySelector(t); const chain = []; while (el && el !== document.body && chain.length < 5) { if (el.className && typeof el.className === 'string') chain.unshift(el.tagName.toLowerCase() + '.' + el.className.trim().split(/\s+/).join('.')); el = el.parentElement; } path = chain.join(' > '); } catch { /* bad selector */ }
          return t + (c ? ` [text ${c.fgColor} on background ${c.bgColor} = ${c.contrastRatio}:1, needs ${c.expectedContrastRatio}]` : '') + (path ? ` (inside ${path})` : '');
        }).filter(t => !/gkb-/.test(t.split(' [')[0])).slice(0, 4) }))
        .filter(v => v.targets.length));
      r.forEach(v => axeFails.push(`${pth}: ${v.impact} ${v.id} at ${v.targets.join(' | ')}`));
      contrastNodes.push(...await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['color-contrast'], resultTypes: ['violations'] })).violations
        .flatMap(v => v.nodes).map(n => ({ sel: n.target.join(' '), ...((n.any || []).find(a => a.data && a.data.fgColor)?.data || {}) }))
        .filter(n => n.fgColor && n.bgColor && !/gkb-/.test(n.sel))
        .map(n => ({ sel: n.sel, fg: n.fgColor, bg: n.bgColor, need: parseFloat(n.expectedContrastRatio) || 4.5 }))));
    } catch (e) { axeFails.push(`${pth}: could not run the accessibility scan (${e.message.split('\n')[0]}); the page may be navigating on its own`); }
  }
  const axeClasses = axeFails.join(' ').match(/\.[a-z][\w-]*/gi)?.map(c => c.slice(1)) || [];
  add('accessibility: no critical/serious axe violations', !axeFails.length, axeFails.slice(0, 10).join('; ') || 'ok', axeFails.some(f => /color-contrast/.test(f)) ? 'theme.css' : ownerOf(dir, axeClasses));
  if (contrastNodes.length) results[results.length - 1].contrast = contrastNodes;

  // ---- 8. console / runtime errors anywhere ----
  const uniqErr = [...new Set(errors)];
  const errFile = uniqErr.some(e => /three|webgl|r3f|canvas|fiber/i.test(e)) ? 'Scene.tsx' : uniqErr.some(e => /gsap|scrolltrigger|lenis/i.test(e)) ? 'Motion.tsx'
    : (uniqErr.join(' ').match(/design\/(\w+\.tsx)/) || [])[1] || 'Hero.tsx';
  add('zero console and runtime errors (all pages, all widths)', !uniqErr.length, uniqErr.slice(0, 8).join(' || ') || 'ok', errFile);

  // ---- 9. uniqueness: first screen must not look like any earlier redesign ----
  const dh = async buf => { const px = await sharp(buf).grayscale().resize(17, 16, { fit: 'fill' }).raw().toBuffer(); let bits = ''; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bits += px[y * 17 + x] > px[y * 17 + x + 1] ? 1 : 0; return bits; };
  if (fs.existsSync('out/build/after.jpg')) {
    const mine = await dh(fs.readFileSync('out/build/after.jpg'));
    const sims = [];
    for (const prev of previous) {
      const c = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const pg = await c.newPage();
      try { await pg.goto(prev.url, { waitUntil: 'networkidle', timeout: 60000 }); await pg.waitForTimeout(1500); const s = await pg.screenshot(); const h = await dh(s); let d = 0; for (let i = 0; i < 256; i++) d += mine[i] !== h[i]; sims.push({ site: prev.name, distance: d }); }
      catch (e) { sims.push({ site: prev.name, distance: null, error: e.message.split('\n')[0] }); }
      await c.close();
    }
    const tooClose = sims.filter(s => s.distance !== null && s.distance < 40);
    add('first screen visually distinct from every earlier redesign', !tooClose.length, sims.map(s => `${s.site}: ${s.distance ?? s.error} of 256 differ`).join('; ') || 'no earlier sites', 'Hero.tsx');
  }
  await browser.close();
  return results;
}
