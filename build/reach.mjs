// Quick check, before the slow harvest, that the picked business's website opens in a real browser.
// Tries the address as given, then plain http:// (some small sites have a broken SSL certificate but work
// without it). A bot block (403) still counts as reachable: the harvester handles those itself. A site whose
// every page is a JavaScript bot check (build/botcheck.mjs) does not count: the factory does not get past those.
// Prints one JSON line: {"ok":true,"url":"<working address>"} or {"ok":false,"why":"<error>"}; exit 0 either way.
// Usage: node build/reach.mjs <url>
import { chromium } from 'playwright';
import { botCheck } from './botcheck.mjs';

const url = process.argv[2];
const tries = [url];
if (url.startsWith('https://')) tries.push('http://' + url.slice(8));
const browser = await chromium.launch();
let result = { ok: false, why: 'no address' };
try {
  for (const u of tries) {
    const page = await browser.newPage();
    try {
      const r = await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const st = r?.status() ?? 0;
      if (st && st < 500) {
        const check = await botCheck(u);
        result = check ? { ok: false, why: `behind a ${check} bot check` } : { ok: true, url: u };
        break;
      }
      result = { ok: false, why: `HTTP ${st}` };
    } catch (e) { result = { ok: false, why: String(e.message).split('\n')[0].replace(/^page\.goto: /, '') }; }
    finally { await page.close(); }
  }
} finally { await browser.close(); }
console.log(JSON.stringify(result));
