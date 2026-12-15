// Saves a run's records to main without losing another run's (GitHub Actions, after daily-site.yml / restyle-site.yml).
// Two runs can finish minutes apart: a plain "pull --rebase" then conflicts on the shared files and the records are
// lost. Instead, only THIS run's changes are taken (three-way, against the commit the run started from) and applied
// on top of the latest main: registry entries by project, build attempts by business, redesigned sites by domain,
// the per-site folders sites/<project>/ and looks registry/looks/<project>-*; kit/LIBRARY.md is generated again.
// Retries if main moves meanwhile; exits 1 if the records could not be saved (the step fails, nothing is silent).
// Usage: node pipeline/save-records.mjs "<commit message>"
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import os from 'node:os';

const msg = process.argv[2] || 'Save records';
const sh = (c, o = {}) => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...o }).trim();
const readJson = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const base = sh('git rev-parse HEAD'); // the commit this run started from
const at = (rev, f) => { try { return sh(`git show ${rev}:${f}`); } catch { return ''; } };

// What this run changed, per file.
const KEYED = { 'registry/kit-sites.json': 'project', 'data/redesigned.json': 'domain' }; // arrays of records
const MAPS = ['data/build_attempts.json']; // objects keyed by business
const mine = {}, mineBase = {};
for (const f of [...Object.keys(KEYED), ...MAPS]) {
  if (!fs.existsSync(f)) continue;
  const now = readJson(fs.readFileSync(f, 'utf8'), null), was = readJson(at(base, f), Array.isArray(now) ? [] : {});
  if (now == null) continue;
  mineBase[f] = was;
  if (Array.isArray(now)) {
    const k = KEYED[f], before = new Map(was.map(r => [r[k], JSON.stringify(r)]));
    mine[f] = now.filter(r => before.get(r[k]) !== JSON.stringify(r));
  } else mine[f] = Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(was[k]) !== JSON.stringify(v)));
}
// Per-site files this run wrote (new or changed against the start commit).
// -z and no trim: sh() trims, which took the leading space off the first line (" M sites/...") so slice(3) made it
// "ites/..." and the first changed file was never saved (run 55: SN Space's content.json, 8 Dec 2026).
const changed = execSync('git status --porcelain -z --untracked-files=all -- sites registry/looks', { encoding: 'utf8' })
  .split('\0').filter(Boolean).map(l => l.slice(3));
const stash = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'records-'));
for (const f of changed) if (fs.existsSync(f)) { fs.mkdirSync(path.join(stash, path.dirname(f)), { recursive: true }); fs.copyFileSync(f, path.join(stash, f)); }
const count = Object.values(mine).reduce((n, v) => n + (Array.isArray(v) ? v.length : Object.keys(v).length), 0);
if (!count && !changed.length) { console.log('No records to save'); process.exit(0); }
console.log(`Records of this run: ${Object.entries(mine).map(([f, v]) => `${f} ${Array.isArray(v) ? v.length : Object.keys(v).length}`).join(', ')}; ${changed.length} site files`);

for (let attempt = 1; attempt <= 6; attempt++) {
  try {
    sh('git fetch -q origin main');
    sh('git reset -q --hard origin/main');
    for (const f of changed) if (fs.existsSync(path.join(stash, f))) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(path.join(stash, f), f); }
    for (const [f, v] of Object.entries(mine)) {
      const cur = readJson(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '', Array.isArray(v) ? [] : {});
      let out;
      if (Array.isArray(v)) { const k = KEYED[f]; out = [...cur]; for (const r of v) { const i = out.findIndex(x => x[k] === r[k]); if (i >= 0) out[i] = r; else out.push(r); } }
      else {
        // Counters merge by delta against the base this run started from: another run's strikes/passes recorded
        // meanwhile (latest main) are kept, this run's increment is added — a plain overwrite lost them.
        out = { ...cur }; const was = mineBase[f] || {};
        for (const [k, r] of Object.entries(v)) {
          const c = cur[k] || {}, b = was[k] || {};
          const delta = fld => Math.max(0, (r[fld] || 0) - (b[fld] || 0));
          out[k] = { ...c, ...r, failed: (c.failed || 0) + delta('failed'), total: (c.total || 0) + delta('total'), passed: (c.passed || 0) + delta('passed') };
        }
      }
      fs.writeFileSync(f, JSON.stringify(out, null, 1) + (f.startsWith('registry/') ? '\n' : ''));
    }
    sh('node pipeline/library.mjs');
    sh('git add -A registry/kit-sites.json registry/looks data/redesigned.json data/build_attempts.json kit/LIBRARY.md sites');
    if (!sh('git status --porcelain -- registry data kit/LIBRARY.md sites')) { console.log('Nothing new against main'); process.exit(0); }
    sh(`git commit -q -m ${JSON.stringify(msg)}`);
    sh('git push -q origin HEAD:main');
    console.log(`Records saved (attempt ${attempt})`);
    process.exit(0);
  } catch (e) { console.log(`Attempt ${attempt} did not save: ${String(e.stderr || e.message).split('\n')[0]}`); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 8000); }
}
console.error('Records could NOT be saved to main: re-run this step, or record them from this run\'s artifact');
process.exit(1);
