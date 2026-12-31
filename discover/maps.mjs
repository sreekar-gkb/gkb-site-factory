// Google Maps discovery (headless browser, no API key). Slow on purpose.
// Usage: node discover/maps.mjs <searches-per-run>
// Reads data/discovery_queries.json, runs the next N searches that have never run, and writes
// out/maps/<n>.json with every result card. Only the results list is read (no per-business page
// visits), which keeps request volume low.
//
// Politeness / safety rules:
//  - one search at a time; 3-6 min pause between searches
//  - 20-40 s pause between scrolls of the results list; at most 8 scrolls (~60-80 results)
//  - if Google shows a CAPTCHA / "unusual traffic" page the run STOPS (no retries, no bypass) and
//    out/maps/blocked.json is written so the Issue reports it
import { chromium } from 'playwright';
import fs from 'node:fs';

const N = Math.max(1, Number(process.argv[2] || 3));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pause = (a, b) => sleep(a + Math.random() * (b - a));
const queries = JSON.parse(fs.readFileSync('data/discovery_queries.json', 'utf8'));
// Hyderabad first (the planned list); when every planned search has run, the next city's searches are
// added automatically, in this order, so discovery never stops.
const CITIES = ['Bengaluru', 'Chennai', 'Pune', 'Vijayawada', 'Visakhapatnam', 'Mumbai', 'Kochi', 'Coimbatore', 'Ahmedabad', 'Delhi',
  // Added 31 Dec 2026 when the first ten had all run: Telugu-state cities first, then other large cities.
  'Warangal', 'Guntur', 'Nellore', 'Tirupati', 'Kakinada', 'Rajahmundry', 'Karimnagar', 'Nizamabad',
  'Kolkata', 'Jaipur', 'Lucknow', 'Chandigarh', 'Indore', 'Nagpur', 'Surat', 'Vadodara', 'Bhubaneswar',
  'Thiruvananthapuram', 'Mysuru', 'Mangaluru', 'Madurai', 'Goa', 'Nashik', 'Bhopal', 'Dehradun'];
if (!queries.some(q => !q.done_at)) {
  const next = CITIES.find(c => !queries.some(q => q.q.includes(c)));
  if (next) for (const t of ['interior designers in', 'interior design studio', 'home interiors company', 'modular kitchen interiors', 'office interior designers', 'luxury interior designers'])
    queries.push({ q: `${t} ${next}`, kind: `new city: ${next}`, done_at: null });
}
const todo = queries.filter(q => !q.done_at).slice(0, N);
fs.mkdirSync('out/maps', { recursive: true });
if (!todo.length) { console.log('All planned searches have run. Add more to data/discovery_queries.json.'); process.exit(0); }

const BLOCK = /unusual traffic|not a robot|recaptcha|\/sorry\//i;
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ locale: 'en-IN', viewport: { width: 1366, height: 900 }, timezoneId: 'Asia/Kolkata' });
const page = await ctx.newPage();

async function blocked() {
  const url = page.url();
  const txt = await page.evaluate(() => document.body?.innerText?.slice(0, 2000) || '').catch(() => '');
  return BLOCK.test(url) || BLOCK.test(txt);
}

async function consent() {
  if (!/consent\.google/.test(page.url())) return;
  // The normal cookie choice page shown to visitors; choose "Reject all" like a person would.
  const btn = page.getByRole('button', { name: /reject all/i }).first();
  if (await btn.count()) { await btn.click(); await page.waitForLoadState('domcontentloaded'); await pause(3000, 5000); }
}

const results = [];
for (const [i, q] of todo.entries()) {
  if (i > 0) { const m = 3 + Math.random() * 3; console.log(`  pausing ${m.toFixed(1)} min before the next search`); await sleep(m * 60000); }
  console.log(`Search ${i + 1}/${todo.length}: "${q.q}"`);
  await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(q.q)}?hl=en`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await pause(4000, 7000);
  await consent();
  if (await blocked()) {
    fs.writeFileSync('out/maps/blocked.json', JSON.stringify({ at: new Date().toISOString(), query: q.q, url: page.url() }));
    console.log('STOPPED: Google showed a CAPTCHA / unusual-traffic page. Not retrying.');
    break;
  }
  const feed = page.locator('[role="feed"]').first();
  if (!(await feed.count())) {
    // A single exact match opens a place page instead of a list; record nothing and move on.
    console.log('  no results list (single match or empty)');
    q.done_at = new Date().toISOString(); q.found = 0; continue;
  }
  let lastCount = 0, scrolls = 0;
  while (scrolls < 8) {
    const count = await page.locator('[role="feed"] a[href*="/maps/place/"]').count();
    const end = await page.getByText(/you've reached the end of the list/i).count();
    if (end || (scrolls > 0 && count === lastCount)) break;
    lastCount = count;
    await feed.evaluate(el => el.scrollBy(0, el.scrollHeight));
    scrolls++;
    await pause(20000, 40000);
    if (await blocked()) break;
  }
  const cards = await page.evaluate(() => {
    const out = [];
    const decode = h => { try { const u = new URL(h); return u.hostname.endsWith('google.com') && u.searchParams.get('q') ? u.searchParams.get('q') : h; } catch { return h; } };
    for (const a of document.querySelectorAll('[role="feed"] a[href*="/maps/place/"]')) {
      const card = a.closest('[role="article"]') || a.parentElement;
      const text = card?.innerText || '';
      const star = card?.querySelector('[role="img"][aria-label*="star" i]')?.getAttribute('aria-label') || '';
      const web = [...(card?.querySelectorAll('a[href]') || [])].map(x => decode(x.href))
        .find(h => /^https?:/.test(h) && !/google\.(com|co\.in)\/(maps|search)|\/maps\/place\//.test(h));
      const href = a.href;
      out.push({
        name: a.getAttribute('aria-label') || '',
        maps_place_url: href,
        place_id: (href.match(/!19s(ChIJ[^!?&]+)/) || [])[1] || '',
        rating: (star.match(/([\d.]+)\s*star/i) || [])[1] || '',
        review_count: ((star.match(/([\d,]+)\s*review/i) || [])[1] || '').replace(/,/g, ''),
        website: web || '',
        phone: (text.match(/(\+91[\s-]?\d{5}[\s-]?\d{5}|0\d{2,4}[\s-]?\d{3,4}[\s-]?\d{4}|\b[6-9]\d{4}\s?\d{5}\b)/) || [])[1] || '',
        lines: text.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 8),
      });
    }
    return out;
  });
  console.log(`  ${cards.length} results after ${scrolls} scroll(s)`);
  for (const c of cards) results.push({ ...c, found_by: q.q, found_at: new Date().toISOString() });
  q.done_at = new Date().toISOString(); q.found = cards.length;
}
await browser.close();
fs.writeFileSync('out/maps/results.json', JSON.stringify(results, null, 1));
fs.writeFileSync('data/discovery_queries.json', JSON.stringify(queries, null, 1));
console.log(`Maps: ${results.length} result cards from ${todo.filter(q => q.done_at).length} search(es)`);
