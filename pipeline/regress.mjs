// Regression check of one live site: does the CURRENT kit and pipeline code still build it, and does it still pass?
// Run for every live site on each change to kit/, pipeline/ or build/ (.github/workflows/regress.yml), so a change that
// breaks a site fails there instead of in the next 06:00 daily run. Nothing is deployed, recorded or sent, and no model
// is called (the model keys are removed from the environment: a step that tries to ask one fails here, loudly).
//   1. their kept harvest + reviewed map -> content (pipeline/map-apply.mjs)
//   2. build with the design locked (LOCK_DESIGN=1, as a rebuild of a live site; pipeline/build.mjs)
//   3. every verify check except the timed ones (VERIFY_SKIP_TIMED=1: LCP, smooth scrolling, Lighthouse measure the
//      runner as much as the site)
//   4. design kept: the layout of every slot, fonts, accent and mode equal the registry's (registry/kit-sites.json)
//   5. look kept: the photo-free home page still looks like the LIVE site's, shot the same way (pipeline/looks.mjs self)
// No repair round: a check that only passes after a repair is a regression too.
// Usage: node pipeline/regress.mjs <project> [harvest.tar.gz]
//   The harvest comes from the given file, else out/harvests/<project>.tar.gz, else the "harvests" release (gh).
// Writes out/regress/<project>.json and <project>.md (also appended to $GITHUB_STEP_SUMMARY). Exit 0 only if all pass.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as L from './lib/layouts.mjs';

const P = process.argv[2];
if (!P) { console.error('Usage: node pipeline/regress.mjs <project> [harvest.tar.gz]'); process.exit(2); }
const read = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const reg = read('registry/kit-sites.json', []).find(r => r.project === P);
const OUT = 'out/regress'; fs.mkdirSync(OUT, { recursive: true });
const result = { project: P, name: reg?.name, url: reg?.url, at: new Date().toISOString(), checks: [] };
const check = (name, pass, details = '') => { result.checks.push({ name, pass: !!pass, details }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${details ? `  (${details})` : ''}`); };

// No model can be reached from here.
const env = { ...process.env, LOCK_DESIGN: '1', VERIFY_SKIP_TIMED: '1' };
for (const k of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'CLOUDFLARE_AI_TOKEN', 'GITHUB_MODELS_TOKEN', 'CLOUDFLARE_API_TOKEN']) delete env[k];
const run = (name, args, timeoutMin) => {
  const t0 = Date.now(); console.log(`\n=== ${name}`);
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', env, timeout: timeoutMin * 60000 });
  const s = Math.round((Date.now() - t0) / 1000);
  return { ok: r.status === 0, seconds: s, exit: r.status ?? String(r.signal || r.error?.message) };
};

function finish() {
  result.passed = result.checks.length > 0 && result.checks.every(c => c.pass);
  result.finished = new Date().toISOString();
  fs.writeFileSync(`${OUT}/${P}.json`, JSON.stringify(result, null, 1));
  const md = [`### ${result.passed ? 'PASS' : 'FAIL'} ${reg?.name || P}`, '', '| Check | Result | Details |', '|---|---|---|',
    ...result.checks.map(c => `| ${c.name} | ${c.pass ? 'pass' : '**fail**'} | ${String(c.details).replace(/\|/g, '/').replace(/\r?\n/g, ' ').slice(0, 400)} |`), ''].join('\n');
  fs.writeFileSync(`${OUT}/${P}.md`, md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  console.log(`\n${result.passed ? 'REGRESSION CHECK PASSED' : 'REGRESSION CHECK FAILED'}: ${P}`);
  process.exit(result.passed ? 0 : 1);
}

try {
  if (!reg?.layout) throw new Error(`${P} is not a kit site in registry/kit-sites.json`);
  // 0. out/build as a rebuild of a live site finds it: the kept harvest and the site's records.
  fs.rmSync('out/build', { recursive: true, force: true }); fs.mkdirSync('out/build', { recursive: true });
  let tgz = process.argv[3] || `out/harvests/${P}.tar.gz`;
  if (!fs.existsSync(tgz)) {
    fs.mkdirSync('out/harvests', { recursive: true });
    const g = spawnSync('gh', ['release', 'download', 'harvests', '-p', `${P}.tar.gz`, '-D', 'out/harvests', '--clobber'], { stdio: 'inherit' });
    if (g.status !== 0) throw new Error(`no kept harvest for ${P} (release "harvests")`);
    tgz = `out/harvests/${P}.tar.gz`;
  }
  const x = spawnSync('tar', ['-xzf', tgz, '-C', 'out/build'], { stdio: 'inherit' });
  if (x.status !== 0 || !fs.existsSync('out/build/site/site.json')) throw new Error(`the harvest ${tgz} did not unpack to out/build/site/site.json`);
  for (const f of ['target.json', 'map.json', 'spec.json']) {
    if (!fs.existsSync(`sites/${P}/${f}`)) throw new Error(`sites/${P}/${f} is missing`);
    fs.copyFileSync(`sites/${P}/${f}`, `out/build/${f}`);
  }

  // 1-2. Content and build.
  let r = run('Content from their map', ['pipeline/map-apply.mjs', 'out/build/map.json'], 10);
  check('content from their kept harvest and map', r.ok, r.ok ? `${r.seconds} s` : `exit ${r.exit}`);
  if (!r.ok) finish();
  r = run('Build (design locked)', ['pipeline/build.mjs'], 25);
  const err = fs.existsSync('out/build/build-error.log') ? fs.readFileSync('out/build/build-error.log', 'utf8').trim().split('\n').slice(-3).join(' ') : '';
  check('builds with the current kit', r.ok, r.ok ? `${r.seconds} s` : `exit ${r.exit} ${err}`.slice(0, 400));
  if (!r.ok) finish();

  // 3. Every check (timed ones left out).
  r = run('Verify (timed checks left out)', ['pipeline/verify.mjs'], 60);
  const v = read('out/build/verify.json');
  if (!v) check('verify ran', false, `stopped without a result (exit ${r.exit})`);
  else {
    // A failure the live site already has (registry/regress-known.json, same check and same details) is reported, not failed.
    const known = read('registry/regress-known.json', {})[P] || [];
    const isKnown = c => known.some(k => k.check === c.check && k.details === String(c.details || ''));
    const failed = v.results.filter(c => !c.pass), fresh = failed.filter(c => !isKnown(c)), old = failed.filter(isKnown);
    const say = c => `${c.check}${c.details ? `: ${String(c.details).slice(0, 160)}` : ''}`;
    check(`every verify check (${v.results.length} checks)`, !fresh.length,
      [...fresh.map(say), ...old.map(c => `known, the live site has it too: ${say(c)}`)].join(' ; ') || `${r.seconds} s`);
    // A known failure that no longer happens: its entry can go.
    for (const k of known) if (!failed.some(c => c.check === k.check && String(c.details || '') === k.details)) console.log(`Known failure no longer seen (remove it from registry/regress-known.json): ${k.check}: ${k.details}`);
  }

  // 4. Design kept: what this build would record equals what the registry recorded when it went live.
  const spec = read('out/build/spec.json'), site = read('out/build/content.json');
  const now = L.layoutOf(spec, site), diffs = [];
  for (const s of L.LAYOUT_SLOTS) {
    const a = reg.layout[s] ? L.key(s, reg.layout[s].variant, reg.layout[s].params) : 'not shown';
    const b = now[s] ? L.key(s, now[s].variant, now[s].params) : 'not shown';
    if (a !== b) diffs.push(`${s}: live ${a} -> now ${b}`);
  }
  for (const k of ['fontPair', 'accent', 'mode', 'ground']) {
    const a = k === 'accent' ? reg.accent : reg[k], b = k === 'accent' ? spec.palette?.accent : spec[k];
    if (a !== undefined && JSON.stringify(a) !== JSON.stringify(b)) diffs.push(`${k}: live ${JSON.stringify(a)} -> now ${JSON.stringify(b)}`);
  }
  check('design kept (every slot layout, fonts, accent, mode)', !diffs.length, diffs.join(' ; '));

  // 5. Look kept (needs verify's photo-free home shots).
  if (fs.existsSync('out/build/shots/home-1440-plain.png')) {
    r = run('Looks like its live version', ['pipeline/looks.mjs', 'self'], 5);
    const lk = read('out/build/looks-self.json');
    check('looks like its live version (photo-free home page)', r.ok, lk ? (lk.note || `against ${lk.against}: desktop ${JSON.stringify(lk.desktop)}, phone ${JSON.stringify(lk.phone)}, limit ${JSON.stringify(lk.limit)}`) : `exit ${r.exit}`);
  } else check('looks like its live version (photo-free home page)', false, 'verify took no home-page shots');
} catch (e) { check('regression run', false, e.message); }
finish();
