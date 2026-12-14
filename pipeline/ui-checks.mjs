// End-to-end checks of every component on every page, called by pipeline/verify.mjs (locally on each build, and on the
// Cloudflare preview, production and the daily live check through VERIFY_URL). Each check is one named result, so
// pipeline/repair.mjs can act on it. What each one does, in a real browser:
//   content in every frame   phone 390 and desktop 1440, every page scrolled through: every visible photo loaded,
//                            no photo frame or card left without its photo (IDesign's empty service cards), no section
//                            that is empty, exactly one h1 per page, the home hero shows a real photo or scene
//   map pins the business    the contact map is a Google embed that drops a pin (a place, or a search for their name
//                            and address), at a usable size on phone and desktop
//   phone layers             the call bar, GKB watermark and chat button never cover each other, nor the footer
//   components work          menu dropdowns open and lead somewhere, carousels and rails move, tabs and filters
//                            switch, EVERY accordion and FAQ opens, EVERY lightbox photo opens its own full photo and closes, EVERY link and card in the page takes a click (nothing covers it), the
//                            video plays, the demo form shows its note and sends nothing
//   contact links            every tel: and mailto: is the business's own (or GKB's), none empty
//   pages                    each page has a real title; a missing page answers 404 with the site's own 404 page
//   page weight and shifts   phone, every page: layout shift (CLS) under 0.1, no photo far larger than shown,
//                            under 1.6 MB loaded before scrolling
import fs from 'node:fs';
import { eachPage } from './lib/parallel.mjs';

const GKB_PHONE = '9121235038';
const digits = s => String(s || '').replace(/\D/g, '').slice(-10);

export async function uiChecks({ browser, BASE, paths, site, add, watch }) {
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const desk = { viewport: { width: 1440, height: 900 } };
  const settle = async pg => {
    await pg.evaluate(async () => {
      document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; });
      for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); }
      await Promise.race([Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))), new Promise(r => setTimeout(r, 8000))]);
      scrollTo(0, 0);
    });
    await pg.waitForTimeout(600);
  };

  // ---------- 1. content in every frame, and photos shown well ----------
  {
    const fails = [], shown = [];
    const outerFails = fails, outerShown = shown;
    for (const [dev, opts] of [['phone', phone], ['desktop', desk]]) {
      // Several pages at once (lib/parallel.mjs); findings gathered in page order.
      const per = await eachPage(paths, async () => { const ctx = await browser.newContext(opts); const pg = await ctx.newPage(); watch(pg, `content ${dev}`); return { ctx, pg }; }, async (p, _i, { pg }) => {
        const fails = [], shown = [];
        if (!(await pg.goto(BASE + p, { waitUntil: 'load' }).catch(() => null))) { fails.push(`${dev} ${p}: did not load`); return { fails, shown }; }
        await settle(pg);
        const r = await pg.evaluate(isHome => {
          const vis = el => { const b = el.getBoundingClientRect(), s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
          const slotOf = el => el.closest('[data-slot]')?.getAttribute('data-slot') || el.closest('section,header,footer')?.className?.toString().split(' ')[0] || 'page';
          const out = { broken: [], empty: [], emptySections: [], h1: document.querySelectorAll('h1').length, hero: null };
          for (const i of document.images) if (vis(i) && i.getBoundingClientRect().width >= 24 && !(i.complete && i.naturalWidth > 0)) out.broken.push(`${slotOf(i)}: ${(i.currentSrc || i.src).split('/').pop()}`);
          // A frame meant for a photo (by its class) that holds no photo, video, scene, map or background image.
          const frames = document.querySelectorAll('[class*="img"],[class*="photo"],[class*="media"],[class*="thumb"],[class*="pic"],[class*="__ph"],figure');
          const filled = el => el.querySelector('img,video,canvas,iframe,picture') || [el, ...el.querySelectorAll('*')].some(x => /url\(/.test(getComputedStyle(x).backgroundImage));
          for (const f of frames) {
            if (/^(IMG|PICTURE|SVG|VIDEO|CANVAS|IFRAME|A|BUTTON|SPAN)$/i.test(f.tagName) || f.closest('nav,[data-menu],[data-gkb]')) continue;
            const b = f.getBoundingClientRect();
            if (!vis(f) || b.width < 80 || b.height < 80) continue;
            if (!filled(f)) out.empty.push(`${slotOf(f)} (.${String(f.className).split(' ')[0]}, ${Math.round(b.width)}x${Math.round(b.height)})`);
          }
          // The largest empty band at the top of a card or between its parts (text lines, photos, icons, buttons): where a
          // missing photo leaves a hole (IDesign: a blank frame above each service name). The space under the last line
          // does not count: cards in a row stretch to the tallest one. A background photo fills the card.
          const blank = k => {
            if ([k, ...k.querySelectorAll('*')].some(x => /url\(/.test(getComputedStyle(x).backgroundImage))) return 0;
            const kb = k.getBoundingClientRect(), ys = [];
            const tw = document.createTreeWalker(k, NodeFilter.SHOW_TEXT);
            for (let n; (n = tw.nextNode());) {
              if (!n.textContent.trim() || !n.parentElement || !vis(n.parentElement)) continue;
              const rg = document.createRange(); rg.selectNodeContents(n);
              for (const b of rg.getClientRects()) if (b.height) ys.push([b.top, b.bottom]);
            }
            for (const e of k.querySelectorAll('img,svg,video,canvas,iframe,picture,button,input,textarea,select')) { const b = e.getBoundingClientRect(); if (b.height && vis(e)) ys.push([b.top, b.bottom]); }
            ys.sort((a, c) => a[0] - c[0]);
            let cur = kb.top + (parseFloat(getComputedStyle(k).paddingTop) || 0), gap = 0;
            for (const [t, bm] of ys) { gap = Math.max(gap, t - cur); cur = Math.max(cur, bm); }
            return ys.length ? gap : kb.height;
          };
          const holed = k => { const h = k.getBoundingClientRect().height; return blank(k) > Math.max(140, 0.45 * h); };
          // Cards (the IDesign case): a card with a photo-like area must have a photo; we flag cards taller than they are
          // wide with no image at all and an empty band where the photo would be.
          for (const slot of document.querySelectorAll('[data-slot]')) {
            const cards = [...slot.querySelectorAll('li, article, [class*="card"]')].filter(c => vis(c) && c.getBoundingClientRect().height > 200);
            const withImg = cards.filter(c => c.querySelector('img'));
            if (cards.length >= 2 && withImg.length === 0 && cards.every(c => c.getBoundingClientRect().height > 1.1 * c.getBoundingClientRect().width && c.innerText.trim().length < 260 && holed(c))) out.empty.push(`${slot.dataset.slot}: ${cards.length} tall cards with an empty band and no photo`);
            const b = slot.getBoundingClientRect();
            if (vis(slot) && b.height > 120 && slot.innerText.trim().length < 15 && !slot.querySelector('img,canvas,video,iframe')) out.emptySections.push(slot.dataset.slot);
          }
          // Sibling cards anywhere on the page (ServiceCards on /services sits outside any slot): in a group of 3+ tall
          // cards of one class, every card shows a photo or a real icon, or is a text card with no hole in it (IDesign: 6 of
          // 10 cards bare; Rainbow: 15 of 15). A lazy photo not loaded yet still counts (broken photos fail on their own).
          const hasPhoto = k => [...k.querySelectorAll('img')].some(i => i.getBoundingClientRect().width > 0.4 * k.getBoundingClientRect().width) || [k, ...k.querySelectorAll('*')].some(x => /url\(/.test(getComputedStyle(x).backgroundImage));
          const hasIcon = k => [...k.querySelectorAll('svg')].some(s => s.getBoundingClientRect().width >= 24);
          const cls = k => String(k.className || '').split(' ')[0].split('--')[0];
          const groups = new Set();
          for (const parent of document.querySelectorAll('main ul, main ol, main div, main section')) {
            const kids = [...parent.children].filter(vis).map(k => k.tagName === 'LI' && k.children.length === 1 ? k.children[0] : k)
              .filter(k => k.getBoundingClientRect().height > 150 && k.getBoundingClientRect().width > 120 && cls(k));
            if (kids.length < 3) continue;
            const same = kids.filter(k => cls(k) === cls(kids[0]));
            if (same.length < 3 || groups.has(same[0])) continue;
            groups.add(same[0]);
            const bare = same.filter(k => !hasPhoto(k) && !hasIcon(k));
            const tall = bare.filter(k => k.getBoundingClientRect().height > 260 && holed(k));
            if (tall.length) out.empty.push(`${slotOf(same[0])} cards (.${cls(same[0])}): ${tall.length} of ${same.length} cards with an empty band and no photo or icon`);
          }
          if (isHome) {
            const hero = document.querySelector('[data-slot="hero"]') || document.querySelector('main > *');
            const area = innerWidth * innerHeight;
            // Photos together (a collage hero spreads them over two or three frames; Rainbow's main frame is 14% of a
            // desktop screen, all three 21%): at least 18% of the first screen, or one scene/video of 20%.
            const media = hero ? [...hero.querySelectorAll('img,canvas,video')].filter(vis).filter(m => m.tagName !== 'IMG' || m.naturalWidth > 0) : [];
            const shown = m => { const r = m.getBoundingClientRect(); return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)); };
            const big = media.reduce((t, m) => t + shown(m), 0) >= 0.18 * area;
            out.hero = !!big;
          }
          return out;
        }, p === '/');
        // Photos shown well (Tanmaya: 620x400 photos squeezed into portrait tiles, a 432 px photo stretched to 649 px).
        const q = await pg.evaluate(() => {
          const vis = el => { const b = el.getBoundingClientRect(), s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
          const slotOf = el => el.closest('[data-slot]')?.getAttribute('data-slot') || 'page';
          const dpr = 1, out = { stretched: [], cropped: [], dupes: [], overlap: [] };
          const seen = new Map(), slotsOf = new Map();
          for (const i of document.images) {
            if (!vis(i) || !i.naturalWidth || i.closest('nav,footer,[data-gkb],[data-menu],.pswp')) continue;
            const b = i.getBoundingClientRect(); if (b.width < 160) continue;
            const name = (i.currentSrc || i.src).split('/').pop().replace(/-(480|960)\.webp$/, '.webp');
            // Blown up more than 1.75x is visibly soft. With a srcset, naturalWidth is the width the browser planned for
            // (the file's width over its density from sizes), so the file's real width comes from its srcset entry.
            const file = (i.srcset || '').split(',').map(c => c.trim().split(/\s+/)).find(([u]) => u && i.currentSrc.endsWith(u));
            const realW = file && /^\d+w$/.test(file[1] || '') ? parseInt(file[1], 10) : i.naturalWidth;
            if (realW < b.width * dpr / 1.75) out.stretched.push(`${slotOf(i)}: ${name} ${realW}px shown ${Math.round(b.width)}px wide`);
            const fit = getComputedStyle(i).objectFit, slot = slotOf(i);
            // A photo behind text across the whole width (the call to action's and the stats band's backdrop) is a banner
            // like the hero and the page banners: cropped to the band by design. Stretching still counts (above). 7-14 Dec
            // 2026: 14 daily runs ended on a phone's tall call-to-action block over a landscape photo, in every repair round.
            const backdrop = /^(cta|stats)$/.test(slot) && b.width >= innerWidth * 0.9;
            if (fit === 'cover' && !backdrop && !/hero|pageHero|page/i.test(slot)) {
              const fr = b.width / b.height, nr = i.naturalWidth / i.naturalHeight, k = Math.max(fr, nr) / Math.min(fr, nr);
              if (k > 1.7) out.cropped.push(`${slot}: ${name} (${i.naturalWidth}x${i.naturalHeight} in a ${Math.round(b.width)}x${Math.round(b.height)} frame)`);
            }
            // A banner (hero, page banner, closing call to action) reusing one of the page's photos is a design choice; a photo
            // twice in the content is not.
            if (!i.closest('[data-carousel],[data-rail],[data-slot="logos"],[data-slot="hero"],[data-slot="pageHero"],[data-slot="cta"],[class*="marquee"],[class*="ticker"],[class*="phero"],[class*="page-hero"]')) { seen.set(name, (seen.get(name) || 0) + 1); slotsOf.set(name, [...new Set([...(slotsOf.get(name) || []), slot])]); }
          }
          // The sections showing it, so pipeline/fix.mjs knows which one to change: "m004.webp x2 (projects, about)".
          for (const [n, c] of seen) if (c > 1) out.dupes.push(`${n} x${c} (${slotsOf.get(n).join(', ')})`);
          const secs = [...document.querySelectorAll('main [data-slot], body > main > section')].filter(vis).map(s => ({ s: s.getAttribute('data-slot') || 'section', b: s.getBoundingClientRect() }));
          for (let k = 1; k < secs.length; k++) { const a = secs[k - 1], c = secs[k]; if (a.b.bottom - c.b.top > 120 && c.b.left < a.b.right && a.b.left < c.b.right) out.overlap.push(`${a.s} overlaps ${c.s} by ${Math.round(a.b.bottom - c.b.top)}px`); }
          return out;
        });
        if (q.stretched.length) shown.push(`${dev} ${p}: stretched or blurry: ${q.stretched.slice(0, 2).join(', ')}`);
        if (q.cropped.length) shown.push(`${dev} ${p}: cropped too hard: ${q.cropped.slice(0, 2).join(', ')}`);
        if (q.dupes.length) shown.push(`${dev} ${p}: the same photo twice: ${q.dupes.slice(0, 3).join(', ')}`);
        if (q.overlap.length) shown.push(`${dev} ${p}: sections overlap: ${q.overlap.slice(0, 2).join(', ')}`);
        if (r.broken.length) fails.push(`${dev} ${p}: photos not loading: ${r.broken.slice(0, 3).join(', ')}`);
        if (r.empty.length) fails.push(`${dev} ${p}: photo frames with no photo: ${[...new Set(r.empty)].slice(0, 4).join(', ')}`);
        if (r.emptySections.length) fails.push(`${dev} ${p}: empty sections: ${r.emptySections.join(', ')}`);
        if (r.h1 !== 1) fails.push(`${dev} ${p}: ${r.h1} h1 headings (want exactly one)`);
        if (r.hero === false) fails.push(`${dev} /: the hero shows no photo or scene`);
        return { fails, shown };
      }, t => t.ctx.close());
      for (const x of per) { outerFails.push(...x.fails); outerShown.push(...x.shown); }
    }
    add('every photo, frame and section has its content (phone and desktop, every page)', !fails.length, fails.slice(0, 8).join(' | '));
    add('photos shown well: not stretched, not cropped away, not repeated, no overlapping sections', !shown.length, shown.slice(0, 8).join(' | '));
  }

  // ---------- 2. map pins the business ----------
  {
    const contact = (site.pages || []).find(p => p.kind === 'contact')?.path;
    // An address that names only their city has no map (pipeline/build.mjs, cityOnly).
    const wantMap = !!(site.business?.map || (site.business?.address || []).length) && !site.business?.cityOnly;
    let pass = true, details = 'no contact page or address: no map expected';
    if (contact && wantMap) {
      const fails = [];
      for (const [dev, opts] of [['phone', phone], ['desktop', desk]]) {
        const ctx = await browser.newContext(opts); const pg = await ctx.newPage();
        await pg.goto(BASE + contact, { waitUntil: 'load' }).catch(() => {}); await settle(pg);
        const m = await pg.evaluate(() => { const f = document.querySelector('iframe[src*="google"][src*="map"]'); if (!f) return null; const b = f.getBoundingClientRect(); return { src: f.src, w: Math.round(b.width), h: Math.round(b.height) }; });
        await ctx.close();
        if (!m) { fails.push(`${dev}: no map on ${contact}`); continue; }
        if (m.w < 280 || m.h < 240) fails.push(`${dev}: map only ${m.w}x${m.h}`);
        if (dev === 'desktop') details = m.src.slice(0, 160);
        // A pin is certain only for their Google place (!1s0x... / !2s name / place id) or coordinates. A free-text
        // search pins only when Google happens to know them (Rainbow's showed an empty map): that fails, and the
        // repair rebuild looks up their coordinates (pipeline/build.mjs).
        const u = new URL(m.src), q = u.searchParams.get('q') || '';
        // !2z<base64> is a dropped pin at coordinates ("17°31'48.2"N 78°29'15.5"E": SN Space's own embed, run 36,
        // showed its pin but failed here).
        const place = /!1s0x[0-9a-f]+|place_id|!2s[^!]{3,}|!2z[A-Za-z0-9+/=_-]{8,}/i.test(m.src) || /\/maps\/embed\/v1\/place/.test(u.pathname);
        const coords = /^-?\d{1,2}\.\d{3,},\s*-?\d{1,3}\.\d{3,}/.test(q);
        if (!place && !coords) fails.push(`${dev}: the map is a text search with no place or coordinates, so it may show no pin (${m.src.slice(0, 110)})`);
      }
      pass = !fails.length; if (fails.length) details = fails.join(' | ');
    }
    add('contact map pins the business (phone and desktop)', pass, details);
  }

  // ---------- 3. phone layers ----------
  {
    const fails = [];
    for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
      const ctx = await browser.newContext({ ...phone, viewport: vp }); const pg = await ctx.newPage();
      await pg.goto(BASE + '/', { waitUntil: 'load' }); await pg.waitForTimeout(800);
      const at = async where => pg.evaluate(where => {
        const box = s => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(), st = getComputedStyle(el); return b.width && b.height && st.visibility !== 'hidden' && st.display !== 'none' && +st.opacity > 0.05 && el.dataset.hidden !== 'true' ? { s, l: b.left, r: b.right, t: b.top, b: b.bottom } : null; };
        const layers = ['.mbar', '[data-gkb="watermark"]', '[data-gkb="chatbot"] button'].map(box).filter(Boolean);
        const hits = [];
        for (let i = 0; i < layers.length; i++) for (let j = i + 1; j < layers.length; j++) { const a = layers[i], c = layers[j]; if (a.l < c.r - 2 && c.l < a.r - 2 && a.t < c.b - 2 && c.t < a.b - 2) hits.push(`${a.s} covers ${c.s} (${where})`); }
        if (where === 'page end') {
          const credit = document.querySelector('[data-gkb="credit"]');
          if (credit) { const b = credit.getBoundingClientRect(); const top = Math.max(b.top, document.querySelector('[data-nav-bar]')?.getBoundingClientRect().bottom || 0) + 1, bot = Math.min(b.bottom, innerHeight) - 1; const el = bot > top ? document.elementFromPoint(b.left + b.width / 2, (top + bot) / 2) : credit; if (el && !credit.contains(el)) hits.push(`the GKB credit band is covered by ${el.className || el.tagName} at the page end`); }
        }
        return hits;
      }, where);
      fails.push(...(await at('top')).map(h => `${vp.width}px: ${h}`));
      await pg.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await pg.waitForTimeout(900);
      fails.push(...(await at('page end')).map(h => `${vp.width}px: ${h}`));
      await ctx.close();
    }
    add('phone: call bar, watermark and chat never cover each other or the footer', !fails.length, [...new Set(fails)].slice(0, 6).join(' | '));
  }

  // ---------- 4. components work ----------
  {
    const fails = [], ran = new Set();
    const ctx = await browser.newContext({ ...desk, reducedMotion: 'no-preference' }); const pg = await ctx.newPage(); watch(pg, 'components');
    pg.setDefaultTimeout(10000);
    const faqName = d => d.locator('summary').innerText().then(t => t.trim().slice(0, 50)).catch(() => '?');
    const offsite = [];
    const noPostsAway = pg => pg.on('request', r => { if (r.frame() === pg.mainFrame() && r.method() === 'POST' && !r.url().startsWith(BASE)) offsite.push(r.url()); });
    noPostsAway(pg);
    // Dropdowns: hover opens the panel, its first link leads to a page.
    await pg.goto(BASE + '/', { waitUntil: 'load' }); await pg.waitForTimeout(500);
    for (const dd of await pg.locator('header .nav__dd').all()) {
      ran.add('dropdowns');
      // Hover (up to 1.5 s for the panel to fade in), else keyboard focus: either way the panel must open.
      const sub = dd.locator('.nav__sub').first();
      const isOpen = () => sub.evaluate(el => { const s = getComputedStyle(el); return s.visibility === 'visible' && +s.opacity > 0.9; }).catch(() => false);
      const waitOpen = async () => { for (let t = 0; t < 10; t++) { if (await isOpen()) return true; await pg.waitForTimeout(150); } return false; };
      await dd.scrollIntoViewIfNeeded().catch(() => {}); await dd.hover();
      let open = await waitOpen();
      if (!open) { await dd.locator('a').first().focus(); open = await waitOpen(); }
      const label = (await dd.locator('a').first().textContent()).trim();
      if (!open) { fails.push(`menu "${label}": the dropdown does not open on hover`); continue; }
      const href = await sub.locator('a').first().getAttribute('href');
      if (!href || !paths.includes(href.replace(/\/$/, '') || '/')) fails.push(`menu "${label}": first entry leads to ${href}, not a page of the site`);
      await pg.mouse.move(5, 600);
    }
    await ctx.close();
    const outerFails = fails;
    // Every page's components, several pages at once (lib/parallel.mjs), each tab like the one above.
    const per = await eachPage(paths, async () => {
      const c = await browser.newContext({ ...desk, reducedMotion: 'no-preference' }); const pg = await c.newPage(); watch(pg, 'components');
      pg.setDefaultTimeout(10000); noPostsAway(pg); return { c, pg };
    }, async (p, _i, { pg }) => {
      const fails = []; let step = '';
      await pg.goto(BASE + p, { waitUntil: 'load' }).catch(() => {}); await settle(pg);
      const has = s => pg.locator(s).count();
      try {
        // Carousel: next moves it (dots or scroll position change).
        for (const c of await pg.locator('[data-carousel]:visible').all()) {
          ran.add('carousels'); step = 'review carousel'; await c.scrollIntoViewIfNeeded(); await pg.waitForTimeout(300);
          const state = () => c.evaluate(el => `${el.querySelector('[data-car-track]')?.scrollLeft}|${[...el.querySelectorAll('[data-car-dots] [aria-current="true"]')].map(d => [...d.parentNode.children].indexOf(d)).join()}`);
          const before = await state(); const next = c.locator('[data-car-next]');
          const items = await c.locator('[data-car-track] > *').count();
          if (items < 2) continue;
          // Up to 4 s for the smooth scroll to start: with 4 pages checked at once (lib/parallel.mjs) a busy runner can
          // take longer than the old fixed 0.9 s (ISHERA runs 56-60, 8 Dec 2026; the carousel moved every time locally).
          const moved = async () => { for (let k = 0; k < 20; k++) { await pg.waitForTimeout(200); if ((await state()) !== before) return true; } return false; };
          if (await next.isVisible()) { await next.click(); if (!(await moved())) fails.push(`${p}: the review carousel does not move on "next"`); }
        }
        // Rail: Embla ready and "next" moves it.
        for (const r of await pg.locator('[data-rail]:visible').all()) {
          ran.add('rails'); step = 'sideways rail'; await r.scrollIntoViewIfNeeded(); await pg.waitForTimeout(1500);
          const pos = () => r.evaluate(el => { const c = el.querySelector('[data-rail-viewport] > *'); return c ? getComputedStyle(c).transform + el.querySelector('[data-rail-viewport]').scrollLeft : ''; });
          const before = await pos(); const next = r.locator('[data-rail-next]');
          if (await next.isVisible() && await next.isEnabled()) { await next.click(); await pg.waitForTimeout(900); if ((await pos()) === before) fails.push(`${p}: a sideways rail does not move on "next"`); }
        }
        // Tabs: each tab shows its own panel only.
        for (const box of await pg.locator('[data-tabs]:visible').all()) {
          ran.add('tabs'); step = 'tabs';
          const tabs = await box.locator('[role="tab"]').all();
          for (let i = 0; i < tabs.length; i++) {
            await tabs[i].scrollIntoViewIfNeeded(); await tabs[i].click(); await pg.waitForTimeout(200);
            const st = await box.evaluate((el, i) => { const ps = [...el.querySelectorAll('[role="tabpanel"]')]; return { shown: ps.map(x => !x.hidden), text: (ps[i]?.innerText || '').trim().length }; }, i);
            if (!st.shown[i] || st.shown.filter(Boolean).length !== 1 || st.text < 5) { fails.push(`${p}: tab ${i + 1} does not show its own panel`); break; }
          }
        }
        // Filters: each chip shows its items (and only those); "all" shows everything.
        for (const box of await pg.locator('[data-filter]:visible').all()) {
          ran.add('filters'); step = 'gallery filters';
          for (const chip of await box.locator('[data-filter-value]').all()) {
            await chip.scrollIntoViewIfNeeded(); await chip.click(); await pg.waitForTimeout(250);
            const v = await chip.getAttribute('data-filter-value');
            const st = await pg.evaluate(v => { const it = [...document.querySelectorAll('[data-filter-item]')]; const shown = it.filter(x => !x.hidden); return { shown: shown.length, wrong: shown.filter(x => v !== 'all' && x.dataset.filterItem !== v).length, total: it.length }; }, v);
            if (!st.shown || st.wrong || (v === 'all' && st.shown !== st.total)) { fails.push(`${p}: gallery filter "${v}" shows ${st.shown} items (${st.wrong} of other groups)`); break; }
          }
          // Back to everything, so the photos tested next are on show.
          const all = box.locator('[data-filter-value="all"]');
          if (await all.count()) { await all.first().click(); await pg.waitForTimeout(250); }
        }
        // Accordions and FAQs.
        // Every item, not a sample.
        for (const d of await pg.locator('main details:visible').all()) {
          ran.add('accordions'); step = 'FAQ'; await d.scrollIntoViewIfNeeded();
          // The first item usually starts open: a click closes it (that must work too), a second opens it again.
          const was = await d.evaluate(el => el.open);
          await d.locator('summary').click(); await pg.waitForTimeout(350);
          if (was) {
            if (await d.evaluate(el => el.open)) { fails.push(`${p}: an open FAQ or accordion item does not close ("${await faqName(d)}")`); continue; }
            await d.locator('summary').click(); await pg.waitForTimeout(350);
          }
          const ok = await d.evaluate(el => el.open && el.getBoundingClientRect().height > el.querySelector('summary').getBoundingClientRect().height + 15);
          if (!ok) fails.push(`${p}: an FAQ or accordion item does not open ("${await faqName(d)}")`);
        }
        // Lightbox: EVERY photo link on the page opens its own full photo, and Escape closes it.
        const nLinks = await pg.locator('[data-lightbox]:visible').count();
        if (nLinks) ran.add('lightbox');
        for (let k = 0; k < nLinks; k++) {
          step = `photo lightbox ${k + 1} of ${nLinks}`;
          const a = pg.locator('[data-lightbox]:visible').nth(k);
          const want = ((await a.getAttribute('href')) || '').split('/').pop().replace(/\.\w+$/, '');
          // Smooth scrolling and drifting columns (Green Oak's projects, data-parallax) keep the photo moving while
          // Playwright scrolls to it, so its click never sees it "stable" and times out. A person's click: centre it,
          // let it settle, click its middle with the mouse (a cover over it still takes the click and fails the check).
          await a.evaluate(el => el.scrollIntoView({ block: 'center' })); await pg.waitForTimeout(500);
          const bx = await a.boundingBox();
          if (!bx) continue; // a rail tile scrolled out of its rail
          // A photo in a reveal block (data-reveal="clip") is clipped until its reveal has run, and a click passes through
          // the clipped part: on a busy runner the click came first (Nestova photo 1, regression runs 1, 3 and 4, 8 Dec 2026).
          // Click when the photo is really under the pointer, as a person does once they see it (up to 5 s); one that is still
          // covered then fails as covered.
          const cx = bx.x + bx.width / 2, cy = bx.y + bx.height / 2;
          // A tile the rail has moved sideways off the screen (a pinned, scroll-driven projects rail): reached through the
          // rail, which the rails check covers; nothing is under an off-screen point (Roiretni, run 69: "covered by nothing").
          const vw = await pg.evaluate(() => innerWidth);
          if ((cx < 0 || cx > vw) && await a.evaluate(el => !!el.closest('[data-rail], [data-rail-viewport], [data-car-track]'))) continue;
          const reachable = await pg.waitForFunction(([el, x, y]) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); }, [await a.elementHandle(), cx, cy], { timeout: 5000 }).then(() => true).catch(() => false);
          if (!reachable) { const top = await pg.evaluate(([x, y]) => { const t = document.elementFromPoint(x, y); return t ? `${t.tagName.toLowerCase()}.${[...t.classList].join('.')}` : 'nothing'; }, [cx, cy]); fails.push(`${p}: photo ${k + 1} (${want}) is covered by ${top} and cannot be clicked`); continue; }
          await pg.mouse.click(cx, cy);
          // The open slide and its preloaded neighbours: the clicked photo must be among the loaded full photos.
          // Any loaded full photo from 120 px up (placeholders are left out by class): a 200 px photo of theirs opened and
          // was not counted under the old "over 200 px" rule (Elaan, run 72: "m052 does not open" on every page).
          const got = await pg.waitForFunction(() => { const im = [...document.querySelectorAll('.pswp--open .pswp__img:not(.pswp__img--placeholder)')].filter(i => i.complete && i.naturalWidth >= 120); return im.length ? im.map(i => i.currentSrc || i.src).join(' ') : false; }, null, { timeout: 6000 }).then(h => h.jsonValue()).catch(() => '');
          if (!got) fails.push(`${p}: photo ${k + 1} (${want}) does not open in the lightbox`);
          else if (want && !String(got).includes(want)) fails.push(`${p}: photo ${k + 1} opens another photo (${want} -> ${String(got).split(' ')[0].split('/').pop()})`);
          await pg.keyboard.press('Escape');
          const closed = await pg.waitForFunction(() => !document.querySelector('.pswp--open'), null, { timeout: 3000 }).then(() => true).catch(() => false);
          if (!closed) { fails.push(`${p}: the photo lightbox does not close with Escape`); break; }
          await pg.waitForTimeout(250);
        }
        // Cards and links: EVERY visible link in the page body takes a click at its middle (nothing covers it) and leads
        // to a page of the site, a phone, mail, map or another site (pages themselves are checked by verify.mjs).
        step = 'cards and links';
        const blocked = await pg.evaluate(async () => {
          const out = [];
          const links = [...document.querySelectorAll('main a[href]')].filter(a => a.checkVisibility?.() && !a.closest('[data-rail-viewport], [data-car-track], .pswp') && a.getBoundingClientRect().width > 4);
          for (const a of links) {
            a.scrollIntoView({ block: 'center', behavior: 'instant' }); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            const b = a.getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2;
            if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
            const hit = document.elementFromPoint(x, y);
            if (hit && !a.contains(hit) && !hit.contains(a)) out.push(`"${(a.innerText || a.getAttribute('aria-label') || a.getAttribute('href')).trim().slice(0, 40)}" covered by ${hit.tagName.toLowerCase()}.${String(hit.className?.baseVal ?? hit.className).split(' ')[0]}`);
          }
          scrollTo(0, 0);
          return { n: links.length, out };
        });
        if (blocked.n) ran.add('cards and links');
        for (const b of blocked.out.slice(0, 3)) fails.push(`${p}: a link cannot be clicked: ${b}`);
        // Video: a click swaps in the player.
        for (const v of await pg.locator('[data-youtube]:visible').all()) {
          ran.add('video'); step = 'video'; await v.scrollIntoViewIfNeeded(); await v.click(); await pg.waitForTimeout(800);
          if (!(await pg.locator('iframe[src*="youtube-nocookie.com/embed/"]').count())) fails.push(`${p}: the video does not start on click`);
        }
        // Demo form: filled and sent, it shows its note and sends nothing anywhere.
        for (const f of await pg.locator('form[data-demo-form]:visible').all()) {
          ran.add('forms'); step = 'enquiry form'; await f.scrollIntoViewIfNeeded();
          for (const inp of await f.locator('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea').all()) {
            const t = (await inp.getAttribute('type')) || 'text';
            await inp.fill(t === 'email' ? 'test@example.com' : t === 'tel' ? '9876543210' : t === 'number' ? '3' : 'Automated check');
          }
          for (const s of await f.locator('select').all()) { const o = await s.locator('option').nth(1).getAttribute('value').catch(() => null); if (o) await s.selectOption(o); }
          await f.locator('[type=submit], button:not([type=button])').first().click(); await pg.waitForTimeout(600);
          if (!(await f.locator('[data-demo-note]').isVisible().catch(() => false))) fails.push(`${p}: the enquiry form shows no confirmation after sending`);
        }
      } catch (e) { fails.push(`${p}: ${step ? `${step}: ` : ''}${String(e.message).split('\n')[0].slice(0, 140)}`); }
      return fails;
    }, t => t.c.close());
    for (const x of per) outerFails.push(...x);
    if (offsite.length) fails.push(`the demo form sent data to ${offsite[0]}`);
    add(`components work (${[...ran].filter(x => !x.startsWith('lightbox ')).join(', ') || 'none on this site'})`, !fails.length, fails.slice(0, 8).join(' | '));
  }

  // ---------- 5. contact links ----------
  {
    const phones = new Set([...(site.business?.phones || []), site.business?.whatsapp].filter(Boolean).map(digits)); phones.add(GKB_PHONE);
    const emails = new Set((site.business?.emails || []).map(e => e.toLowerCase()));
    const fails = [];
    const ctx = await browser.newContext(desk); const pg = await ctx.newPage();
    for (const p of paths) {
      await pg.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
      const links = await pg.evaluate(() => [...document.querySelectorAll('a[href^="tel:"],a[href^="mailto:"],a[href*="wa.me/"]')].map(a => a.getAttribute('href')));
      for (const h of links) {
        if (/^tel:/.test(h) && !phones.has(digits(h))) fails.push(`${p}: ${h} is not their number`);
        else if (/^mailto:/.test(h) && !emails.has(h.slice(7).split('?')[0].toLowerCase())) fails.push(`${p}: ${h} is not their email`);
        else if (/wa\.me\//.test(h) && !phones.has(digits(h.split('wa.me/')[1]))) fails.push(`${p}: WhatsApp ${h} is not their number`);
      }
    }
    await ctx.close();
    add('every call, email and WhatsApp link is theirs', !fails.length, [...new Set(fails)].slice(0, 6).join(' | '));
  }

  // ---------- 6. titles and the 404 page ----------
  {
    const fails = [];
    const ctx = await browser.newContext(desk); const pg = await ctx.newPage();
    for (const p of paths) {
      await pg.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
      const t = (await pg.title()).trim();
      if (t.length < 8 || /^[a-z0-9-]+$/.test(t) || /\.(jpe?g|png|webp)|wpr-|undefined|null/i.test(t)) fails.push(`${p}: title "${t}"`);
    }
    const r = await pg.goto(BASE + '/no-such-page-' + Date.now(), { waitUntil: 'load' }).catch(() => null);
    if (!r || r.status() !== 404) fails.push(`a missing page answers ${r ? r.status() : 'nothing'} (want 404)`);
    else if (!(await pg.locator('h1').count()) || !(await pg.locator('[data-gkb="strip"]').count())) fails.push('the 404 page lacks its heading or the GKB strip');
    await ctx.close();
    add('page titles and the 404 page', !fails.length, fails.slice(0, 6).join(' | '));
  }

  // ---------- 7. page weight and layout shift on a phone, every page ----------
  {
    const fails = [], worst = [];
    const outerFails = fails;
    // Several pages at once (lib/parallel.mjs), each in a fresh context as before.
    const per = await eachPage(paths, async () => null, async p => {
      const fails = [];
      const ctx = await browser.newContext(phone); const pg = await ctx.newPage();
      let bytes = 0; pg.on('response', async res => { const n = Number(res.headers()['content-length'] || 0) || (await res.body().catch(() => Buffer.alloc(0))).length; bytes += n; });
      await pg.addInitScript(() => { window.__cls = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
      await pg.goto(BASE + p, { waitUntil: 'load' }).catch(() => {}); await pg.waitForTimeout(1500);
      const before = bytes;
      const r = await pg.evaluate(() => ({ cls: window.__cls, big: [...document.images].filter(i => { const w = i.getBoundingClientRect().width; return w > 0 && i.naturalWidth > 1200 && i.naturalWidth > 3 * w * devicePixelRatio; }).map(i => `${(i.currentSrc || i.src).split('/').pop()} ${i.naturalWidth}px shown at ${Math.round(i.getBoundingClientRect().width)}px`) }));
      if (r.cls > 0.1) fails.push(`${p}: layout shift ${r.cls.toFixed(3)}`);
      if (r.big.length) fails.push(`${p}: oversized photos: ${r.big.slice(0, 2).join(', ')}`);
      if (before > 1.6e6) fails.push(`${p}: ${(before / 1048576).toFixed(1)} MB before scrolling`);
      worst.push([before, p]);
      await ctx.close();
      return fails;
    });
    for (const x of per) outerFails.push(...x);
    worst.sort((a, b) => b[0] - a[0]);
    add('every page on a phone: no layout shift, right-sized photos, light first load', !fails.length, fails.length ? fails.slice(0, 6).join(' | ') : `heaviest: ${worst[0] ? `${worst[0][1]} ${(worst[0][0] / 1024).toFixed(0)} KB` : '-'}`);
  }
}
