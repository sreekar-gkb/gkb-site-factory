// Speed of a live site (daily check, .github/workflows/check-live.yml): Lighthouse mobile on EVERY page of the live
// site (the pages in content.json). Each page runs once; a page that misses a limit runs twice more and the run with
// the median performance counts (one noisy run neither fails nor passes a page). The home page always gets three. Adds the
// result to out/build/verify-live.json as one more check, so pipeline/live-repair.mjs treats a slow live site like
// any other failure (repaired by pipeline/repair.mjs -> fix.mjs: a lighter hero, calmer motion).
// Limits: performance 80+, accessibility 90+, best practices 90+, layout shift (CLS) 0.1 or less.
// Env: LIVE_URL. Usage: node pipeline/live-speed.mjs
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const BASE = process.env.LIVE_URL.replace(/\/+$/, '');
const run = (...a) => new Promise((ok, bad) => execFile(...a, (e, so, se) => e ? bad(new Error(`${e.message}\n${se}`.slice(0, 600))) : ok(so)));
const once = async URL_ => {
  const out = 'out/build/lighthouse-live-check.json';
  await run(process.execPath, [require.resolve('lighthouse/cli/index.js'), URL_, '--quiet', '--output=json', `--output-path=${out}`,
    '--only-categories=performance,accessibility,best-practices', '--chrome-flags=--headless=new --no-sandbox'],
    { env: { ...process.env, CHROME_PATH: chromium.executablePath() }, timeout: 240000 });
  const lh = JSON.parse(fs.readFileSync(out, 'utf8'));
  return { perf: Math.round(lh.categories.performance.score * 100), a11y: Math.round(lh.categories.accessibility.score * 100), bp: Math.round(lh.categories['best-practices'].score * 100),
    lcp_s: +(lh.audits['largest-contentful-paint'].numericValue / 1000).toFixed(1), cls: +lh.audits['cumulative-layout-shift'].numericValue.toFixed(3),
    tbt_ms: Math.round(lh.audits['total-blocking-time'].numericValue), weight_kb: Math.round(lh.audits['total-byte-weight'].numericValue / 1024),
    // What moved (Rainbow: 0.149 on the runner, 0 on a fast machine): the biggest shifts' elements, so the cause shows in the Issue.
    shifts: (lh.audits['layout-shifts']?.details?.items || []).slice(0, 3).map(i => `${(+i.score || 0).toFixed(3)} ${i.node?.selector || '?'}`.slice(0, 140)) };
};
const f = 'out/build/verify-live.json';
const v = JSON.parse(fs.readFileSync(f, 'utf8'));
let site = {}; try { site = JSON.parse(fs.readFileSync('out/build/content.json', 'utf8')); } catch { /* home page only */ }
const paths = [...new Set(['/', ...(site.pages || []).map(p => p.path).filter(p => typeof p === 'string' && p.startsWith('/'))])];
const misses = m => [m.perf < 80 && `performance ${m.perf}`, m.a11y < 90 && `accessibility ${m.a11y}`, m.bp < 90 && `best practices ${m.bp}`, m.cls > 0.1 && `layout shift ${m.cls}`].filter(Boolean);
const pages = {}, bad = [], broke = [];
for (const p of paths) {
  const url = BASE + p;
  try {
    const runs = [await once(url).catch(() => once(url))];
    if (p === '/' || misses(runs[0]).length) for (let i = 0; i < 2; i++) runs.push(await once(url).catch(() => once(url)));
    runs.sort((a, b) => a.perf - b.perf);
    const m = { ...runs[runs.length === 3 ? 1 : 0], runs: runs.map(r => r.perf) };
    pages[p] = m;
    const why = misses(m);
    console.log(`${why.length ? 'FAIL' : 'ok  '} ${p}  perf ${m.perf} a11y ${m.a11y} bp ${m.bp} cls ${m.cls} lcp ${m.lcp_s}s ${why.length && m.shifts?.length ? `shifts: ${m.shifts.join('; ')}` : ''}`);
    if (why.length) bad.push(`${p}: ${why.join(', ')}${m.cls > 0.1 && m.shifts?.length ? ` (moved: ${m.shifts.join('; ')})` : ''}`);
  } catch (e) { broke.push(`${p}: ${String(e.message).split('\n')[0].slice(0, 120)}`); }
}
const check = broke.length === paths.length
  ? { check: 'Lighthouse mobile on the live site ran', pass: false, details: broke.slice(0, 3).join(' | ') }
  : { check: `Lighthouse mobile on every live page (${paths.length} pages)`, pass: !bad.length && !broke.length,
      details: [...bad, ...broke.map(b => `did not run: ${b}`)].slice(0, 8).join(' | ') || `home ${JSON.stringify(pages['/'] || {})}` };
v.lighthouse = pages['/']; v.lighthousePages = pages;
console.log(`${check.pass ? 'PASS' : 'FAIL'}  ${check.check}  -  ${check.details}`);
v.results.push(check); v.passed = v.results.every(r => r.pass);
fs.writeFileSync(f, JSON.stringify(v, null, 1));
