// Website audit collector for the Hyderabad interior-design study.
// Cloud port of hyd-research/audit/audit.mjs (same measurements). Usage: node audit/collect.mjs <slug> <url>
// Writes out/audit/<slug>/audit.json plus desktop/mobile screenshots. Never invents values:
// anything it cannot load is recorded as an error or null.
import { chromium } from 'playwright';
import fs from 'node:fs';

const [, , slug, url] = process.argv;
const OUT = `out/audit/${slug}`;
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
const started = new Date().toISOString();

const LOCAL = /hyderabad|secunderabad|telangana|jubilee hills|banjara hills|gachibowli|madhapur|hitec|kondapur|kukatpally|miyapur|manikonda|kokapet|narsingi|tellapur|financial district/i;
const CTA = /(book|schedule|get|request|free)\s+(a\s+)?(free\s+)?(consultation|quote|estimate|site visit|call)|contact us|enquire|enquiry|get in touch|talk to/i;

async function inspect(page) {
  return page.evaluate(({ LOCAL, CTA }) => {
    const local = new RegExp(LOCAL, 'i'), cta = new RegExp(CTA, 'i');
    const q = s => document.querySelector(s);
    const text = document.body?.innerText || '';
    const html = document.documentElement.outerHTML;
    const imgs = [...document.images];
    const links = [...document.querySelectorAll('a[href]')];
    const buttons = [...document.querySelectorAll('a, button')].map(e => (e.innerText || '').trim()).filter(Boolean);
    const jsonld = [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent || '');
    const types = [...new Set(jsonld.join(' ').match(/"@type"\s*:\s*"([A-Za-z]+)"/g)?.map(m => m.split('"')[3]) || [])];
    return {
      finalUrl: location.href, https: location.protocol === 'https:',
      title: document.title || null, metaDesc: q('meta[name="description"]')?.content || null,
      viewport: q('meta[name="viewport"]')?.content || null, lang: document.documentElement.lang || null,
      canonical: q('link[rel="canonical"]')?.href || null, ogTitle: !!q('meta[property="og:title"]'), ogImage: !!q('meta[property="og:image"]'),
      h1: [...document.querySelectorAll('h1')].map(h => h.innerText.trim().slice(0, 100)), h2count: document.querySelectorAll('h2').length,
      schemaTypes: types, robotsMeta: q('meta[name="robots"]')?.content || null,
      imgCount: imgs.length, imgNoAlt: imgs.filter(i => !i.hasAttribute('alt') || !i.alt.trim()).length,
      brokenImgs: imgs.filter(i => i.complete && i.naturalWidth === 0 && i.src).length,
      tel: links.filter(a => a.href.startsWith('tel:')).length,
      whatsapp: links.filter(a => /wa\.me|api\.whatsapp|whatsapp\.com/i.test(a.href)).length + (/(wa\.me|api\.whatsapp\.com)/i.test(html) ? 0 : 0),
      waWidget: /wa\.me|api\.whatsapp\.com|whatsapp/i.test(html),
      mailto: links.filter(a => a.href.startsWith('mailto:')).length,
      forms: document.forms.length, formFields: [...document.forms].map(f => f.querySelectorAll('input:not([type=hidden]), textarea, select').length),
      ctaTexts: [...new Set(buttons.filter(t => cta.test(t)).map(t => t.slice(0, 40)))].slice(0, 8),
      mapEmbed: /google\.com\/maps|maps\.google|goo\.gl\/maps|maps\.app\.goo/i.test(html),
      testimonials: /testimonial|what our clients say|client reviews|happy clients|reviews/i.test(text),
      portfolioWords: /portfolio|our projects|our work|gallery|case stud/i.test(text),
      localMentions: (text.match(new RegExp(LOCAL, 'gi')) || []).length,
      addressVisible: /\b5000\d\d\b|road no|hyderabad\s*[-,]?\s*5\d{5}/i.test(text),
      socials: ['instagram', 'facebook', 'linkedin', 'youtube', 'pinterest'].filter(s => new RegExp(s + '\\.com', 'i').test(html)),
      textLen: text.length, wordCount: text.split(/\s+/).filter(Boolean).length,
      stack: [/wp-content|wordpress/i.test(html) && 'WordPress', /elementor/i.test(html) && 'Elementor', /wix\.com|wixstatic/i.test(html) && 'Wix',
        /squarespace/i.test(html) && 'Squarespace', /webflow/i.test(html) && 'Webflow', /framer/i.test(html) && 'Framer', /_next\/|__next/.test(html) && 'Next.js',
        /shopify/i.test(html) && 'Shopify', /jquery/i.test(html) && 'jQuery'].filter(Boolean),
      copyright: (text.match(/©\s*(?:\d{4}\s*[-–]\s*)?(\d{4})|copyright\s*(?:©\s*)?(\d{4})/i) || []).slice(1).find(Boolean) || null,
      internal: [...new Set(links.map(a => a.href).filter(h => h.startsWith(location.origin) && !/#|\.(jpe?g|png|webp|pdf|svg)$/i.test(h)))].slice(0, 60),
    };
  }, { LOCAL: LOCAL.source, CTA: CTA.source });
}

async function run(label, viewport, isMobile) {
  const ctx = await browser.newContext({
    viewport, isMobile, hasTouch: isMobile, deviceScaleFactor: 1, ignoreHTTPSErrors: false,
    userAgent: isMobile ? 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' : undefined,
  });
  const page = await ctx.newPage();
  const consoleErrors = [], pageErrors = [], failed = new Set(), mixed = new Set();
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); });
  page.on('pageerror', e => pageErrors.push(String(e).slice(0, 200)));
  page.on('requestfailed', r => { const t = r.failure()?.errorText || ''; if (!/ERR_ABORTED|ERR_BLOCKED_BY_CLIENT/.test(t)) failed.add(`${t} ${r.url().slice(0, 120)}`); });
  let mainHeaders = null, status = null, err = null;
  page.on('response', r => {
    if (r.status() >= 400) failed.add(`${r.status()} ${r.url().slice(0, 120)}`);
    if (url.startsWith('https') && r.url().startsWith('http:')) mixed.add(r.url().slice(0, 120));
  });
  const t0 = Date.now();
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    status = resp?.status() ?? null; mainHeaders = resp ? await resp.allHeaders() : null;
    await page.waitForLoadState('load', { timeout: 30000 }).catch(() => {});
  } catch (e) { err = String(e).split('\n')[0].slice(0, 200); }
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(2500);
  try {
    await page.evaluate(async () => { const h = Math.min(document.documentElement.scrollHeight, 16000); for (let y = 0; y < h; y += 700) { scrollTo(0, y); await new Promise(r => setTimeout(r, 110)); } scrollTo(0, 0); });
    await page.waitForTimeout(800);
  } catch {}
  let dom = null;
  try { dom = await inspect(page); } catch (e) { err = err || String(e).slice(0, 200); }
  let layout = null;
  try {
    layout = await page.evaluate(() => ({
      docWidth: document.documentElement.scrollWidth, vw: innerWidth, pageHeight: document.documentElement.scrollHeight,
      smallText: [...document.querySelectorAll('p, li, a, span, td')].filter(el => (el.innerText || '').trim().length > 15 && parseFloat(getComputedStyle(el).fontSize) < 12).length,
      smallTaps: [...document.querySelectorAll('a, button')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 24 || r.width < 24); }).length,
    }));
  } catch {}
  try { await page.screenshot({ path: `${OUT}/${label}-fold.png` }); } catch {}
  try {
    const h = Math.min(layout?.pageHeight || 4000, isMobile ? 6000 : 5200);
    await page.screenshot({ path: `${OUT}/${label}-full.png`, fullPage: true, clip: { x: 0, y: 0, width: viewport.width, height: h } });
  } catch {}
  const r = { status, err, loadMs, consoleErrors: consoleErrors.slice(0, 6), consoleErrorCount: consoleErrors.length, pageErrors: pageErrors.slice(0, 4),
    failed: [...failed].slice(0, 12), failedCount: failed.size, mixedContent: [...mixed].slice(0, 5), layout, dom,
    securityHeaders: mainHeaders ? ['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy'].filter(h => mainHeaders[h]) : null };
  // Internal pages + link check (desktop pass only).
  if (label === 'desktop' && dom?.internal?.length) {
    const want = /about|contact|portfolio|project|service|gallery|work/i;
    const picks = dom.internal.filter(h => want.test(new URL(h).pathname)).slice(0, 4);
    r.pages = [];
    for (const u of picks) {
      try {
        const resp = await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 40000 });
        await page.waitForTimeout(1200);
        const d = await inspect(page);
        r.pages.push({ url: u, status: resp?.status() ?? null, title: d.title, h1: d.h1, forms: d.forms, tel: d.tel, waWidget: d.waWidget, imgCount: d.imgCount, wordCount: d.wordCount });
      } catch (e) { r.pages.push({ url: u, error: String(e).split('\n')[0].slice(0, 120) }); }
    }
    const broken = [];
    // Sequential with a short pause (the local original ran these in parallel; the cloud version is gentler).
    for (const l of dom.internal.slice(0, 40)) {
      try { const res = await ctx.request.get(l, { timeout: 15000, maxRedirects: 5 }); if (res.status() >= 400) broken.push(`${res.status()} ${l}`); }
      catch { broken.push(`ERR ${l}`); }
      await new Promise(r => setTimeout(r, 700));
    }
    r.linksChecked = Math.min(40, dom.internal.length); r.brokenLinks = broken;
    try {
      const origin = new URL(dom.finalUrl).origin;
      const sm = await ctx.request.get(origin + '/sitemap.xml', { timeout: 12000 });
      const sm2 = sm.status() < 400 ? sm : await ctx.request.get(origin + '/sitemap_index.xml', { timeout: 12000 });
      const rb = await ctx.request.get(origin + '/robots.txt', { timeout: 12000 });
      r.sitemap = sm2.status() < 400 && /<(urlset|sitemapindex)/i.test(await sm2.text());
      r.robots = rb.status() < 400 && /user-agent/i.test(await rb.text());
    } catch { r.sitemap = null; r.robots = null; }
  }
  if (r.dom) delete r.dom.internal;
  await ctx.close();
  return r;
}

const result = { slug, url, auditedAt: started, method: 'Playwright 1.49 + Chromium, headless (GitHub Actions); desktop 1440x900, mobile 412x915 (Pixel 7 UA)', runs: {} };
result.runs.desktop = await run('desktop', { width: 1440, height: 900 }, false);
result.runs.mobile = await run('mobile', { width: 412, height: 915 }, true);
await browser.close();
fs.writeFileSync(`${OUT}/audit.json`, JSON.stringify(result, null, 1));
const d = result.runs.desktop;
console.log(slug, d.status ?? 'ERR', d.err ? 'error' : 'ok', `pages=${d.pages?.length ?? 0}`);
