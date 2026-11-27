// Step 6 of the daily pipeline: publish the verified site to Cloudflare Pages, then check the live copy.
// Runs only after verify.mjs passed. One Cloudflare Pages project per business: https://<project>.pages.dev
// Needs CLOUDFLARE_API_TOKEN (permission: Account > Cloudflare Pages > Edit) and CLOUDFLARE_ACCOUNT_ID.
// After deploying it re-checks the live URL (HTTP 200, noindex header, GKB strip) and runs Lighthouse mobile
// on it, so the email compares the live concept with the live original, both measured over the internet.
// Usage: node pipeline/deploy.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const verify = JSON.parse(fs.readFileSync('out/build/verify.json', 'utf8'));
const DIST = path.resolve('out/sites', T.project, 'dist');
const run = (cmd, args, opts = {}) => new Promise((ok, bad) => execFile(cmd, args, { maxBuffer: 32 << 20, timeout: 600000, shell: process.platform === 'win32', ...opts },
  (e, so, se) => e ? bad(Object.assign(new Error(`${cmd} ${args.join(' ')} failed:\n${se || so}`.slice(0, 1500)), { so, se })) : ok(`${so}\n${se}`)));

if (!verify.passed) { console.error('verify.json is not a pass: nothing is published.'); process.exit(1); }
// In GitHub Actions: CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID. On a PC: a `npx wrangler@4 login` session works too.
if (!process.env.CLOUDFLARE_API_TOKEN) {
  try { await run('npx', ['--yes', 'wrangler@4', 'whoami']); console.log('Using the local wrangler login.'); }
  catch { console.error('Not signed in: set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, or run `npx wrangler@4 login`.'); process.exit(1); }
}

const WRANGLER = ['--yes', 'wrangler@4'];
// 1. Project (first time only). "already exists" is fine. --force creates a classic Pages project (wrangler 4.16x
//    otherwise delegates to Workers and fails on a prebuilt folder); later commands need no flag.
try { await run('npx', [...WRANGLER, 'pages', 'project', 'create', T.project, '--production-branch', 'main', '--force']); console.log(`Created Pages project ${T.project}`); }
catch (e) { if (!/already exists|8000002/i.test(e.message)) throw e; }

// 2. Upload the built files (Cloudflare does not build anything, so no build minutes are used).
const out = await run('npx', [...WRANGLER, 'pages', 'deploy', path.relative(process.cwd(), DIST), '--project-name', T.project, '--branch', 'main', '--commit-dirty=true']);
const preview = (out.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev/) || [])[0];
// The production address is the deployment address without its first label (Cloudflare adds a suffix
// to the project's subdomain when <project>.pages.dev is already taken by someone else).
const live = preview ? 'https://' + new URL(preview).hostname.split('.').slice(1).join('.') : `https://${T.project}.pages.dev`;
console.log(`Deployed: ${live}${preview ? ` (this deployment: ${preview})` : ''}`);

// 3. Live checks (the production alias can take a few seconds to switch).
let ok = false, why = '';
for (let i = 0; i < 12 && !ok; i++) {
  await new Promise(r => setTimeout(r, 5000));
  try {
    const r = await fetch(live, { signal: AbortSignal.timeout(20000) });
    const html = await r.text();
    ok = r.status === 200 && /noindex/i.test(r.headers.get('x-robots-tag') || '') && html.includes('Unofficial redesign concept by GKB Labs');
    why = `HTTP ${r.status}, x-robots-tag "${r.headers.get('x-robots-tag')}", strip ${html.includes('Unofficial redesign concept by GKB Labs')}`;
  } catch (e) { why = e.message; }
}
if (!ok) { console.error(`Live check failed: ${why}`); process.exit(1); }

// 4. Lighthouse mobile on the live URL (replaces the local numbers in verify.json).
try {
  const outFile = 'out/build/lighthouse-live.json';
  await run(process.execPath, [require.resolve('lighthouse/cli/index.js'), live + '/', '--quiet', '--output=json', `--output-path=${outFile}`,
    '--only-categories=performance,accessibility,best-practices', '--chrome-flags=--headless=new --no-sandbox'], { env: { ...process.env, CHROME_PATH: chromium.executablePath() }, shell: false });
  const lh = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  verify.lighthouse_local = verify.lighthouse;
  verify.lighthouse = { perf: Math.round(lh.categories.performance.score * 100), a11y: Math.round(lh.categories.accessibility.score * 100), bp: Math.round(lh.categories['best-practices'].score * 100),
    lcp_s: +(lh.audits['largest-contentful-paint'].numericValue / 1000).toFixed(1), cls: +lh.audits['cumulative-layout-shift'].numericValue.toFixed(3),
    tbt_ms: Math.round(lh.audits['total-blocking-time'].numericValue), weight_kb: Math.round(lh.audits['total-byte-weight'].numericValue / 1024), url: live };
  fs.writeFileSync('out/build/verify.json', JSON.stringify(verify, null, 1));
  console.log('Lighthouse (live):', JSON.stringify(verify.lighthouse));
} catch (e) { console.log(`Lighthouse on the live URL did not run (${e.message.slice(0, 200)}); the email uses the local numbers.`); }

fs.writeFileSync('out/build/deploy.json', JSON.stringify({ project: T.project, live, preview, at: new Date().toISOString() }, null, 1));
