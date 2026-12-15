// Step 6 of the daily pipeline: publish the verified site to Cloudflare Pages, then check the live copy.
// Runs only after verify.mjs passed. One Cloudflare Pages project per business: https://<project>.pages.dev
// Needs CLOUDFLARE_API_TOKEN (permission: Account > Cloudflare Pages > Edit) and CLOUDFLARE_ACCOUNT_ID.
// Checked on the real host twice, all automatic, with pipeline/lib/host-check.mjs (every built file served
// unchanged, noindex on every page, every page opens without errors; verify.mjs already passed on these exact files):
//   1. upload to a Cloudflare preview address and check it there: a failure stops here and production is unchanged;
//   2. go live, then the same check on production: a failure rolls production back to the version that was live
//      before. Either way the run fails and the next scheduled retry resumes it from this step.
// Until 8 Dec 2026 both were the full verify (VERIFY_URL): up to 30 minutes each on a large site, for the same bytes.
// Then Lighthouse mobile on the live URL, so the email compares the live concept with the live original.
// Usage: node pipeline/deploy.mjs   exit 0 live; 3 the preview failed a check; 4 production failed a check (rolled back);
//                                   1 anything else (Cloudflare, network, sign-in): worth retrying as it is
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { hostCheck } from './lib/host-check.mjs';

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
// Cloudflare's API (project list, deployments, rollback); needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
const CF_ON = !!(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
const CF = CF_ON
  ? async (p, method = 'GET') => { const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${T.project}${p}`, { method, headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } }); const j = await r.json(); if (!j.success) throw new Error(JSON.stringify(j.errors).slice(0, 300)); return j.result; }
  : null;
// Account guard: a free account caps Pages projects (around 100); creating past it fails obscurely inside wrangler.
if (CF_ON) {
  try {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects?per_page=100&page=1`, { headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } });
    const j = await r.json();
    if (j.success) {
      const total = j.result_info?.total_count ?? j.result?.length ?? 0;
      const exists = (j.result || []).some(p => p.name === T.project);
      if (total >= 100 && !exists) { console.error(`Cloudflare account already has ${total} Pages projects (free cap ~100): cannot create ${T.project}. Delete old concept projects or ask Cloudflare for a higher limit.`); process.exit(1); }
      console.log(`Cloudflare Pages projects: ${total} on the account`);
    }
  } catch (e) { console.log(`Project-count guard skipped (${e.message.slice(0, 120)})`); }
}
// 1. Project (first time only). "already exists" is fine. --force creates a classic Pages project (wrangler 4.16x
//    otherwise delegates to Workers and fails on a prebuilt folder); later commands need no flag.
try { await run('npx', [...WRANGLER, 'pages', 'project', 'create', T.project, '--production-branch', 'main', '--force']); console.log(`Created Pages project ${T.project}`); }
catch (e) { if (!/already exists|8000002/i.test(e.message)) throw e; }

// The host check (pipeline/lib/host-check.mjs) on a deployed copy, once more on a miss (the network, a cold edge cache).
// Its output goes to the log. A check that crashes (no result file) counts as a failure, so production is rolled back:
// BnB's redesign stayed live unchecked when the production check crashed and the missing file stopped this script.
// A new project's address has no TLS certificate for the first minutes (SN Space, run 43: ERR_SSL_VERSION_OR_CIPHER_MISMATCH
// on every page for over a minute, then fine): the check waits until the address answers, up to 15 minutes. One that
// never answers: the caller decides — on preview that is infrastructure trouble (production untouched, exit 1);
// on production it must fall through to the rollback below, not exit past it (15 Dec 2026 audit: a bad production
// deployment that never answered stayed live because this used to process.exit(1)).
const waitServed = async url => {
  const until = Date.now() + 15 * 60000;
  for (let n = 0; Date.now() < until; n++) {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) }).catch(e => ({ status: 0, why: e.cause?.code || e.message }));
    if (r.status >= 200 && r.status < 400) { if (n) console.log(`${url} answers now (after ${n} tries)`); return true; }
    if (n % 3 === 0) console.log(`${url} does not answer yet (${r.status || r.why}): waiting for Cloudflare`);
    await new Promise(res => setTimeout(res, 20000));
  }
  console.error(`${url} never answered within 15 minutes`);
  return false;
};
const checkDeployed = async (url, out) => {
  if (!await waitServed(url)) return { ok: false, unreachable: true, failed: [`${url} never answered within 15 minutes: Cloudflare trouble`] };
  let crash = '';
  let last = null;
  for (let i = 1; i <= 2; i++) {
    fs.rmSync(out, { force: true });
    const t0 = Date.now();
    try {
      last = await hostCheck(DIST, url, out); crash = '';
      console.log(`Host check of ${url}: ${last.ok ? 'passed' : 'failed'} in ${Math.round((Date.now() - t0) / 1000)} s`);
      if (last.ok) return last;
    } catch (e) {
      // No result file: pipeline/ship.mjs reads that as Cloudflare or network trouble (retry from deploy), not a site to repair.
      crash = `the check crashed: ${String(e.message || e).split('\n')[0].slice(0, 300)}`; fs.rmSync(out, { force: true });
    }
    if (i === 1) { console.log(`Check of ${url} failed: once more in 30 s`); await new Promise(res => setTimeout(res, 30000)); }
  }
  return crash ? { ok: false, failed: [crash] } : last;
};
const deployTo = branch => run('npx', [...WRANGLER, 'pages', 'deploy', path.relative(process.cwd(), DIST), '--project-name', T.project, '--branch', branch, '--commit-dirty=true']);
const urlIn = out => (out.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev/) || [])[0];
const record = extra => fs.writeFileSync('out/build/deploy.json', JSON.stringify({ project: T.project, at: new Date().toISOString(), ...extra }, null, 1));

// (CF, the Cloudflare API helper, is defined above with the project-count guard.)

// 2. Preview first: the built files go to a preview address on Cloudflare (production untouched) and the full check
//    runs there, on the real host (its headers, paths, redirects and file serving). Only a pass goes live.
const pre = await deployTo('preview-check');
const previewUrl = urlIn(pre);
if (!previewUrl) { console.error(`No preview address in the upload output:\n${pre.slice(-600)}`); process.exit(1); }
console.log(`\n=== Check of the Cloudflare preview: ${previewUrl}`);
const preCheck = await checkDeployed(previewUrl, 'out/build/verify-preview.json');
if (!preCheck.ok) {
  record({ stage: 'preview', preview: previewUrl, failed: preCheck.failed });
  if (preCheck.unreachable) { console.error(`The preview address never answered; production is unchanged (Cloudflare trouble, retry):\n- ${preCheck.failed.join('\n- ')}`); process.exit(1); }
  console.error(`The preview on Cloudflare failed the check; production is unchanged:\n- ${preCheck.failed.join('\n- ')}`);
  process.exit(3); // a check failed (not Cloudflare trouble): pipeline/ship.mjs repairs and deploys again
}
console.log('Preview passed every check: going live');

// The production deployment live now, to roll back to if the new one fails its check.
const before = CF ? await CF('/deployments?env=production').then(d => d?.[0]?.id).catch(e => { console.log(`Could not read the current deployment (${e.message}): no rollback possible`); return null; }) : null;

// 3. Production (Cloudflare does not build anything, so no build minutes are used).
const out = await deployTo('main');
const preview = (out.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev/) || [])[0];
// The production address is the deployment address without its first label (Cloudflare adds a suffix
// to the project's subdomain when <project>.pages.dev is already taken by someone else).
const live = preview ? 'https://' + new URL(preview).hostname.split('.').slice(1).join('.') : `https://${T.project}.pages.dev`;
console.log(`Deployed: ${live}${preview ? ` (this deployment: ${preview})` : ''}`);

// 4. Live checks (the production alias can take a few seconds to switch).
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
// The full check again, on production. A failure rolls production back to what was live before (when there was a
// site before); the run is recorded as failed and the next scheduled retry resumes it from the deploy step.
const liveCheck = ok ? await checkDeployed(live, 'out/build/verify-live.json') : { ok: false, failed: [`live address: ${why}`] };
if (!liveCheck.ok) {
  let rolled = CF ? 'no earlier version to roll back to (first deployment, or the live deployment could not be read)' : 'rollback unavailable: no Cloudflare API token in this environment (wrangler login only)';
  if (before && CF) {
    try { await CF(`/deployments/${before}/rollback`, 'POST'); rolled = `rolled back to deployment ${before}`; }
    catch (e) { rolled = `rollback failed: ${e.message}`; }
  }
  record({ stage: 'production', live, preview, failed: liveCheck.failed, rollback: rolled });
  console.error(`Production failed the check after going live (${rolled}):\n- ${liveCheck.failed.join('\n- ')}`);
  process.exit(4); // a check failed on production (rolled back): pipeline/ship.mjs repairs and deploys again
}
console.log('Production passed every check');

// 5. Lighthouse mobile on the live URL (replaces the local numbers in verify.json).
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
} catch (e) {
  // Marked in verify.json/deploy.json, so nothing downstream presents local-runner numbers as measured live.
  verify.lighthouse_live_missing = true;
  try { fs.writeFileSync('out/build/verify.json', JSON.stringify(verify, null, 1)); } catch { /* the flag is best-effort */ }
  console.log(`Lighthouse on the live URL did not run (${e.message.slice(0, 200)}); the email must not claim live speed numbers.`);
}

record({ live, preview, lighthouseLive: !verify.lighthouse_live_missing, checked: { preview: previewUrl, production: live } });
