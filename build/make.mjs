// Build one concept site end to end (everything except deploy):
// assemble scaffold + harvested content -> unique brief -> design files -> up to 3 fix rounds of
// static checks (tsc, eslint, next build) and runtime verification. Exit 0 only if every check passes.
// Usage: WORK=/tmp/site node build/make.mjs
import fs from 'node:fs';
import { execSync, spawn } from 'node:child_process';
import { makeBrief, writeDesign, fixFile, regenerate, DESIGN_FILES, ensure } from './design.mjs';
import { verify } from './verify.mjs';
import postcss from 'postcss';

const WORK = process.env.WORK || '/tmp/site';
const MAX_ROUNDS = 3;   // runtime-verification fix rounds
const MAX_STATIC = 6;   // compile/lint fix rounds (a file failing twice is rewritten from scratch)
const PORT = process.env.PORT || '3100';
const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const site = JSON.parse(fs.readFileSync('out/build/site/site.json', 'utf8'));
const brand = JSON.parse(fs.readFileSync('out/build/brand.json', 'utf8'));
const registry = JSON.parse(fs.readFileSync('registry/fingerprints.json', 'utf8'));
const previous = JSON.parse(fs.readFileSync('data/redesigned.json', 'utf8'));
const regMd = fs.readFileSync('registry/DESIGN_REGISTRY.md', 'utf8');
const ideaBank = regMd.slice(regMd.indexOf('## Directions already used')).slice(0, 3000);
const log = { target: T, started: new Date().toISOString(), rounds: [], fixes: [] };
const saveLog = () => fs.writeFileSync('out/build/make-log.json', JSON.stringify(log, null, 1));

const sh = (cmd, opts = {}) => {
  try { return { ok: true, out: execSync(cmd, { cwd: WORK, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 << 20, ...opts }) }; }
  catch (e) { return { ok: false, out: `${e.stdout || ''}\n${e.stderr || ''}` }; }
};

// ---- assemble ----
fs.rmSync(WORK, { recursive: true, force: true });
fs.cpSync('template', WORK, { recursive: true, filter: s => !/node_modules|[\\/]\.next/.test(s) });
fs.writeFileSync(`${WORK}/src/content/site.json`, JSON.stringify(site, null, 1));
fs.cpSync('out/build/site/media', `${WORK}/public/media`, { recursive: true });
fs.writeFileSync(`${WORK}/README.md`, `# ${site.business.name}: concept website by GKB Labs

Unofficial redesign concept of ${site.business.website}, built by the GKB Site Factory.
All text and photos are the business's own, taken from its current website. Every page is noindex.

- Run: \`npm ci && npm run dev\`
- Content: \`src/content/site.json\` (pages, text blocks, contact facts) and \`public/media/\` (photos)
- Design: \`src/design/\` (theme, navigation, hero, 3D scene, sections, gallery, closing band, motion) and \`src/design/design.json\` (the design brief)
- Fixed GKB elements: \`src/gkb/\` (concept strip, watermark, footer credit, chatbot)
- Before going live for the business: remove the concept strip and noindex (src/app/layout.tsx, next.config.ts) and wire the enquiry form.
`);
console.log('install:', sh('npm ci --no-audit --no-fund').ok ? 'ok' : 'FAILED');

// ---- design ----
// When every free model is exhausted (daily caps), stop cleanly and say so in the report.
const limitStop = e => { log.stopped = (/^All models failed/.test(e.message) ? 'free model limits reached: ' : 'stopped: ') + String(e.message).slice(0, 600); log.passed = false; saveLog();
  fs.writeFileSync('out/build/verify.json', JSON.stringify([{ check: /^free model/.test(log.stopped) ? 'free models available' : 'design brief and files produced', pass: false, details: log.stopped }], null, 1));
  console.log('NOT PUBLISHED: ' + log.stopped); process.exit(1); };
const guard = p => p.catch(limitStop);
const brief = await guard(makeBrief(site, brand, registry, ideaBank));
log.brief = brief; saveLog();
console.log(`brief: ${brief.palette_name} · ${brief.typefaces.display} + ${brief.typefaces.body} (model ${brief.model}, ${brief.rounds} round(s))`);
log.files_by_model = await guard(writeDesign(WORK, site, brief)); saveLog();

// ---- static checks ----
const ALLOWED_IMPORTS = /^(react|react\/.*|next\/link|next\/navigation|three|three\/.*|@react-three\/fiber|@react-three\/drei|gsap|gsap\/ScrollTrigger|lenis|lenis\/.*|@\/lib\/site|@\/components\/Img|@\/components\/SceneLazy)$/;

function staticChecks() {
  const errs = {};
  const add = (file, msg) => { (errs[file] ||= []).push(msg); };
  // 1. Imports: only installed, allowed packages (precise message instead of a confusing compile error).
  for (const f of DESIGN_FILES.filter(x => x.endsWith('.tsx'))) {
    const src = fs.readFileSync(`${WORK}/src/design/${f}`, 'utf8');
    for (const m of src.matchAll(/^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm)) {
      if (!ALLOWED_IMPORTS.test(m[1])) add(f, `${f}: import "${m[1]}" is not allowed/not installed. Remove it and implement the effect with the allowed imports only (react, next/link, next/navigation, three, @react-three/fiber, @react-three/drei, gsap, gsap/ScrollTrigger, lenis, @/lib/site, @/components/Img, @/components/SceneLazy).`);
    }
  }
  // 2. CSS: parse theme.css with PostCSS for an exact line/column and reason.
  try { postcss.parse(fs.readFileSync(`${WORK}/src/design/theme.css`, 'utf8'), { from: 'theme.css' }); }
  catch (e) { add('theme.css', `theme.css:${e.line}:${e.column} CSS syntax error: ${e.reason}. Nearby: ${(e.source || '').split('\n').slice(Math.max(0, (e.line || 1) - 3), (e.line || 1) + 2).join(' / ').slice(0, 300)}. Note: plain CSS only (no SCSS nesting with &, no // comments, no @apply, no Tailwind).`); }
  if (Object.keys(errs).length) return errs;
  const tsc = sh('npx tsc --noEmit --pretty false');
  for (const line of tsc.out.split('\n')) { const m = line.match(/src\/design\/([\w.]+)\(\d+,\d+\): (.*)/); if (m) add(m[1], m[0]); else if (/error TS/.test(line)) add('_scaffold', line); }
  const es = sh('npx eslint . -f json');
  try {
    for (const f of JSON.parse(es.out.slice(es.out.indexOf('[')))) for (const m of f.messages) if (m.severity === 2) {
      const d = f.filePath.match(/src[\\/]design[\\/]([\w.]+)/); d ? add(d[1], `${d[1]}:${m.line}:${m.column} ${m.ruleId}: ${m.message}`) : add('_scaffold', `${f.filePath}:${m.line} ${m.message}`);
    }
  } catch { if (!es.ok) add('_scaffold', 'eslint failed: ' + es.out.slice(0, 600)); }
  if (!Object.keys(errs).length) {
    const b = sh('npx next build');
    if (!b.ok) {
      const clean = b.out.split('\n').filter(l => !/^<w>|webpack\.cache|PackFileCacheStrategy/.test(l));
      const at = clean.findIndex(l => /Failed to compile|Build error|Error occurred prerendering|Type error|Syntax error/i.test(l));
      const block = (at >= 0 ? clean.slice(at, at + 40) : clean.filter(l => /error|failed|src\/design/i.test(l)).slice(0, 40)).join('\n');
      const f = (block.match(/src\/design\/([\w.]+)/) || b.out.match(/src\/design\/([\w.]+)/) || [])[1];
      add(f || (/\.css/.test(block) ? 'theme.css' : 'Hero.tsx'), block || clean.slice(-60).join('\n'));
    }
  }
  return errs;
}

async function serveAndVerify() {
  const srv = spawn('npx', ['next', 'start', '-p', PORT], { cwd: WORK, stdio: 'ignore', detached: true });
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch { /* starting */ } await new Promise(r => setTimeout(r, 1000)); }
    try { return await verify({ dir: WORK, base: `http://localhost:${PORT}`, site, previous }); }
    catch (e) { return [{ check: 'verifier ran to completion', pass: false, details: 'verifier error: ' + String(e.message || e).split('\n')[0].slice(0, 300), file: 'Motion.tsx' }]; }
  } finally { try { process.kill(-srv.pid); } catch { srv.kill(); } }
}

let final = null;
const failCount = {};
let staticRounds = 0;
let contrastExtra = false;
for (let round = 0; round <= MAX_ROUNDS + 1; round++) {
  const errs = staticChecks();
  const rec = { round, static_round: staticRounds, static_errors: Object.fromEntries(Object.entries(errs).map(([k, v]) => [k, v.slice(0, 15)])) };
  if (errs._scaffold) { rec.fatal = 'scaffold error (not a design problem): ' + errs._scaffold.slice(0, 5).join(' | '); log.rounds.push(rec); saveLog(); break; }
  if (Object.keys(errs).length) {
    log.rounds.push(rec); saveLog();
    if (++staticRounds > MAX_STATIC) break;
    for (const [file, list] of Object.entries(errs)) {
      failCount[file] = (failCount[file] || 0) + 1;
      const rewrite = failCount[file] % 3 === 2; // 2nd and 5th failure: fresh, simpler rewrite instead of another patch
      const m = await guard(rewrite ? regenerate(WORK, site, brief, file, list.join('\n')) : fixFile(WORK, file, list.join('\n'), brief));
      log.fixes.push({ round, file, reason: (rewrite ? 'rewrite after repeated errors: ' : 'build/lint/type errors: ') + list.slice(0, 3).join(' / ').slice(0, 400), model: m });
      console.log(`  ${rewrite ? 'rewrote' : 'fixed'} ${file}: ${(list[0] || '').slice(0, 160)}`);
    }
    round--; // compile fixes have their own budget and do not use up a runtime round
    continue;
  }
  const results = await serveAndVerify();
  rec.checks = results; log.rounds.push(rec); saveLog();
  const failed = results.filter(r => !r.pass);
  console.log(`round ${round}: ${results.length - failed.length}/${results.length} checks pass`);
  failed.forEach(f => console.log(`  FAIL ${f.check}: ${f.details}`));
  final = results;
  // Low contrast is mechanical: fix it by measurement (nudge the text colour until it meets the WCAG ratio
  // on its measured background) instead of asking a model to guess colours.
  const a11y = failed.find(f => f.contrast?.length);
  const onlyContrast = a11y && failed.length === 1 && !/(critical|serious) (?!color-contrast)/.test(a11y.details);
  if (!failed.length || (round >= MAX_ROUNDS && !(onlyContrast && !contrastExtra))) break;
  if (round >= MAX_ROUNDS) contrastExtra = true; // one extra verification just for the automatic contrast repair
  if (a11y) {
    const rules = new Map();
    for (const n of a11y.contrast) if (/^#[0-9a-f]{6}$/i.test(n.fg) && /^#[0-9a-f]{6}$/i.test(n.bg)) rules.set(n.sel, ensure(n.fg, n.bg, n.need + 0.3));
    if (rules.size) {
      fs.appendFileSync(`${WORK}/src/design/theme.css`, `\n/* Automatic contrast repair by the GKB verifier (measured colours, WCAG AA) */\n${[...rules].map(([s, c]) => `${s} { color: ${c} !important; }`).join('\n')}\n`);
      log.fixes.push({ round, file: 'theme.css', reason: `automatic contrast repair: ${rules.size} element(s)`, model: 'none (measured)' });
      console.log(`  contrast repair: ${rules.size} element(s) recoloured by measurement`);
      if (onlyContrast) continue;
    }
  }
  const byFile = {};
  for (const f of failed) { if (f === a11y && onlyContrast) continue; (byFile[f.file || 'theme.css'] ||= []).push(`${f.check}: ${f.details}`); }
  for (const [file, list] of Object.entries(byFile)) {
    if (!DESIGN_FILES.includes(file)) continue;
    const m = await guard(fixFile(WORK, file, list.join('\n'), brief)); log.fixes.push({ round, file, reason: list.join(' / ').slice(0, 300), model: m });
  }
}

const passed = !!final && final.every(r => r.pass);
log.passed = passed; log.finished = new Date().toISOString();
log.static_ok = !!final; saveLog();
fs.writeFileSync('out/build/verify.json', JSON.stringify(final || [], null, 1));
console.log(passed ? 'ALL CHECKS PASSED' : 'NOT PUBLISHED: checks still failing after fix rounds');
process.exit(passed ? 0 : 1);
