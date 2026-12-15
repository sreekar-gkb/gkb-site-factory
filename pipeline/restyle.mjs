// Restyle a LIVE site in GitHub Actions (.github/workflows/restyle-site.yml): rebuild it with the current kit, give
// it their own fonts and theme, redesign it, or change one slot's layout; check everything; deploy only when every
// check passes; record it. Nothing about a live site is changed on a PC.
// Policy: a site's first design is final (unique when it is made: daily.mjs's look-alike gate and no layout reuse).
// LOCKED since 7 Dec 2026: a deployed design is never changed automatically (see LOCK_DESIGN below).
// Nothing restyles a live site on a schedule. A restyle happens only to repair something broken or odd: the daily
// live check (pipeline/live-repair.mjs) starts a "rebuild" (design kept) on day 1 and then asks a person (it never
// redesigns); only a person can start a design change, with unlock_design = yes.
//   out/build must hold the site's kept harvest (GitHub release "harvests": site/, brand.json, sources.json,
//   photos.json) and its records from sites/<project>/ (target.json, map.json, spec.json); the workflow puts them there.
// Usage: node pipeline/restyle.mjs <change>
//   rebuild              same design, current kit and content code (fixes, page parity, maps...)
//   brand                same design, with their logo and brand colours read from their site now (pipeline/rebrand.mjs):
//                        corrects a site whose harvest missed its logo or took a colour that is not theirs
//   own-theme            their own fonts and light/dark theme (pipeline/retheme.mjs), layouts kept
//   redesign             a new design by the design step (free models; no layout any other site has)
//   redesign-new         the same, and nothing of the current design kept (its layouts, font pair, accent): for a disliked site
//   slot=variant[,...]   one or more slots to another variant no other site uses, e.g. stats=rings
//   DEPLOY=0             everything except deploy and record
// Writes out/build/status.json and summary.md (the Issue body).
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as L from './lib/layouts.mjs';
import { worthRerun } from './lib/verify-result.mjs';

const change = process.argv[2] || 'rebuild';
const canDeploy = process.env.DEPLOY !== '0';
const read = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const T = read('out/build/target.json');
const status = { started: new Date().toISOString(), project: T?.project, change, steps: [], outcome: 'failed' };
// Once built and deployed, a site's design is final. A rebuild keeps it exactly (LOCK_DESIGN=1: the repair and build
// steps change no layout and move no photo; only content, menu, map and kit fixes). Any change of design (redesign,
// redesign-new, own-theme, slot=variant) needs a person's explicit choice: DESIGN_UNLOCK=yes (restyle-site.yml input
// "unlock_design"), which nothing automatic ever sets (pipeline/live-repair.mjs starts rebuilds only).
// "brand" keeps every layout too: only their logo and accent colour are corrected from their own site.
if (change === 'rebuild' || change === 'brand') process.env.LOCK_DESIGN = '1';
else if (process.env.DESIGN_UNLOCK !== 'yes') {
  console.error(`"${change}" would change the design of a live site, which is final once deployed. Only a person can allow it: start "Restyle a live site" by hand with unlock_design = yes.`);
  process.exit(1);
}
const save = () => fs.writeFileSync('out/build/status.json', JSON.stringify(status, null, 1));
// Secrets scoped per step (as in pipeline/daily.mjs): browsing/build steps get none; model and deploy steps keep theirs.
const SECRET_KEYS = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'GITHUB_MODELS_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN'];
const MODEL_STEP = /New design|Repair what failed|Automatic fix|Deploy to Cloudflare/;
function step(name, cmd, args, { allowFail = false, env = {}, cwd } = {}) {
  const t0 = Date.now(); console.log(`\n=== ${name}`);
  const stepEnv = { ...process.env, ...env };
  if (!MODEL_STEP.test(name)) for (const k of SECRET_KEYS) delete stepEnv[k];
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: stepEnv, cwd, timeout: 75 * 60000 }); // 75: deploying with two repair rounds
  const s = { name, ok: r.status === 0, seconds: Math.round((Date.now() - t0) / 1000) };
  status.steps.push(s); save();
  if (!s.ok && !allowFail) throw new Error(`${name} failed`);
  return s.ok;
}
// Speed checks can trip on a busy runner: one more full pass, but only when a second run could pass (it crashed, or
// only timed checks failed: pipeline/lib/verify-result.mjs). Other failures go straight to repair.
const verifyOnce = () => {
  if (step('Verify', 'node', ['pipeline/verify.mjs'], { allowFail: true })) return true;
  const again = worthRerun();
  if (!again.rerun) { console.log(`Verify: not run again, ${again.why}`); return false; }
  console.log(`Verify: once more (${again.why})`);
  return step('Verify (second pass)', 'node', ['pipeline/verify.mjs'], { allowFail: true });
};
// Automatic repair (pipeline/repair.mjs: design, a menu too long for one row, content) when a check fails: repaired,
// rebuilt, verified again, at most twice.
const verify = () => {
  let ok = verifyOnce();
  for (let round = 1; !ok && round <= 2; round++) {
    if (!step(`Automatic fix ${round}`, 'node', ['pipeline/repair.mjs'], { allowFail: true })) break;
    step(`Build (fix ${round})`, 'node', ['pipeline/build.mjs']);
    ok = verifyOnce();
  }
  return ok;
};

try {
  if (!T || !fs.existsSync('out/build/site/site.json') || !fs.existsSync('out/build/map.json') || !fs.existsSync('out/build/spec.json'))
    throw new Error('out/build needs target.json, map.json, spec.json and the kept harvest (site/site.json)');
  // Their logo and brand colours as their site shows them now: a fresh harvest in a separate folder, of which only the
  // logo and colours are taken (photos and text stay the kept harvest's, so the map still fits).
  if (change === 'brand') {
    const dir = fs.mkdtempSync('/tmp/rebrand-'); fs.mkdirSync(`${dir}/out/build`, { recursive: true });
    fs.copyFileSync('out/build/target.json', `${dir}/out/build/target.json`);
    step('Fresh look at their site (logo and colours)', 'node', [`${process.cwd()}/build/harvest.mjs`], { cwd: dir });
    step('Their logo and brand colours', 'node', ['pipeline/rebrand.mjs', dir]);
  }
  // Content: their kept harvest through the current content code (page plan, repairs) with their reviewed map.
  step('Content from their map', 'node', ['pipeline/map-apply.mjs', 'out/build/map.json']);
  // A repair started by the daily live check (pipeline/live-repair.mjs): the checks that failed on the live site
  // are repaired first (a slow live first screen gets a lighter hero even when the local check would pass).
  if (process.env.FIX_CHECKS) {
    fs.writeFileSync('out/build/verify.json', JSON.stringify({ passed: false, from: 'live check', results: process.env.FIX_CHECKS.split('|').filter(Boolean).map(s => { const [check, ...d] = s.split('::'); return { check, pass: false, details: d.join('::') }; }) }, null, 1));
    step('Repair what failed on the live site', 'node', ['pipeline/repair.mjs'], { allowFail: true });
  }
  // Design.
  if (change === 'own-theme') step('Their own fonts and theme', 'node', ['pipeline/retheme.mjs']);
  else if (change === 'redesign') step('New design (no layout reuse)', 'node', ['pipeline/spec-ai.mjs']);
  // Asked for because the design was disliked: nothing of the current design is kept (layouts, fonts, accent).
  else if (change === 'redesign-new') step('New design, nothing of the current one kept', 'node', ['pipeline/spec-ai.mjs'], { env: { AWAY_FROM_CURRENT: '1' } });
  else if (change !== 'rebuild' && change !== 'brand') {
    const spec = read('out/build/spec.json'), site = read('out/build/content.json');
    const used = L.used(read('registry/kit-sites.json', []), T.project);
    for (const pair of change.split(',')) {
      const [slot, v] = pair.split('=').map(s => s.trim());
      if (!L.LAYOUT_SLOTS.includes(slot) || !L.variants(slot).includes(v)) throw new Error(`"${pair}": slot=variant from kit/src/design/catalog.json (see kit/LIBRARY.md)`);
      if (slot !== 'motion' && !L.fits(site, slot, v)) throw new Error(`${v} does not suit their ${slot} content (catalog.json "min")`);
      const p = L.combos(slot, v).find(c => !used[slot].has(L.key(slot, v, c)));
      if (!p) throw new Error(`every ${slot} ${v} layout is used by another site`);
      if (slot === 'motion') spec.motion = v; else spec.recipe[slot] = v;
      spec.params = { ...(spec.params || {}), [slot]: p };
      console.log(`${slot}: ${v} ${JSON.stringify(p)}`);
    }
    spec.layout = L.layoutOf(spec, site);
    fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
  }
  step('Build', 'node', ['pipeline/build.mjs']);
  let ok = verify();
  // A rebuild is a repair: the site keeps its design (it was unique when it went live and its look is recorded), so
  // the look-alike gate does not apply and nothing is restyled. A change of design (redesign, own-theme, a slot) must
  // still look different from every other site: moved away automatically, up to twice, avoiding every look-alike so far.
  if (ok && change !== 'rebuild' && change !== 'brand' && !step('Looks different from the other sites', 'node', ['pipeline/looks.mjs', 'check'], { allowFail: true })) {
    const avoid = new Set(read('out/build/looks.json', {}).alike || []);
    let different = false;
    for (let t = 1; t <= 2 && ok && !different; t++) {
      step(`Design moved away from look-alikes (${t})`, 'node', ['pipeline/spec-ai.mjs'], { env: { LOOKS_AVOID: [...avoid].join(',') } });
      step(`Build again (${t})`, 'node', ['pipeline/build.mjs']);
      ok = verify();
      different = ok && step(`Looks different (try ${t + 1})`, 'node', ['pipeline/looks.mjs', 'check'], { allowFail: true });
      (read('out/build/looks.json', {}).alike || []).forEach(a => avoid.add(a));
    }
    ok = ok && different;
  }
  if (!ok) throw new Error('checks failed: nothing deployed (see verify.json / looks.json)');
  // No section layout of another site (the design steps guarantee it; a rebuild or own-theme keeps the old one).
  const spec = read('out/build/spec.json'), site = read('out/build/content.json');
  spec.layout = L.layoutOf(spec, site); fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
  const used = L.used(read('registry/kit-sites.json', []), T.project);
  status.sharedLayouts = L.LAYOUT_SLOTS.filter(s => spec.layout[s] && used[s].has(L.key(s, spec.layout[s].variant, spec.layout[s].params)))
    .map(s => `${s} ${spec.layout[s].variant} (as ${used[s].get(L.key(s, spec.layout[s].variant, spec.layout[s].params))})`);
  if (!canDeploy) status.outcome = 'checked, not deployed (DEPLOY=0)';
  else {
    // Checked on a Cloudflare preview and on production (rolled back on a failure); a failed check there is repaired
    // and deployed again, at most twice (pipeline/ship.mjs).
    step('Deploy to Cloudflare Pages (checked there, repaired if needed)', 'node', ['pipeline/ship.mjs']);
    status.live = read('out/build/deploy.json')?.live; status.outcome = 'live';
    step('Save its look for future comparisons', 'node', ['pipeline/looks.mjs', 'save'], { allowFail: true });
    // Record: registry (so no later site reuses its layouts), the run records and the library's capacity.
    const reg = read('registry/kit-sites.json', []);
    const r = reg.find(x => x.project === T.project) || (reg.push({ project: T.project, slug: T.slug, name: T.name }), reg.at(-1));
    Object.assign(r, { url: status.live || r.url, fontPair: spec.fontPair, ground: spec.ground, accent: spec.palette.accent, mode: spec.mode, shape: spec.shape, cards: spec.cards,
      buttons: spec.buttons, heads: spec.heads, eyebrow: spec.eyebrow, texture: spec.texture, rhythm: spec.rhythm || 'band-first', recipe: spec.recipe, motion: spec.motion,
      params: spec.params, layout: spec.layout, restyled: new Date().toISOString().slice(0, 10) });
    fs.writeFileSync('registry/kit-sites.json', JSON.stringify(reg, null, 1) + '\n');
    fs.mkdirSync(`sites/${T.project}`, { recursive: true });
    for (const f of ['target.json', 'map.json', 'content.json', 'spec.json', 'verify.json', 'looks.json', 'deploy.json', 'status.json']) if (fs.existsSync(`out/build/${f}`)) fs.copyFileSync(`out/build/${f}`, `sites/${T.project}/${f}`);
    step('Library capacity', 'node', ['pipeline/library.mjs'], { allowFail: true });
  }
} catch (e) { status.why = e.message; console.log(`\nSTOPPED: ${e.message}`); }
status.finished = new Date().toISOString(); save();

const v = read('out/build/verify.json'), lk = read('out/build/looks.json'), spec = read('out/build/spec.json');
const lines = [`## Restyle ${T?.name || status.project}: ${status.outcome}`, `Change: \`${change}\`${status.live ? `  \n**Live: ${status.live}**` : ''}`];
if (status.why) lines.push(`\n**Stopped:** ${status.why}`);
{ const dj = read('out/build/deploy.json'); if (dj?.failed) lines.push(`\n**Check on Cloudflare (${dj.stage}) failed**${dj.rollback ? ` (${dj.rollback})` : ' (production unchanged)'}:\n${dj.failed.map(f => `- ${f}`).join('\n')}`); }
lines.push('\n### Steps\n| Step | Result | Time |\n|---|---|---|', ...status.steps.map(s => `| ${s.name} | ${s.ok ? 'ok' : 'failed'} | ${s.seconds} s |`));
if (spec) lines.push(`\n### Design\n${spec.fonts?.display} + ${spec.fonts?.body}, ${spec.mode} mode, ${spec.ground} ground, rhythm ${spec.rhythm || 'band-first'}; ${L.SLOTS.map(s => `${s} ${spec.recipe?.[s]}`).join(', ')}; motion ${spec.motion}`);
if (status.sharedLayouts?.length) lines.push(`\nSection layouts it shares with an earlier site (kept from its earlier design): ${status.sharedLayouts.join('; ')}`);
const fixes = read('out/build/fixes.json');
if (fixes?.length) lines.push(`\n### Automatic fixes\n${fixes.map((f, i) => `- Round ${i + 1}: failed ${f.failed.join(', ') || '-'}; changed ${f.changed.join('; ') || 'nothing'}${f.notFixable.length ? `; not a design problem: ${f.notFixable.join(', ')}` : ''}`).join('\n')}`);
if (lk) lines.push(`\n### Looks different\n${lk.passed ? 'PASS' : '**TOO ALIKE**'}; closest: ${(lk.closest || []).map(r => `${r.site} (${r.desktop.structure}/${r.desktop.colour})`).join(', ')}`);
if (v?.results) lines.push('\n### Checks\n' + v.results.map(r => `- ${r.pass ? 'PASS' : '**FAIL**'} ${r.check}${r.details ? `: ${String(r.details).slice(0, 160)}` : ''}`).join('\n'));
fs.writeFileSync('out/build/summary.md', lines.join('\n'));
console.log(`\nOutcome: ${status.outcome}${status.why ? ` (${status.why})` : ''}`);
process.exit(status.outcome === 'live' || status.outcome.startsWith('checked') ? 0 : 1);
