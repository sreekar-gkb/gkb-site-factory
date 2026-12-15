// The daily run: one business, from the queue to a live concept site and an email draft for approval.
//   pick -> harvest their site -> screenshot their site -> AI content map -> AI design spec -> build ->
//   verify (15 checks) -> side-by-side comparison -> AI design review -> deploy (Cloudflare Pages) ->
//   email draft (never sent) -> record
// Every step's result lands in out/build/status.json; out/build/summary.md is the GitHub Issue body.
// A failed check or a "hold" from the design review stops before deploy; nothing half-finished goes live.
// Usage: node pipeline/daily.mjs [slug]      (slug: build that queue entry instead of the next one)
//        FROM_STEP=build node pipeline/daily.mjs   resume: out/build already holds an earlier run's files
//        (harvest, map, spec...); steps before FROM_STEP are skipped. Steps: content, spec, build, verify, review, deploy
//        DEPLOY=0 node pipeline/daily.mjs    (everything except deploy, email and record)
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { worthRerun } from './lib/verify-result.mjs';
import { codeFingerprint } from './lib/code-fp.mjs';

const slug = process.argv[2] || '';
const canDeploy = process.env.DEPLOY !== '0';
const STEPS = ['pick', 'harvest', 'original', 'content', 'spec', 'build', 'verify', 'compare', 'review', 'deploy'];
let from = process.env.FROM_STEP || '';
if (from && !STEPS.includes(from)) { console.error(`FROM_STEP must be one of ${STEPS.join(', ')}`); process.exit(2); }
// Runs from before the resume feature kept no harvest: then the site is harvested again (about 2 minutes,
// no model calls) and everything else of the earlier run (map, design, screenshots) is reused.
const haveHarvest = fs.existsSync('out/build/site/site.json');
// A fresh harvest can number pages and blocks differently, so an earlier map and design no longer fit it:
// then the content map and design are made again (a few model calls); the screenshots are still reused.
const redo = new Set(haveHarvest ? [] : ['harvest', 'content', 'spec', 'verify', 'compare']);
if (from && redo.size) console.log('No saved harvest: harvesting again and remaking the content map and design for it');
const skip = key => from && STEPS.indexOf(key) < STEPS.indexOf(from) && !redo.has(key);
const status = { started: new Date().toISOString(), steps: [], resumedFrom: from || undefined };
if (!from) { fs.rmSync('out/build', { recursive: true, force: true }); fs.mkdirSync('out/build', { recursive: true }); }
else {
  for (const f of ['target.json'].concat(STEPS.indexOf(from) > STEPS.indexOf('content') ? ['map.json'] : []).concat(STEPS.indexOf(from) > STEPS.indexOf('spec') ? ['spec.json'] : []))
    if (!fs.existsSync(`out/build/${f}`)) { console.error(`Cannot resume from "${from}": out/build/${f} is missing (download the earlier run's site and harvest artifacts first)`); process.exit(2); }
  console.log(`Resuming from "${from}" with the earlier run's files`);
}
const save = () => fs.writeFileSync('out/build/status.json', JSON.stringify(status, null, 1));
const read = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

// The workflow step is stopped by GitHub at 175 minutes (daily-site.yml); this run keeps its own clock so it always
// ends cleanly before that: no step starts with under 4 minutes left, and each step's limit is cut to the time left.
// A run that runs out of time is recorded like any failure and can be resumed from where it stopped.
const RUN_START = Date.now(), DEADLINE_MIN = Number(process.env.DEADLINE_MIN || 165);
// 165: one large business measured 77 min to its local checks (harvest 23, screenshots 12, content map 26 while
// Gemini answered 503), plus about 15 min to deploy (Cloudflare preview check, production check, Lighthouse) and
// up to two repair rounds; a second business is started only before BUDGET_MIN.
const minutesLeft = () => DEADLINE_MIN - (Date.now() - RUN_START) / 60000;
// Secrets are scoped per step: steps that browse their (untrusted) website in Chromium — harvest,
// screenshots, comparison, the site build — run with no API/deploy keys in their environment at all.
 // Only model steps (and ship, whose repair round may remap content) keep them.
const SECRET_KEYS = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'GITHUB_MODELS_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN'];
const MODEL_STEP = /AI content map|AI design spec|AI design review|Automatic fix|Deploy to Cloudflare/;
function stepEnv(name) {
  const env = { ...process.env };
  if (!MODEL_STEP.test(name)) for (const k of SECRET_KEYS) delete env[k];
  return env;
}
function step(name, cmd, args, { timeoutMin = 60, allowFail = false, key = '' } = {}) {
  if (key && skip(key)) { console.log(`\n=== ${name}: reused from the earlier run`); status.steps.push({ name, ok: true, seconds: 0, reused: true }); save(); return true; }
  if (minutesLeft() < 4) throw Object.assign(new Error(`out of time before "${name}" (${DEADLINE_MIN}-minute limit): resume this run from here`), { step: name, outOfTime: true });
  timeoutMin = Math.min(timeoutMin, Math.floor(minutesLeft()));
  const t0 = Date.now();
  console.log(`\n=== ${name}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', timeout: timeoutMin * 60000, env: stepEnv(name), shell: process.platform === 'win32' });
  const timedOut = r.error?.code === 'ETIMEDOUT';
  const s = { name, ok: r.status === 0, seconds: Math.round((Date.now() - t0) / 1000), exit: r.status ?? String(r.signal || r.error?.message), ...(timedOut ? { timedOut: true } : {}) };
  status.steps.push(s);
  // A step killed by the run's own clock is out-of-time, not a failed check: it must not strike the business
  // (record() already exempts status.outOfTime) and the run stops here so a retry resumes it.
  if (timedOut) status.outOfTime = true;
  if (!s.ok && allowFail) (status.degraded ??= []).push({ name, exit: s.exit, timedOut: timedOut || undefined });
  save();
  if (!s.ok && !allowFail) throw Object.assign(new Error(timedOut ? `out of time during "${name}" (${DEADLINE_MIN}-minute limit): resume this run from here` : `${name} failed (exit ${s.exit})`), { step: name, ...(timedOut ? { outOfTime: true } : {}) });
  return s.ok;
}

// One business at a time. A business that fails for reasons of its own (site will not open, harvest finds too
// little, the model cannot map it, checks or review fail) is recorded and the next-worst business is built
// instead, so one bad website never costs the day. Limits keep the free models' daily quotas for retries and
// repairs: at most MAX_BUSINESSES (2) fresh businesses per run (about 15-20 model requests each; Workers AI's
// 10,000 daily Neurons cover only a handful of full content maps), and no new business after BUDGET_MIN minutes. Infrastructure failures (deploy, nothing left to
// build) stop at once: trying another business would fail the same way.
// A scheduled resume (AUTO_RESUME, daily-site.yml) that fails again goes on to fresh businesses like a normal run.
const MAX_BUSINESSES = slug || (from && !process.env.AUTO_RESUME) ? 1 : 2, BUDGET_MIN = 70, runStart = Date.now();
const tried = []; // slugs that failed in this run: pick.py skips them (PICK_EXCLUDE)
status.attempts = [];
let outcome = 'failed', why = '', stopAll = false;

// The check gets one more go only when a second run could pass (pipeline/lib/verify-result.mjs): it crashed, or only
// timed checks failed. Other failed checks go straight to repair (before 8 Dec 2026 every failed check ran twice and
// failed the same way twice). A step stopped by its time limit is not tried again: it would only run into the same
// limit (SN Space, run 46: its 40-page check takes 29 minutes and was stopped at 30, twice, which cost the run an hour).
function retry(name, cmd, args, opts) {
  if (step(name, cmd, args, { ...opts, allowFail: true })) return true;
  if (opts.key && skip(opts.key)) return true;
  if (typeof status.steps.at(-1).exit !== 'number') { console.log(`${name}: stopped by its time limit, not tried again`); return false; }
  const again = worthRerun();
  if (!again.rerun) { console.log(`${name}: not run again, ${again.why}`); return false; }
  console.log(`${name}: trying once more (${again.why})`);
  return step(`${name} (second try)`, cmd, args, opts);
}

// The full check, and up to two automatic repair rounds when it fails (pipeline/repair.mjs: design checks fixed in
// code, a menu too long for one row shortened, content checks answered with a fresh content map); rebuilt and checked
// again each round. Used for the first design and for every design made to move away from a look-alike (before
// 7 Dec 2026 those got no repair round: SN Space, run 46, stopped on photos one repair would have fixed).
// A 40-page site takes about 29 minutes to check (SN Space): 60 minutes each, always within the run's own clock.
// One extra round when the checks are quick (under 15 minutes, a small site), so a big site stays within the job's
// clock: a repair often uncovers the next problem (ISHERA, runs 56-59, 8 Dec 2026: a sharper photo swapped in during
// the last round was then cropped, with no round left).
function verifyRepaired(label, repairs = 2) {
  let t0 = Date.now();
  let ok = retry(`Verify${label}`, 'node', ['pipeline/verify.mjs'], { timeoutMin: 60, allowFail: true });
  let lastMin = (Date.now() - t0) / 60000;
  for (let round = 1; !ok && (round <= repairs || (round === repairs + 1 && lastMin < 15)); round++) {
    if (!fs.existsSync('out/build/verify.json')) break; // the check never finished: nothing to repair from
    if (!step(`Automatic fix ${round}${label}`, 'node', ['pipeline/repair.mjs'], { timeoutMin: 30, allowFail: true })) break;
    step(`Build the site (fix ${round}${label})`, 'node', ['pipeline/build.mjs'], { timeoutMin: 20 });
    t0 = Date.now();
    ok = retry(`Verify after fix ${round}${label}`, 'node', ['pipeline/verify.mjs'], { timeoutMin: 60, allowFail: true });
    lastMin = (Date.now() - t0) / 60000;
  }
  return ok;
}

function record(T) {
  const attempts = read('data/build_attempts.json', {});
  const a = attempts[T.slug] || { failed: 0, passed: 0 };
  // Cloudflare or network trouble at deploy (exit 1) is not the business's failure: it is retried from deploy and
  // never counts toward the two failures that take a business out of the queue (SN Space, run 43).
  const infra = /Deploy to Cloudflare Pages failed \(exit 1\)/.test(why);
  // A harvest that failed made no model calls: it does not count toward the day's tries (daily-site.yml, MAX_TRIED,
  // the free models' quotas), only toward the business's own two failures.
  const cheap = /^Harvest their website/.test(why);
  // Strikes are per code version (lib/code-fp.mjs): failures under older code are forgiven, so a fix
  // landing actually gets the businesses it fixes retried instead of leaving them excluded for good.
  const fp = codeFingerprint();
  if (a.total === undefined) a.total = a.failed || 0; // pre-fingerprint records: their strikes are their total
  if (a.code !== fp) a.failed = 0;
  a.code = fp;
  if (outcome === 'live') a.passed = (a.passed || 0) + 1; else if (canDeploy && !a.unreachable && !status.outOfTime && !infra) { a.failed = (a.failed || 0) + 1; a.total++; }
  a.last = new Date().toISOString().slice(0, 10); a.lastOutcome = outcome === 'live' ? 'live' : why.slice(0, 160);
  if (cheap) a.cheapOn = a.last; else delete a.cheapOn;
  attempts[T.slug] = a; fs.writeFileSync('data/build_attempts.json', JSON.stringify(attempts, null, 1));
  // Reviewable inputs of every run, kept in the repo (the built site itself is rebuilt from these).
  const keep = `sites/${T.project}`; fs.mkdirSync(keep, { recursive: true });
  // email.md is deliberately NOT committed: it holds the recipient's address and the full draft (PII in git history).
  for (const f of ['target.json', 'map.json', 'content.json', 'spec.json', 'looks.json', 'photos.json', 'content-ai.json', 'spec-ai.json', 'verify.json', 'review.json', 'deploy.json', 'status.json'])
    if (fs.existsSync(`out/build/${f}`)) fs.copyFileSync(`out/build/${f}`, `${keep}/${f}`);
  if (outcome === 'live') {
    const spec = read('out/build/spec.json');
    const red = read('data/redesigned.json', []);
    const dom = new URL(T.website).hostname.replace(/^www\./, '');
    if (!red.some(r => r.domain === dom)) red.push({ name: T.name, domain: dom, project: T.project, url: status.live, built: a.last });
    fs.writeFileSync('data/redesigned.json', JSON.stringify(red, null, 1));
    const reg = read('registry/kit-sites.json', []).filter(r => r.project !== T.project);
    reg.push({ project: T.project, slug: T.slug, name: T.name, url: status.live, fontPair: spec.fontPair, ground: spec.ground, accent: spec.palette.accent,
      mode: spec.mode, shape: spec.shape, cards: spec.cards, buttons: spec.buttons, heads: spec.heads, eyebrow: spec.eyebrow, texture: spec.texture, rhythm: spec.rhythm, recipe: spec.recipe,
      // Every slot's full layout (variant + parameters; null = not shown) and motion: spec-ai.mjs never gives a later site the same one.
      motion: spec.motion, params: spec.params, layout: spec.layout, built: a.last });
    fs.writeFileSync('registry/kit-sites.json', JSON.stringify(reg, null, 1));
    // kit/LIBRARY.md shows what each slot has left: regenerated with this site counted.
    spawnSync(process.execPath, ['pipeline/library.mjs'], { stdio: 'inherit' });
  }
}

// A business whose harvest failed used no model quota: the run builds another in its place (at most two extra).
let limit = MAX_BUSINESSES;
for (let n = 1; n <= limit && !stopAll; n++) {
  if (n > 1) {
    const mins = (Date.now() - runStart) / 60000;
    if (mins > BUDGET_MIN) { console.log(`\n${Math.round(mins)} minutes used: not starting another business today`); break; }
    console.log(`\n######## Business ${n} of at most ${limit}: the last one failed (${why}), building the next-worst instead`);
    fs.rmSync('out/build', { recursive: true, force: true }); fs.mkdirSync('out/build', { recursive: true });
    status.steps = []; delete status.live; delete status.outOfTime; delete status.degraded; outcome = 'failed'; why = '';
  }
  process.env.PICK_EXCLUDE = tried.join(',');
  try {
    // Pick, then check their site opens before the slow harvest. A site that does not open (broken SSL, dead
    // domain, server down) is marked in data/build_attempts.json and the next-worst business is picked instead.
    for (let tries = 1; ; tries++) {
      try { step('Pick the next business', 'python3', ['build/pick.py', slug].filter(Boolean), { timeoutMin: 2, key: 'pick' }); }
      catch (e) { stopAll = true; throw e; } // nothing left to build
      status.target = read('out/build/target.json');
      if (skip('harvest')) break;
      const r = spawnSync('node', ['build/reach.mjs', status.target.website], { encoding: 'utf8', timeout: 120000, shell: process.platform === 'win32' });
      const reach = (() => { try { return JSON.parse(r.stdout.trim().split(/\r?\n/).pop()); } catch { return { ok: false, why: (r.stderr || 'reach check crashed').slice(0, 200) }; } })();
      if (reach.ok) {
        if (reach.url !== status.target.website) { console.log(`Their site opens only at ${reach.url}: using that`); status.target.website = reach.url; fs.writeFileSync('out/build/target.json', JSON.stringify(status.target, null, 1)); }
        break;
      }
      console.log(`Their site does not open (${reach.why}): skipping ${status.target.name}`);
      (status.skipped ??= []).push({ name: status.target.name, website: status.target.website, why: reach.why });
      const attempts = read('data/build_attempts.json', {});
      attempts[status.target.slug] = { ...(attempts[status.target.slug] || { passed: 0 }), failed: 2, unreachable: reach.why, code: codeFingerprint(), at: new Date().toISOString() };
      fs.writeFileSync('data/build_attempts.json', JSON.stringify(attempts, null, 1)); save();
      if (slug || tries >= 5) { stopAll = true; throw Object.assign(new Error(`site does not open: ${reach.why}`), { step: 'pick' }); }
    }
    // A harvest that finds much less than the content gate saw (exit 2) is tried once more after a pause: their server
    // can refuse a runner's burst of requests for a while (Cutting Edge, run 143, 13 Dec 2026: page 1 only, while a
    // later harvest read all its pages without an error).
    if (!step('Harvest their website (slow, polite)', 'node', ['build/harvest.mjs'], { timeoutMin: 60, key: 'harvest', allowFail: true })) {
      if (status.steps.at(-1).exit !== 2) throw Object.assign(new Error(`Harvest their website (slow, polite) failed (exit ${status.steps.at(-1).exit})`), { step: 'Harvest their website (slow, polite)' });
      console.log('Harvest incomplete: one more try in 2 minutes'); spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 120000)']);
      step('Harvest their website (second try)', 'node', ['build/harvest.mjs'], { timeoutMin: 60 });
    }
    step('Screenshot their current site', 'node', ['pipeline/original.mjs'], { timeoutMin: 30, allowFail: true, key: 'original' });
    if (skip('content')) step('Content from the earlier map', 'node', ['pipeline/map-apply.mjs', 'out/build/map.json'], { timeoutMin: 2 });
    else step('AI content map', 'node', ['pipeline/content-ai.mjs'], { timeoutMin: 30 });
    step('AI design spec', 'node', ['pipeline/spec-ai.mjs'], { timeoutMin: 10, key: 'spec' });
    // The built site is not kept between runs, so it is always rebuilt (16 s) from the map and spec.
    step('Build the site', 'node', ['pipeline/build.mjs'], { timeoutMin: 20 });
    // A check can trip on timing on a busy runner: one more full pass before it counts (no model calls, ~4 min).
    // Resumed past the check (compare, review, deploy): the earlier run passed it, and its look check too (it ran
    // before the comparison). Neither is run again: before 7 Dec 2026 the look check ran on a resume without the
    // check's screenshots, crashed, and the crash was taken for a look-alike, which threw the passed design away.
    // Resumed with a saved result that is not a pass (a failed Cloudflare check rewrites verify.json): the checks run
    // again on this build. Before 8 Dec 2026 such a resume stopped at once ("verification failed", run 54), so a site
    // whose Cloudflare check had failed could never be finished by the retry runs, even after the fix had landed.
    const passedBefore = skip('verify') && read('out/build/verify.json', {}).passed === true;
    let verified = passedBefore || verifyRepaired(' (16 checks)');
    // Looks different: the finished home page is compared with every earlier site's look (pipeline/looks.mjs, no
    // model calls). Too alike: the design is moved away from those sites (spec-ai LOOKS_AVOID, every look-alike so far),
    // rebuilt and re-checked, up to twice (BnB needed more than one move away from Nestova).
    // looks.mjs exits 1 for a look-alike; any other failure (a crash, missing screenshots) says nothing about the
    // design, so it is noted and the site goes on.
    const looksAlike = label => {
      if (step(label, 'node', ['pipeline/looks.mjs', 'check'], { timeoutMin: 5, allowFail: true })) return false;
      if (status.steps.at(-1).exit === 1) return true;
      console.log(`The look check could not run (exit ${status.steps.at(-1).exit}): not held against this site`); status.looksSkipped = true; return false;
    };
    if (verified && !passedBefore && looksAlike('Looks different from earlier sites')) {
      const avoid = new Set();
      let different = false;
      for (let t = 1; t <= 2 && verified && !different; t++) {
        (read('out/build/looks.json', {}).alike || []).forEach(a => avoid.add(a));
        process.env.LOOKS_AVOID = [...avoid].join(',');
        step(`AI design spec, moved away from look-alikes (${t})`, 'node', ['pipeline/spec-ai.mjs'], { timeoutMin: 10 });
        step(`Build the site again (${t})`, 'node', ['pipeline/build.mjs'], { timeoutMin: 20 });
        verified = verifyRepaired(` (look-alike ${t})`, 2); // 2 rounds, as the first design (ISHERA run 56: 1 was not enough)
        different = verified && !looksAlike(`Looks different from earlier sites (try ${t + 1})`);
      }
      delete process.env.LOOKS_AVOID;
      if (verified && !different) throw Object.assign(new Error(`still looks like ${(read('out/build/looks.json', {}).alike || []).join(', ')}`), { step: 'looks' });
    }
    step('Side-by-side comparison', 'node', ['pipeline/compare.mjs'], { timeoutMin: 20, allowFail: true, key: 'compare' });
    if (!verified) throw Object.assign(new Error('verification failed'), { step: 'verify' });
    step('AI design review', 'node', ['pipeline/review-ai.mjs'], { timeoutMin: 10, allowFail: true, key: 'review' });
    const review = read('out/build/review.json', {});
    // Resuming after the review means a person has looked at it and chose to continue: the old verdict is not applied.
    if (review.verdict === 'hold' && !skip('review')) throw Object.assign(new Error(`design review says hold: ${review.summary || ''}`), { step: 'review' });
    if (!canDeploy) { outcome = 'built, not deployed (DEPLOY=0)'; }
    else {
      // pipeline/ship.mjs: deploy.mjs checks the site on a Cloudflare preview and on production (rolling back on a
      // failure) and a failed check there is repaired and deployed again (at most twice). Exit 1 = Cloudflare/token
      // trouble: another business would fail the same way. Exit 2 = this site's checks could not be repaired.
      if (!step('Deploy to Cloudflare Pages (checked there, repaired if needed)', 'node', ['pipeline/ship.mjs'], { timeoutMin: 150, allowFail: true })) {
        const code = status.steps.at(-1).exit;
        if (code !== 2) stopAll = true;
        throw Object.assign(new Error(code === 2 ? 'failed its checks on Cloudflare and could not be repaired automatically' : `Deploy to Cloudflare Pages failed (exit ${code})`), { step: 'deploy' });
      }
      status.live = read('out/build/deploy.json')?.live;
      outcome = 'live'; // live from here on: the two steps below can fail (or run out of time) without undoing that
      try { step('Draft the email (not sent)', 'node', ['pipeline/email.mjs'], { timeoutMin: 2, allowFail: true }); } catch (e) { console.log(`Email draft skipped: ${e.message}`); }
      try { step('Save its look for future comparisons', 'node', ['pipeline/looks.mjs', 'save'], { timeoutMin: 2, allowFail: true }); } catch (e) { console.log(`Look not saved: ${e.message}`); }
    }
  } catch (e) {
    why = e.message;
    if (e.outOfTime || status.outOfTime) { stopAll = true; status.outOfTime = true; if (!e.outOfTime) why = `${why} (stopped by the run deadline; resumable, not counted against this business)`; } // no new business; not held against this one
    console.log(`\nSTOPPED: ${why}`);
  }
  const T = read('out/build/target.json');
  const failedChecks = outcome === 'live' ? [] : (read('out/build/verify.json', {}).results || []).filter(r => !r.pass).map(r => r.check);
  status.attempts.push({ name: T?.name, website: T?.website, outcome, why, ...(failedChecks.length ? { failedChecks } : {}), minutes: Math.round((Date.now() - runStart) / 60000) });
  status.outcome = outcome; status.why = why; status.finished = new Date().toISOString(); save();
  if (T) { record(T); tried.push(T.slug); }
  if (/^Harvest their website/.test(why) && limit < MAX_BUSINESSES + 2) limit++;
  if (outcome === 'live' || outcome.startsWith('built')) break;
  from = ''; // later businesses always start fresh
}
const T = read('out/build/target.json');

// ---------- summary (Issue body) ----------
const verify = read('out/build/verify.json'), review = read('out/build/review.json'), spec = read('out/build/spec.json'), cai = read('out/build/content-ai.json'), usage = read('out/build/llm-usage.json');
const lines = [];
lines.push(`## ${T ? `${T.name}: ${outcome === 'live' ? 'live' : outcome}` : 'No business picked'}`);
if (T) lines.push(`Their site: ${T.website} (audit score ${T.score}/100)${status.live ? `  \n**Concept: ${status.live}**` : ''}`);
if (why) lines.push(`\n**Stopped at:** ${why}`);
// Deploy checks the site on Cloudflare (preview, then production): what failed there, and whether it was rolled back.
{ const dj = read('out/build/deploy.json'); if (dj?.failed) lines.push(`\n**Check on Cloudflare (${dj.stage}) failed**${dj.rollback ? ` (${dj.rollback})` : ' (production unchanged)'}:\n${dj.failed.map(f => `- ${f}`).join('\n')}`); }
if (status.attempts.length > 1) lines.push(`\n**Tried today:** ${status.attempts.map(x => `${x.name}: ${x.outcome}${x.why ? ` (${x.why.slice(0, 120)})` : ''}${x.failedChecks?.length ? ` [failed checks: ${x.failedChecks.join(', ')}]` : ''}`).join('; ')}`);
if (status.skipped?.length) lines.push(`\n**Skipped (their site does not open):** ${status.skipped.map(x => `${x.name} (${x.website}): ${x.why}`).join('; ')}`);
if (status.degraded?.length) lines.push(`\n**Degraded steps (the run continued without them):** ${status.degraded.map(d => `${d.name} (${d.timedOut ? 'timed out' : `exit ${d.exit}`})`).join('; ')}`);
if (status.looksSkipped) lines.push(`\n**Looks check could not run: this design's difference from earlier sites was not verified.**`);
lines.push('\n### Steps\n| Step | Result | Time |\n|---|---|---|', ...status.steps.map(s => `| ${s.name} | ${s.ok ? 'ok' : `failed (${s.exit})`} | ${s.seconds} s |`));
const looks = read('out/build/looks.json');
if (looks) lines.push(`
### Looks different
${looks.passed ? 'PASS' : '**TOO ALIKE**'}: compared with ${looks.compared} earlier sites; closest: ${(looks.closest || []).map(r => `${r.site} (layout ${r.desktop.structure}, colour ${r.desktop.colour})`).join(', ') || 'none'} (limit: both over ${looks.limit?.structure})`);
if (verify?.results) lines.push('\n### Checks\n' + verify.results.map(r => `- ${r.pass ? 'PASS' : '**FAIL**'} ${r.check}${r.details ? `: ${String(r.details).slice(0, 160)}` : ''}`).join('\n'));
// Model free-text goes into the Issue as plain text (a hostile site's words must not become markdown/links there).
const plain = s => String(s || '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[ \t]{0,3}[#>]+ ?/gm, '').replace(/https?:\/\/\S+/g, '[link]');
if (review) lines.push(`\n### Design review (${review.model || 'no model'}): ${review.verdict}\n${plain(review.summary || review.reason || '')}` +
  (review.pages || []).map(p => `\n- ${p.page}: ${p.verdict}${(p.missing || []).length ? `; missing: ${p.missing.map(plain).join('; ')}` : ''}${(p.broken || []).length ? `; broken: ${p.broken.map(plain).join('; ')}` : ''}`).join(''));
// Library capacity (spec-ai.json): a slot with fewer than 10 layouts no site has used needs new variants soon.
const sai = read('out/build/spec-ai.json');
const lowSlots = Object.entries(sai?.capacity || {}).filter(([, v]) => v.unusedLayouts < 10);
if (lowSlots.length) lines.push(`\n**WARNING: the kit is running out of layouts:** ${lowSlots.map(([k, v]) => `${k} has ${v.unusedLayouts} unused layouts left (${v.unusedVariants} unused variants)`).join('; ')}. Add variants or parameters for these slots (kit/LIBRARY.md).`);
if (sai?.warnings?.length) lines.push(`\n**Design warnings:** ${sai.warnings.join('; ')}`);
if (spec) lines.push(`\n### Design\nAccent ${spec.palette.accent} on ${spec.ground} ground, ${spec.fonts.display} + ${spec.fonts.body}, ${spec.mode || ''} mode, hero ${spec.recipe?.hero || spec.home || ''}. ${spec.note || ''}`);
const fixes = read('out/build/fixes.json');
if (fixes?.length) lines.push(`\n### Automatic fixes\n${fixes.map((f, i) => `- Round ${i + 1}: failed ${f.failed.join(', ') || '-'}; changed ${f.changed.join('; ') || 'nothing'}${f.notFixable.length ? `; not a design problem: ${f.notFixable.join(', ')}` : ''}`).join('\n')}`);
if (cai?.result) lines.push(`\n### Content\n${cai.result.photos} photos used; sections: ${cai.result.sections.join(', ')}; photo roles by ${cai.photos?.source}; map rounds: ${cai.rounds.length}${cai.result.dropped?.length ? `\nDropped as empty: ${cai.result.dropped.join('; ')}` : ''}`);
if (usage) lines.push(`\n### Models\n${usage.requests} requests: ${Object.entries(usage.by_model || {}).map(([m, n]) => `${m} x${n}`).join(', ')}${usage.rate_limited ? `; rate-limited ${usage.rate_limited}x` : ''}`);
if (fs.existsSync('out/build/email.md')) lines.push('\n### Email draft (NOT sent: approve and send it yourself)\n' + fs.readFileSync('out/build/email.md', 'utf8'));
lines.push('\nScreenshots (before/after) are in this run\'s artifact "site-<run>".');
fs.writeFileSync('out/build/summary.md', lines.join('\n'));
console.log(`\nOutcome: ${outcome}${why ? ` (${why})` : ''}`);
process.exit(outcome === 'live' || outcome.startsWith('built') ? 0 : 1);
