// The check of a deployed copy on Cloudflare (preview, then production), used by pipeline/deploy.mjs.
// The local verify (pipeline/verify.mjs) has already passed on these exact files, so the host only has to prove it
// serves them unchanged and that nothing about serving them breaks the pages:
//   1. every file of the build answers 2xx with the same bytes (SHA-256), so the pages, photos and scripts are the
//      ones verify checked;
//   2. Cloudflare applies the _headers rules (noindex on every page);
//   3. every page opens in a browser on the host with no console errors, failed requests or HTTP errors.
// Before 8 Dec 2026 the full verify ran on the preview and again on production: up to 30 minutes each on a large
// site (SN Space: 40 minutes of deploy) to check the same bytes a third time. This takes about 1-3 minutes.
// Writes a verify-style result ({ passed, at, url, results: [{ check, pass, details }] }) so pipeline/ship.mjs and
// repair.mjs read it like any check. Usage on its own: node pipeline/lib/host-check.mjs <dist folder> <url> [out.json]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

export async function hostCheck(dist, url, outFile) {
  const BASE = url.replace(/\/+$/, '');
  const results = [];
  const add = (check, pass, details = '') => { results.push({ check, pass: !!pass, details }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${check}${details ? `  (${details})` : ''}`); };
  // Files Cloudflare serves as they are. _headers/_redirects are rules, not files; 404.html is served with status 404.
  const files = walk(dist).map(f => path.relative(dist, f).split(path.sep).join('/')).filter(f => !/^_(headers|redirects|routes\.json)$/.test(f) && f !== '404.html');
  const urlOf = f => '/' + (f === 'index.html' ? '' : f.endsWith('/index.html') ? f.slice(0, -'index.html'.length) : f).split('/').map(encodeURIComponent).join('/');

  // 1. Same bytes on the host. Fetch follows Cloudflare's own redirects (/page.html -> /page, /dir -> /dir/).
  const bad = (await pool(files, 16, async f => {
    for (let n = 1; n <= 3; n++) {
      try {
        const r = await fetch(BASE + urlOf(f), { redirect: 'follow', signal: AbortSignal.timeout(30000) });
        if (r.status < 200 || r.status >= 300) { if (n === 3) return `${urlOf(f)}: HTTP ${r.status}`; continue; }
        const got = Buffer.from(await r.arrayBuffer());
        if (sha(got) === sha(fs.readFileSync(path.join(dist, f)))) return null;
        if (n === 3) return `${urlOf(f)}: different content on the host (${got.length} bytes, built ${fs.statSync(path.join(dist, f)).size})`;
      } catch (e) { if (n === 3) return `${urlOf(f)}: ${e.cause?.code || e.message}`; }
      await new Promise(res => setTimeout(res, 3000));
    }
  })).filter(Boolean);
  add(`every built file is served unchanged (${files.length} files)`, !bad.length, bad.slice(0, 6).join('; ') + (bad.length > 6 ? `; ... ${bad.length} in all` : ''));

  // Pages: every index.html except redirect stubs (pages the business does not have).
  const pages = files.filter(f => f === 'index.html' || f.endsWith('/index.html'))
    .filter(f => !fs.readFileSync(path.join(dist, f), 'utf8').includes('http-equiv="refresh"')).map(urlOf)
    .sort((a, b) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)));

  // 2. Headers from _headers (noindex) on every page.
  const noIdx = (await pool(pages, 16, async p => {
    try { const r = await fetch(BASE + p, { signal: AbortSignal.timeout(30000) }); await r.arrayBuffer(); return /noindex/i.test(r.headers.get('x-robots-tag') || '') ? null : `${p}: x-robots-tag "${r.headers.get('x-robots-tag')}"`; }
    catch (e) { return `${p}: ${e.cause?.code || e.message}`; }
  })).filter(Boolean);
  add('noindex header on every page', !noIdx.length, noIdx.slice(0, 6).join('; '));

  // 3. Every page opens in a browser on the host without errors (same filters as verify.mjs). In a child process with
  // a hard time limit: a Chromium that hangs (its GPU process never answers: seen on a Windows PC, 8 Dec 2026) is
  // killed and counts as a crash of the check (Cloudflare or machine trouble, retried), never a deploy that waits forever.
  // The child's own watchdog kills Chromium's whole process tree at the limit (exit 9); the parent's limit, 30 s later,
  // is the backstop if the child itself stops answering.
  const limitMs = Number(process.env.HOST_CHECK_LIMIT_MS) || Math.min(15 * 60000, 120000 + pages.length * 20000);
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--browser', BASE, JSON.stringify(pages), String(limitMs)],
    { encoding: 'utf8', timeout: limitMs + 30000, killSignal: 'SIGKILL', maxBuffer: 16 << 20, env: process.env });
  const line = String(r.stdout || '').trim().split(/\r?\n/).pop() || '';
  let errors;
  try { errors = JSON.parse(line).errors; } catch {
    const limit = limitMs >= 60000 ? `${Math.round(limitMs / 60000)} min` : `${Math.round(limitMs / 1000)} s`;
    const why = r.status === 9 || r.error?.code === 'ETIMEDOUT' || r.signal ? `did not finish in ${limit} (the browser hung)` : `crashed (exit ${r.status}): ${String(r.stderr || '').trim().split('\n').slice(-2).join(' ').slice(0, 300)}`;
    throw new Error(`browser check of ${BASE} ${why}`);
  }
  add(`every page opens without errors on the host (${pages.length} pages)`, !errors.length, errors.slice(0, 6).join(' | '));

  const passed = results.every(r => r.pass);
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ passed, at: new Date().toISOString(), url: BASE, host: true, results }, null, 1));
  return { ok: passed, failed: results.filter(r => !r.pass).map(r => `${r.check}${r.details ? `: ${r.details.slice(0, 200)}` : ''}`) };
}

// The browser part on its own (run by hostCheck as a child process): prints {"errors":[...]} as its last line.
// Software WebGL and no GPU process, like verify.mjs's software mode: nothing here depends on the machine's GPU.
// Chromium runs as a server so the watchdog can kill its whole process tree (server.kill()): killing only this
// process left Chromium running on Windows.
async function browserErrors(BASE, pages, limitMs) {
  const errors = [];
  const server = await chromium.launchServer({ headless: true, timeout: 60000, channel: process.env.PW_CHANNEL || undefined,
    args: ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  setTimeout(async () => { await Promise.race([server.kill().catch(() => {}), new Promise(r => setTimeout(r, 10000))]); process.exit(9); }, limitMs).unref();
  const browser = await chromium.connect(server.wsEndpoint());
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const noise = /^Failed to load resource: the server responded with a status of|^Permissions policy violation: compute-pressure/;
    await pool(pages, 4, async p => {
      const pg = await ctx.newPage();
      pg.on('console', m => { if (m.type() === 'error' && !noise.test(m.text())) errors.push(`${p}: ${m.text().slice(0, 200)}`); });
      pg.on('response', r => { if (r.status() >= 400) errors.push(`${p}: HTTP ${r.status()} ${r.url().startsWith(BASE) ? r.url().replace(BASE, '') : r.url().slice(0, 200)}`); });
      pg.on('pageerror', e => errors.push(`${p}: ${String(e).slice(0, 300)}`));
      pg.on('requestfailed', r => { if (r.url().startsWith(BASE) && !/ERR_ABORTED/.test(r.failure()?.errorText || '')) errors.push(`${p}: request failed ${r.url().replace(BASE, '')}`); });
      try {
        await pg.goto(BASE + p, { waitUntil: 'load', timeout: 60000 });
        await pg.waitForTimeout(1500); // scripts that start after load (3D, carousels, chat)
      } catch (e) { errors.push(`${p}: did not open (${String(e.message).split('\n')[0].slice(0, 160)})`); }
      await pg.close();
    });
  } finally { await browser.close().catch(() => {}); await server.close(); }
  return errors;
}

if (process.argv[2] === '--browser') {
  const errors = await browserErrors(process.argv[3], JSON.parse(process.argv[4]), Number(process.argv[5]) || 15 * 60000);
  process.stdout.write('\n' + JSON.stringify({ errors }) + '\n');
  process.exit(0);
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dist, url, out] = process.argv.slice(2);
  if (!dist || !url) { console.error('Usage: node pipeline/lib/host-check.mjs <dist folder> <url> [out.json]'); process.exit(2); }
  const t0 = Date.now();
  const r = await hostCheck(path.resolve(dist), url, out);
  console.log(`\n${r.ok ? 'HOST CHECK PASSED' : 'HOST CHECK FAILED'} in ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exit(r.ok ? 0 : 1);
}
