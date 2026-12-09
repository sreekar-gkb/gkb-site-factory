// Step 4 of the daily pipeline: the design spec (src/design/spec.json) for this business.
// A free model makes the TASTE decisions from the business's own brand: which of their colours leads, the
// ground tone, the font pair, the section variants and their parameters, the motion. Code makes the RULE decisions:
// it builds the 12-colour palette with every text colour pushed to WCAG AA, and enforces uniqueness against every
// site already built (registry/kit-sites.json):
//   - THEIR fonts and THEIR light/dark theme (lib/brand-theme.mjs, from the harvest): their heading and body fonts,
//     or the closest free match; their mode; a dark ground close to their own. These are theirs, so they are exempt
//     from the font and colour uniqueness rules (two businesses may both use Poppins);
//   - a font pair is never reused; the accent is at least 30° of hue away from earlier sites on the same ground;
//   - the design differs from each earlier site on at least MIN_DIFF of the DIMS choices;
//   - NO LAYOUT REUSE: for every section slot and for motion, the layout (variant + parameter values, see
//     lib/layouts.mjs) never equals that slot's layout on any earlier site. A variant no site has used is preferred;
//     only when a slot has none left (that suits their content) may a used variant appear, with parameters no
//     site has used. Applied in code after the model's choice, so a model can never break it.
// Remaining capacity per slot is written to spec-ai.json ("capacity"); daily.mjs warns when a slot runs low.
// Usage: node pipeline/spec-ai.mjs     reads out/build/{content.json,brand.json,photos.json,target.json}
//                                       writes out/build/spec.json + spec-ai.json
//   SPEC_REUSE=1     no model calls: reuse the model's stored choice (out/build/spec-ai.json), or, if none was stored,
//                    the current out/build/spec.json as the choice; code then applies every rule above (tests, reruns)
//   LOOKS_AVOID=a,b  second pass after pipeline/looks.mjs found look-alikes: the first choice is reused (no model
//                    calls) and the design is moved away from those sites
//   KIT_REGISTRY=f   registry file to compare with (default registry/kit-sites.json)
import fs from 'node:fs';
import sharp from 'sharp';
import { ask, jsonOf } from '../build/llm.mjs';
import { buildPalette, paletteReport, GROUNDS, hslOf, hueDistance } from './lib/color.mjs';
import * as L from './lib/layouts.mjs';
import { ownFonts, themeMode, groundFor } from './lib/brand-theme.mjs';

const site = JSON.parse(fs.readFileSync('out/build/content.json', 'utf8'));
const brand = fs.existsSync('out/build/brand.json') ? JSON.parse(fs.readFileSync('out/build/brand.json', 'utf8')) : { colors: [], fonts: {} };
const roles = fs.existsSync('out/build/photos.json') ? JSON.parse(fs.readFileSync('out/build/photos.json', 'utf8')) : null;
const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const FONTS = JSON.parse(fs.readFileSync('kit/src/design/fonts.json', 'utf8')).pairs;
const REG_FILE = process.env.KIT_REGISTRY || 'registry/kit-sites.json';
const REG = fs.existsSync(REG_FILE) ? JSON.parse(fs.readFileSync(REG_FILE, 'utf8')) : [];
// AWAY_FROM_CURRENT=1 (a redesign someone asked for because they disliked the site): its current design counts as
// another site's, so the new one shares none of its layouts, takes another font pair and an accent 30+ degrees away.
const AWAY = process.env.AWAY_FROM_CURRENT === '1';
const others = REG.filter(r => AWAY || r.project !== T.project);
const usedFonts = new Set([...others.map(r => r.fontPair), ...FONTS.filter(f => f.usedBy && (AWAY || f.usedBy !== T.project)).map(f => f.id)]);
const log = {};
// Their fonts and theme (null when the harvest did not record them: then the model and the catalog decide).
const OWN = await ownFonts(brand);
const MODE = themeMode(brand.theme), GROUND = MODE ? groundFor(brand.theme) : null;
log.brandTheme = { fonts: OWN ? `${OWN.note} (theirs: ${JSON.stringify(brand.fonts)})` : 'not found: a catalog pair is used', mode: MODE || 'not measured', ground: GROUND || '(model)', measured: brand.theme || null };

// Brand colours: from their CSS (harvest) and from their logo's strongest colours.
async function logoColours() {
  if (!site.logo) return [];
  try {
    const { data, info } = await sharp('out/build/site' + site.logo).resize(48, 48, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const bins = new Map();
    for (let i = 0; i < data.length; i += info.channels) {
      const hex = '#' + [data[i], data[i + 1], data[i + 2]].map(v => (Math.round(v / 24) * 24).toString(16).padStart(2, '0').slice(-2)).join('');
      const [, s, l] = hslOf(hex); if (s < 0.25 || l < 0.15 || l > 0.85) continue; // skip greys, black, white
      bins.set(hex, (bins.get(hex) || 0) + 1);
    }
    return [...bins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([h]) => h);
  } catch { return []; }
}
const candidates = [...new Set([...(await logoColours()), ...(brand.colors || [])])].filter(c => /^#[0-9a-f]{6}$/i.test(c)).filter(c => { const [, s, l] = hslOf(c); return s > 0.2 && l > 0.15 && l < 0.85; }).slice(0, 6);
log.brandColours = candidates;

// The kit's design catalog: tokens (mode, shape, cards, ...), one variant per section (recipe) with its parameters, motion.
const CAT = L.CAT;
const TOKENS = Object.keys(CAT.tokens), SLOTS = L.SLOTS;
// Uniqueness: these choices are compared with every earlier site; a new site must differ on at least MIN_DIFF.
const DIMS = ['mode', 'rhythm', 'hero', 'about', 'services', 'highlights', 'projects', 'stats', 'process', 'reviews', 'logos', 'cta', 'pageHero', 'footer', 'motion',
  'shape', 'cards', 'buttons', 'heads', 'eyebrow', 'texture', 'fontPair', 'ground'];
const MIN_DIFF = 9;
const flat = d => ({ rhythm: 'band-first', ...d, ...(d.recipe || {}) }); // older registry entries had no rhythm
const designed = others.filter(r => r.hero || r.recipe?.hero).map(flat);
const diff = (a, b) => DIMS.filter(k => a[k] !== b[k]);
const usedLayouts = L.used(REG, AWAY ? null : T.project);
const unusedVariant = (slot, v) => ![...usedLayouts[slot].keys()].some(k => k.split('|')[0] === v);
const catalogText = [
  ...TOKENS.map(k => `${k}: ${Object.entries(CAT.tokens[k]).map(([o, d]) => `${o} (${d})`).join('; ')}`),
  ...SLOTS.map(k => `${k}: ${L.variants(k).map(v => `${v}${unusedVariant(k, v) ? ' [new]' : ''} (${L.describe(k, v)}; params: ${L.paramNames(k, v).join(', ') || 'none'})`).join('; ')}`),
  `motion: ${L.variants('motion').map(v => `${v}${unusedVariant('motion', v) ? ' [new]' : ''} (${L.describe('motion', v)})`).join('; ')}`,
  `PARAMETERS (per slot, only those the chosen variant lists): ${Object.entries(CAT.params).map(([n, o]) => `${n} = ${Object.entries(o).map(([x, d]) => `${x} (${d})`).join(' | ')}`).join('; ')}`,
  `MOTION PARAMETERS: ${Object.entries(CAT.motion.params).map(([n, o]) => `${n} = ${Object.keys(o).join(' | ')}`).join('; ')}`,
].join('\n');

const isCommercial = /office|corporate|commercial|workstation|partition|contract|institution|turnkey|fit.?out|hospital|showroom/i.test(JSON.stringify(site.services) + (site.business.description || ''));

async function choose(feedback = '') {
  const { text, model } = await ask({
    label: 'design spec', prefer: 'groq', maxTokens: 3000, json: true,
    system: 'You are the art director of a web studio redesigning an interior design company\'s website. You choose a design direction that grows out of THEIR brand and feels premium. Answer with JSON only.',
    user: `Business: ${site.business.name} (${site.business.city}). They say: "${(site.business.description || site.hero.sub || '').slice(0, 300)}"
Services: ${site.services.items.map(s => s.title).slice(0, 12).join(', ')}
Their brand colours (from their logo and CSS): ${candidates.join(', ') || 'none found'}
Their current fonts: ${JSON.stringify(brand.fonts)}
${OWN ? `Fonts: THEIR OWN, fixed by code: ${OWN.note} (answer "fontPair": "${OWN.id}")` : `Font pairs you may use (id: display + body, mood): ${FONTS.filter(f => !usedFonts.has(f.id)).map(f => `${f.id}: ${f.display} + ${f.body} (${f.mood})`).join('; ')}`}
${MODE ? `Their site is ${MODE}: "mode" is fixed to ${MODE}${GROUND ? `, "ground" to ${GROUND}` : ''} (their own theme).` : ''}
Ground tones (dark base colour): ${Object.keys(GROUNDS).join(', ')}
Sites already built (do not look like them): ${others.map(r => `${r.name}: accent ${r.accent}, ground ${r.ground || r.tone}, fonts ${r.fontPair}, home ${r.home || '-'}`).join('; ') || 'none'}
Their content: ${site.services.items.length} services (${site.services.items.filter(s => s.image).length} with photos), ${site.featured?.images.length ?? 0} project photos, ${site.stats ? 'numbers: ' + site.stats.items.map(s => s.value).join(', ') : 'no numbers'}, ${site.process ? 'a process' : 'no process'}, ${site.testimonials ? 'reviews' : 'no reviews'}, ${site.clients ? 'clients/brands' : 'no client list'}.
DESIGN CATALOG (pick one option per line; variants marked [new] are used by no site yet: prefer them, a used one will be changed by code):
${catalogText}
Sites already built, with their full designs (yours must differ from EACH on at least ${MIN_DIFF} of: ${DIMS.join(', ')}):
${designed.map(d => `${d.name}: ${DIMS.map(k => `${k}=${d[k]}`).join(' ')}`).join('\n') || 'none'}
${feedback}
Return JSON: {"accent": "#hex (one of their brand colours, or a richer/deeper version of it if it is too pale or neon; only if they have none, a colour that suits them)", "ground": "<ground tone>", "fontPair": "<id>", "motion": "<motion preset>", "radius": "sharp|soft|round",
 ${TOKENS.map(k => `"${k}": "<option>"`).join(', ')},
 "recipe": {${SLOTS.map(k => `"${k}": "<variant>"`).join(', ')}},
 "params": {"<slot or motion>": {"<parameter>": "<value>"}, ...  (optional; only parameters the chosen variant lists)},
 "why": "one sentence on how the design fits this business"}`,
  });
  return { ...jsonOf(text), model };
}

function check(c) {
  const problems = [];
  if (!/^#[0-9a-f]{6}$/i.test(c.accent || '')) problems.push('accent must be a #rrggbb colour');
  if (!GROUNDS[c.ground]) problems.push(`ground must be one of ${Object.keys(GROUNDS).join(', ')}`);
  if (OWN) c.fontPair = OWN.id; if (MODE) c.mode = MODE; if (GROUND) c.ground = GROUND; // theirs: not the model's to change
  if (OWN) { /* their own fonts */ } else if (!FONTS.some(f => f.id === c.fontPair)) problems.push('fontPair must be an id from the list');
  else if (usedFonts.has(c.fontPair)) problems.push(`font pair ${c.fontPair} is already used by another site`);
  for (const k of TOKENS) if (!(c[k] in CAT.tokens[k])) problems.push(`${k} must be one of ${Object.keys(CAT.tokens[k]).join(', ')}`);
  for (const k of SLOTS) if (!(c.recipe?.[k] in CAT.recipe[k])) problems.push(`recipe.${k} must be one of ${L.variants(k).join(', ')}`);
  if (problems.length) return problems;
  const mine = flat({ ...c, recipe: c.recipe });
  for (const d of designed) { const n = diff(mine, d).length; if (n < MIN_DIFF) problems.push(`too similar to ${d.name}: differs on only ${n} of ${DIMS.length} (needs ${MIN_DIFF}); change some of: ${DIMS.filter(k => mine[k] === d[k]).join(', ')}`); }
  // Their own ground and brand colour are theirs even when another business shares them.
  if (!GROUND) for (const r of others) if (r.accent && (r.ground || 'neutral') === c.ground && hueDistance(r.accent, c.accent) < 30)
    problems.push(`accent ${c.accent} with ground ${c.ground} is too close to ${r.name} (${r.accent}, same ground): pick a different brand colour or ground`);
  return problems;
}

let c = null, problems = [];
// Reuse without model calls: the look-alike second pass (LOOKS_AVOID) and SPEC_REUSE take the model's stored choice;
// SPEC_REUSE with no stored choice takes the current spec.json as the choice.
const AVOID = new Set((process.env.LOOKS_AVOID || '').split(',').filter(Boolean));
const REUSE = AVOID.size > 0 || process.env.SPEC_REUSE === '1';
const stored = () => { try { const l = JSON.parse(fs.readFileSync('out/build/spec-ai.json', 'utf8')); return Object.keys(l).filter(k => /^round\d$/.test(k)).map(k => l[k].choice).filter(Boolean).pop() || l.choice || null; } catch { return null; } };
const fromSpec = () => {
  try {
    const s = JSON.parse(fs.readFileSync('out/build/spec.json', 'utf8'));
    const me = REG.find(r => r.project === T.project) || {}; // older specs lack ground/brandAccent; the registry has them
    return { accent: s.brandAccent || me.accent || s.palette.accent, ground: s.ground || me.ground, fontPair: s.fontPair || me.fontPair, motion: s.motion, radius: s.radius,
      ...Object.fromEntries(TOKENS.map(k => [k, s[k]])), recipe: s.recipe, params: s.params || {}, why: (s.note || '').replace(/\s*\(chosen by[^)]*\)\s*$/, ''), model: 'stored spec' };
  } catch { return null; }
};
const earlier = REUSE ? stored() ?? (process.env.SPEC_REUSE === '1' ? fromSpec() : null) : null;
if (earlier) { c = structuredClone(earlier); problems = check(c); log.reusedChoice = { from: stored() ? 'spec-ai.json' : 'spec.json', problems }; log.choice = earlier; }
else for (let round = 1; round <= 3; round++) {
  try {
    c = await choose(problems.length ? `YOUR LAST CHOICE BROKE THESE RULES, FIX THEM: ${problems.join('; ')}` : '');
    problems = check(c);
    log[`round${round}`] = { choice: c, problems };
    if (!problems.length) break;
  } catch (e) { log[`round${round}`] = { error: e.message.slice(0, 200) }; if (/All models failed/.test(e.message)) break; }
}
// Code fallback: their strongest brand colour, the first free font pair, layout by the kind of work.
if (!c || problems.length) {
  const free = FONTS.filter(f => !usedFonts.has(f.id));
  // Their brand colour stays when it can: the chosen one (else their strongest), on a ground no earlier site pairs
  // with a close hue.
  const accent = /^#[0-9a-f]{6}$/i.test(c?.accent || '') ? c.accent : candidates[0] || '#b0703c';
  const clash = g => others.some(r => (r.ground || 'neutral') === g && r.accent && hueDistance(r.accent, accent) < 30);
  const ground = GROUND || (GROUNDS[c?.ground] && !clash(c.ground) ? c.ground : Object.keys(GROUNDS).find(g => !clash(g)) || 'neutral');
  const fontOk = c && FONTS.some(f => f.id === c.fontPair) && !usedFonts.has(c.fontPair);
  c = { ...(c || {}), accent, ground, fontPair: OWN ? OWN.id : fontOk ? c.fontPair : free[0].id, ...(MODE ? { mode: MODE } : {}), motion: c?.motion || 'calm', radius: c?.radius || 'soft',
    why: (c?.why ? c.why + ' ' : '') + '(rules completed the design)', model: c?.model ? c.model + ' + rules' : 'rules' };
  log.fallback = true;
}

// Every token and slot gets a valid option; then code makes the design unique if the model did not.
const usage = (k, o) => designed.filter(d => d[k] === o).length;
const least = (k, opts) => [...opts].sort((a, b) => usage(k, a) - usage(k, b))[0];
for (const k of TOKENS) if (!(c[k] in CAT.tokens[k])) c[k] = least(k, Object.keys(CAT.tokens[k]));
c.recipe = c.recipe || {};
for (const k of SLOTS) if (!(c.recipe[k] in CAT.recipe[k])) c.recipe[k] = least(k, L.variants(k));
if (!(c.motion in CAT.motion.presets)) c.motion = least('motion', L.variants('motion'));
c.params = c.params && typeof c.params === 'object' ? c.params : {};
// Content fit: each variant's least content and fallback come from the catalog (same rules as the kit's recipe.ts).
const fit = () => { for (const k of SLOTS) c.recipe[k] = L.shownVariant(site, k, c.recipe[k]); };
fit();
const FIXED = new Set(['fontPair', 'ground', ...(MODE ? ['mode'] : [])]);
for (let guard = 0; guard < 40; guard++) {
  const mine = flat(c);
  const close = designed.map(d => ({ d, same: DIMS.filter(k => mine[k] === d[k]) })).filter(x => DIMS.length - x.same.length < MIN_DIFF).sort((a, b) => b.same.length - a.same.length)[0];
  if (!close) break;
  // Change the shared choice whose alternatives are least used across earlier sites (fontPair/ground are colour/type, left to the rules above).
  // Their fonts, mode and ground are kept; other choices move.
  const k = close.same.find(x => !FIXED.has(x)); if (!k) break;
  const opts = (TOKENS.includes(k) ? Object.keys(CAT.tokens[k]) : L.variants(k)).filter(o => o !== mine[k] && (TOKENS.includes(k) || L.fits(site, k, o)));
  if (!opts.length) break;
  const pick = least(k, opts);
  if (TOKENS.includes(k)) c[k] = pick; else if (k === 'motion') c.motion = pick; else c.recipe[k] = pick;
  (log.uniqueness ||= []).push(`${k}: ${mine[k]} -> ${pick} (was too close to ${close.d.name})`);
}
// Second try after pipeline/looks.mjs found the built site LOOKS like earlier ones (LOOKS_AVOID=project,...):
// move away from each of them on the choices that change the look most (light/dark, ground tone, hero) and on
// four more choices than the usual minimum.
for (const d of designed.filter(d => AVOID.has(d.project))) {
  const heroes = L.variants('hero').filter(o => o !== d.hero && L.fits(site, 'hero', o));
  if (!MODE && c.mode === d.mode) c.mode = Object.keys(CAT.tokens.mode).find(o => o !== d.mode);
  // Same light or dark theme (often: most of their sites are white): the band rhythm moves instead.
  if (c.mode === d.mode && (c.rhythm || 'band-first') === (d.rhythm || 'band-first')) c.rhythm = (d.rhythm || 'band-first') === 'band-first' ? 'ground-first' : 'band-first';
  if (!GROUND && c.ground === (d.ground || 'neutral')) c.ground = Object.keys(GROUNDS).filter(g => g !== (d.ground || 'neutral')).sort((a, b) => usage('ground', a) - usage('ground', b))[0];
  // Their own dark ground only fixes the tone when it has a colour: plain black/graphite (neutral) is no brand signal,
  // so a look-alike moves it to a dark tone that goes with their accent (red brand -> plum/espresso bands).
  else if (GROUND === 'neutral') {
    const ah = hslOf(c.accent)[0], hd = h => { const x = Math.abs(h - ah) % 360; return Math.min(x, 360 - x); };
    c.ground = Object.keys(GROUNDS).filter(g => g !== 'neutral' && g !== (d.ground || 'neutral') && GROUNDS[g][1] >= 0.12).sort((a, b) => hd(GROUNDS[a][0]) - hd(GROUNDS[b][0]))[0];
  }
  if (c.recipe.hero === d.hero) c.recipe.hero = least('hero', heroes);
  for (let guard = 0; guard < 20; guard++) {
    const mine = flat(c), same = DIMS.filter(k => mine[k] === d[k] && !FIXED.has(k));
    if (DIMS.length - DIMS.filter(k => mine[k] === d[k]).length >= MIN_DIFF + 4 || !same.length) break;
    const k = same[0], opts = (TOKENS.includes(k) ? Object.keys(CAT.tokens[k]) : L.variants(k)).filter(o => o !== mine[k] && (TOKENS.includes(k) || L.fits(site, k, o)));
    if (!opts.length) break;
    if (TOKENS.includes(k)) c[k] = least(k, opts); else if (k === 'motion') c.motion = least(k, opts); else c.recipe[k] = least(k, opts);
  }
  (log.uniqueness ||= []).push(`looked too much like ${d.name}: now ${c.mode} mode, ${c.ground} ground, ${c.recipe.hero} hero, ${DIMS.length - DIMS.filter(k => flat(c)[k] === d[k]).length} of ${DIMS.length} choices differ`);
}
// Every design already built for this business looked alike (out/build/spec.json now, earlier tries kept in
// out/build/looks-tried.json): the new one moves away from ALL of them, not only from the earlier sites. Moving away
// from the sites alone changed nothing when they already differed on paper (Pristine Interno, run 72: three tries of
// one design); moving away from the last build alone swung back to the first (SRI AARADHYA and Vemanachary, runs 77
// and 78, 9 Dec 2026: try 3 scored exactly what try 1 did).
const lookAvoid = {}; // slot -> variants a look-alike retry must not pick again (the layout rule below honours it)
if (AVOID.size) {
  const TRIED = 'out/build/looks-tried.json';
  let tried = [], built = null;
  try { const t = JSON.parse(fs.readFileSync(TRIED, 'utf8')); if (t.project === T.project) tried = t.designs; } catch { /* first look-alike retry */ }
  try { built = JSON.parse(fs.readFileSync('out/build/spec.json', 'utf8')); } catch { /* first design not built */ }
  if (built?.recipe) {
    const b = Object.fromEntries(DIMS.map(k => [k, flat(built)[k]]));
    if (!tried.some(t => DIMS.every(k => t[k] === b[k]))) tried.push(b);
    fs.writeFileSync(TRIED, JSON.stringify({ project: T.project, designs: tried }, null, 1));
  }
  if (tried.length) {
    const avoidHeroes = new Set([...tried.map(t => t.hero), ...designed.filter(d => AVOID.has(d.project)).map(d => d.hero)]);
    lookAvoid.hero = avoidHeroes;
    if (avoidHeroes.has(c.recipe.hero)) { const h = least('hero', L.variants('hero').filter(o => !avoidHeroes.has(o) && L.fits(site, 'hero', o))); if (h) c.recipe.hero = h; }
    const last = tried.at(-1);
    if ((c.rhythm || 'band-first') === (last.rhythm || 'band-first')) c.rhythm = (last.rhythm || 'band-first') === 'band-first' ? 'ground-first' : 'band-first';
    // And at least MIN_DIFF choices apart from each earlier try (sections and style tokens; the hero is set above).
    for (const d of tried) for (let guard = 0; guard < 20; guard++) {
      const mine = flat(c), same = DIMS.filter(k => mine[k] === d[k] && !FIXED.has(k) && k !== 'hero' && k !== 'rhythm');
      if (DIMS.length - DIMS.filter(k => mine[k] === d[k]).length >= MIN_DIFF || !same.length) break;
      const k = same[0], opts = (TOKENS.includes(k) ? Object.keys(CAT.tokens[k]) : L.variants(k)).filter(o => o !== mine[k] && (TOKENS.includes(k) || L.fits(site, k, o)));
      if (!opts.length) break;
      if (TOKENS.includes(k)) c[k] = least(k, opts); else if (k === 'motion') c.motion = least(k, opts); else c.recipe[k] = least(k, opts);
    }
    (log.uniqueness ||= []).push(`${tried.length} design(s) of theirs looked alike: now hero ${c.recipe.hero}, rhythm ${c.rhythm}; heroes tried ${[...avoidHeroes].join(', ')}`);
  }
}
if (AVOID.size) fit(); // the moves above must still suit their content

// ---------- no layout reuse (variant + parameters), slot by slot and for motion ----------
// A stable per-business order among equally good options, so two businesses do not walk the catalog identically.
const seed = s => [...`${T.project}:${s}`].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
const rotate = (arr, s) => arr.map((_, i) => arr[(i + (seed(s) % Math.max(arr.length, 1))) % arr.length]);
log.layouts = {};
for (const slot of L.LAYOUT_SLOTS) {
  const isMotion = slot === 'motion';
  const chosen = isMotion ? c.motion : c.recipe[slot];
  const fitting = L.variants(slot).filter(v => isMotion || L.fits(site, slot, v));
  // Slots their site does not show (no reviews, no numbers...) take no layout away from later sites.
  if (!isMotion && !L.isShown(site, slot, c.recipe)) { log.layouts[slot] = { variant: chosen, shown: false }; continue; }
  const taken = usedLayouts[slot];
  // A look-alike retry never goes back to a hero already tried: the one unused hero variant was picked every try
  // (9 Dec 2026), so the retry rebuilt the same first screen. Only when no other variant suits their content.
  const notTried = fitting.filter(v => !lookAvoid[slot]?.has(v));
  const fresh = (notTried.length ? notTried : fitting).filter(v => unusedVariant(slot, v));
  // 1. A variant no site has used: the model's, if it is one; otherwise another one, in this business's own order.
  let order = fresh.includes(chosen) ? [chosen] : rotate(fresh, slot);
  // 2. Only when no unused variant suits their content: used variants (the model's first), with an unused parameter set.
  if (!order.length) order = [chosen, ...rotate(fitting.filter(v => v !== chosen), slot)].filter(v => fitting.includes(v));
  if (lookAvoid[slot] && order.some(v => !lookAvoid[slot].has(v))) order = [...order.filter(v => !lookAvoid[slot].has(v)), ...order.filter(v => lookAvoid[slot].has(v))];
  let pickV = null, pickP = null;
  for (const v of order) {
    const want = c.params[slot] || {};
    const free = L.combos(slot, v, want).find(p => !taken.has(L.key(slot, v, p)));
    if (free) { pickV = v; pickP = free; break; }
  }
  if (!pickV) { log.layouts[slot] = { variant: chosen, exhausted: true }; (log.warnings ||= []).push(`${slot}: every layout that suits their content is used by an earlier site`); continue; }
  const why = pickV === chosen ? (L.key(slot, pickV, pickP) === L.key(slot, chosen, c.params[slot]) ? 'model' : 'model variant, parameters changed') : `${chosen} is used by ${[...taken.entries()].find(([k]) => k.split('|')[0] === chosen)?.[1] || 'an earlier site'}${fresh.length ? '' : ' (no unused variant suits their content)'}`;
  if (isMotion) c.motion = pickV; else c.recipe[slot] = pickV;
  c.params[slot] = pickP;
  log.layouts[slot] = { variant: pickV, params: pickP, why };
}
// Earlier rules may have been undone by the swaps above; the content fit still holds (only fitting variants were picked).
const layout = L.layoutOf({ recipe: c.recipe, params: c.params, motion: c.motion }, site);
for (const slot of L.LAYOUT_SLOTS) if (layout[slot] && usedLayouts[slot].has(L.key(slot, layout[slot].variant, layout[slot].params)))
  throw new Error(`internal: ${slot} layout ${L.key(slot, layout[slot].variant, layout[slot].params)} is used by ${usedLayouts[slot].get(L.key(slot, layout[slot].variant, layout[slot].params))}`);
log.capacity = L.capacity(REG.filter(r => r.project !== T.project), [{ project: T.project, layout }]);

const pair = OWN || FONTS.find(f => f.id === c.fontPair);
const fam = (name, axes) => `family=${name.replace(/ /g, '+')}${axes ? ':' + axes : ''}`;
const palette = buildPalette(c.accent, c.ground);
const report = paletteReport(palette);
// Banner photos for inner pages: their best landscape photos, a different one per page where possible.
const shown = new Set(site.images.map(i => i.id));
const wide = site.images.filter(i => i.w >= 900 && i.w / i.h >= 1.25 && i.id !== site.hero.image && !(roles?.decorative || []).includes(i.id) && !(roles?.logos || []).includes(i.id)).sort((a, b) => b.w - a.w).map(i => i.id);
const pool = [...new Set([...(roles?.featured || []).filter(id => shown.has(id)), ...wide])];
const pages = ['about', 'products', 'services', 'process', 'careers', 'gallery', 'clients', 'team', 'news', 'blog', 'contact'];
const pageImages = Object.fromEntries(pages.map((p, i) => [p, pool[i % Math.max(pool.length, 1)]]).filter(([, id]) => id));

const spec = {
  palette, fonts: { display: pair.display, body: pair.body, css: pair.css || `https://fonts.googleapis.com/css2?${fam(pair.display, pair.dAxes)}&${fam(pair.body, pair.bAxes)}&display=swap`, weight: pair.dWeight },
  motion: c.motion, radius: ['sharp', 'soft', 'round'].includes(c.radius) ? c.radius : 'soft',
  home: isCommercial ? 'practice' : 'showcase', pageImages, fontPair: pair.id, ground: c.ground, brandAccent: c.accent,
  ...Object.fromEntries(TOKENS.map(k => [k, c[k]])), recipe: c.recipe,
  params: Object.fromEntries(L.LAYOUT_SLOTS.map(s => [s, L.fullParams(s, s === 'motion' ? c.motion : c.recipe[s], c.params[s])])),
  // What the site shows per slot (variant + parameters; null = not shown): copied into registry/kit-sites.json.
  layout,
  note: `${c.why || ''} (chosen by ${c.model}; brand colours ${candidates.join(', ') || 'none'})`,
};
fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
log.spec = spec; log.contrast = report;
fs.writeFileSync('out/build/spec-ai.json', JSON.stringify(log, null, 1));
const low = Object.entries(log.capacity).filter(([, v]) => v.unusedLayouts < 10).map(([k, v]) => `${k} ${v.unusedLayouts}`);
console.log(`Design: ${c.mode} mode, accent ${palette.accent} on ${c.ground}, ${pair.display} + ${pair.body}, ${L.LAYOUT_SLOTS.map(s => layout[s] ? `${s} ${layout[s].variant}` : null).filter(Boolean).join(', ')}; lowest contrast ${Math.min(...report.map(r => r.ratio))} (${c.model})`);
console.log(`Layouts left: ${Object.entries(log.capacity).map(([k, v]) => `${k} ${v.unusedLayouts} (${v.unusedVariants} unused variants)`).join(', ')}${low.length ? `\nWARNING: few unused layouts left: ${low.join(', ')}` : ''}`);
