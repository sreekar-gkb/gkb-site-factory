// Deploy with automatic repair (used by pipeline/daily.mjs and pipeline/restyle.mjs instead of calling deploy.mjs).
// deploy.mjs checks the site on a Cloudflare preview and again on production (rolling back on a failure). When either
// check fails, the failures are repaired like a failed local check (pipeline/repair.mjs: design, menu, content),
// the site is rebuilt and checked locally, and it is deployed again. At most 2 repair rounds.
// Usage: node pipeline/ship.mjs   exit 0 live · 1 Cloudflare/network trouble (retry as it is) · 2 failed checks it
//                                 could not repair (production unchanged or rolled back)
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { worthRerun } from './lib/verify-result.mjs';

const node = (...args) => { console.log(`\n--- ${args.join(' ')}`); return spawnSync('node', args, { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' }).status; };
for (let round = 0; ; round++) {
  const code = node('pipeline/deploy.mjs');
  if (code === 0) process.exit(0);
  if (code !== 3 && code !== 4) process.exit(1);
  const where = code === 3 ? 'preview' : 'live';
  if (round >= 2) { console.log(`Still failing on Cloudflare (${where}) after ${round} repair rounds`); process.exit(2); }
  // A check that crashed left no result: the site was not reachable there (network, TLS), nothing to repair; the
  // workflow retries the run from deploy (exit 1). Before 7 Dec 2026 this line crashed instead (SN Space, run 43).
  if (!fs.existsSync(`out/build/verify-${where}.json`)) { console.log(`The ${where} check on Cloudflare crashed without a result: Cloudflare or network trouble`); process.exit(1); }
  // The failed Cloudflare check becomes the result to repair from (repair.mjs and fix.mjs read verify.json).
  fs.copyFileSync(`out/build/verify-${where}.json`, 'out/build/verify.json');
  // Host-check failures are serving problems, not design/content ones: no repair round can fix them, and
  // calling repair anyway wasted rebuilds before exiting 2 (a strike). A missing noindex header on the host
  // is a build/_headers fault (exit 2, counted — a code fix resets it via the fingerprint); byte/HTTP
  // serving mismatches are Cloudflare propagation trouble (exit 1: retried from deploy, no strike).
  const hostFailed = (JSON.parse(fs.readFileSync('out/build/verify.json', 'utf8')).results || []).filter(r => !r.pass).map(r => r.check);
  const HOST_ONLY = /served unchanged|noindex header on every page|opens without errors on the host/;
  if (hostFailed.length && hostFailed.every(n => HOST_ONLY.test(n))) {
    if (hostFailed.some(n => /noindex header/.test(n))) { console.log(`The ${where} check lost the noindex header on Cloudflare (build/_headers fault, not repairable here): ${hostFailed.join('; ')}`); process.exit(2); }
    console.log(`The ${where} check failed only on serving (${hostFailed.join('; ')}): Cloudflare trouble, retrying from deploy`);
    process.exit(1);
  }
  console.log(`\n=== Repair ${round + 1}: the ${where} check on Cloudflare failed`);
  if (node('pipeline/repair.mjs') !== 0) { console.log('Nothing to repair automatically'); process.exit(2); }
  if (node('pipeline/build.mjs') !== 0) process.exit(2);
  // Local check before uploading again (a second run only when it could pass, like the pipeline's own verify).
  if (node('pipeline/verify.mjs') !== 0 && !(worthRerun().rerun && node('pipeline/verify.mjs') === 0)) {
    if (node('pipeline/repair.mjs') !== 0 || node('pipeline/build.mjs') !== 0 || node('pipeline/verify.mjs') !== 0) { console.log('The repaired site fails its local check'); process.exit(2); }
  }
}
