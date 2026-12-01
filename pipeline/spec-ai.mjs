// Step 4 of the daily pipeline: the design spec (src/design/spec.json) for this business.
// A free model makes the TASTE decisions from the business's own brand: which of their colours leads, the
// ground tone, the font pair, the home layout, the motion. Code makes the RULE decisions: it builds the
// 12-colour palette with every text colour pushed to WCAG AA, and enforces uniqueness against every site
// already built (registry/kit-sites.json): a font pair is never reused; the accent must be at least 30° of
// hue away from earlier sites that use the same ground tone.
// Usage: node pipeline/spec-ai.mjs     reads out/build/{site/site.json,brand.json,content.json,photos.json}
//                                       writes out/build/spec.json + spec-ai.json
import fs from 'node:fs';
import sharp from 'sharp';
import { ask, jsonOf } from '../build/llm.mjs';
import { buildPalette, paletteReport, GROUNDS, hslOf, hueDistance } from './lib/color.mjs';

const site = JSON.parse(fs.readFileSync('out/build/content.json', 'utf8'));
const brand = JSON.parse(fs.readFileSync('out/build/brand.json', 'utf8'));
const roles = fs.existsSync('out/build/photos.json') ? JSON.parse(fs.readFileSync('out/build/photos.json', 'utf8')) : null;
const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const FONTS = JSON.parse(fs.readFileSync('kit/src/design/fonts.json', 'utf8')).pairs;
const REG = fs.existsSync('registry/kit-sites.json') ? JSON.parse(fs.readFileSync('registry/kit-sites.json', 'utf8')) : [];
const others = REG.filter(r => r.project !== T.project);
const usedFonts = new Set([...others.map(r => r.fontPair), ...FONTS.filter(f => f.usedBy && f.usedBy !== T.project).map(f => f.id)]);
const log = {};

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

// The kit's design catalog: tokens (mode, shape, cards, ...) and one variant per section (recipe).
const CAT = JSON.parse(fs.readFileSync('kit/src/design/catalog.json', 'utf8'));
const TOKENS = Object.keys(CAT.tokens), SLOTS = Object.keys(CAT.recipe);
// Uniqueness: these choices are compared with every earlier site; a new site must differ on at least MIN_DIFF.
const DIMS = ['mode', 'hero', 'about', 'services', 'highlights', 'projects', 'cta', 'pageHero', 'footer', 'shape', 'cards', 'buttons', 'heads', 'eyebrow', 'texture', 'fontPair', 'ground'];
const MIN_DIFF = 9;
const flat = d => ({ ...d, ...(d.recipe || {}) });
const designed = others.filter(r => r.hero || r.recipe?.hero).map(flat);
const diff = (a, b) => DIMS.filter(k => a[k] !== b[k]);
const catalogText = [
  ...TOKENS.map(k => `${k}: ${Object.entries(CAT.tokens[k]).map(([o, d]) => `${o} (${d})`).join('; ')}`),
  ...SLOTS.map(k => `${k}: ${Object.entries(CAT.recipe[k]).map(([o, d]) => `${o} (${d})`).join('; ')}`),
].join('\n');

const isCommercial = /office|corporate|commercial|workstation|partition|contract|institution|turnkey|fit.?out|hospital|showroom/i.test(JSON.stringify(site.services) + (site.business.description || ''));

async function choose(feedback = '') {
  const { text, model } = await ask({
    label: 'design spec', prefer: 'groq', maxTokens: 2500, json: true,
    system: 'You are the art director of a web studio redesigning an interior design company\'s website. You choose a design direction that grows out of THEIR brand and feels premium. Answer with JSON only.',
    user: `Business: ${site.business.name} (${site.business.city}). They say: "${(site.business.description || site.hero.sub || '').slice(0, 300)}"
Services: ${site.services.items.map(s => s.title).slice(0, 12).join(', ')}
Their brand colours (from their logo and CSS): ${candidates.join(', ') || 'none found'}
Their current fonts: ${JSON.stringify(brand.fonts)}
Font pairs you may use (id: display + body, mood): ${FONTS.filter(f => !usedFonts.has(f.id)).map(f => `${f.id}: ${f.display} + ${f.body} (${f.mood})`).join('; ')}
Ground tones (dark base colour): ${Object.keys(GROUNDS).join(', ')}
Sites already built (do not look like them): ${others.map(r => `${r.name}: accent ${r.accent}, ground ${r.ground || r.tone}, fonts ${r.fontPair}, home ${r.home || '-'}`).join('; ') || 'none'}
Their content: ${site.services.items.length} services (${site.services.items.filter(s => s.image).length} with photos), ${site.featured?.images.length ?? 0} project photos, ${site.stats ? 'numbers: ' + site.stats.items.map(s => s.value).join(', ') : 'no numbers'}, ${site.process ? 'a process' : 'no process'}, ${site.testimonials ? 'reviews' : 'no reviews'}, ${site.clients ? 'clients/brands' : 'no client list'}.
DESIGN CATALOG (pick one option per line):
${catalogText}
Sites already built, with their full designs (yours must differ from EACH on at least ${MIN_DIFF} of: ${DIMS.join(', ')}):
${designed.map(d => `${d.name}: ${DIMS.map(k => `${k}=${d[k]}`).join(' ')}`).join('\n') || 'none'}
${feedback}
Return JSON: {"accent": "#hex (one of their brand colours, or a richer/deeper version of it if it is too pale or neon; only if they have none, a colour that suits them)", "ground": "<ground tone>", "fontPair": "<id>", "motion": "calm|editorial|lively", "radius": "sharp|soft|round",
 ${TOKENS.map(k => `"${k}": "<option>"`).join(', ')},
 "recipe": {${SLOTS.map(k => `"${k}": "<option>"`).join(', ')}},
 "why": "one sentence on how the design fits this business"}`,
  });
  return { ...jsonOf(text), model };
}

function check(c) {
  const problems = [];
  if (!/^#[0-9a-f]{6}$/i.test(c.accent || '')) problems.push('accent must be a #rrggbb colour');
  if (!GROUNDS[c.ground]) problems.push(`ground must be one of ${Object.keys(GROUNDS).join(', ')}`);
  if (!FONTS.some(f => f.id === c.fontPair)) problems.push('fontPair must be an id from the list');
  else if (usedFonts.has(c.fontPair)) problems.push(`font pair ${c.fontPair} is already used by another site`);
  for (const k of TOKENS) if (!(c[k] in CAT.tokens[k])) problems.push(`${k} must be one of ${Object.keys(CAT.tokens[k]).join(', ')}`);
  for (const k of SLOTS) if (!(c.recipe?.[k] in CAT.recipe[k])) problems.push(`recipe.${k} must be one of ${Object.keys(CAT.recipe[k]).join(', ')}`);
  if (problems.length) return problems;
  const mine = flat({ ...c, recipe: c.recipe });
  for (const d of designed) { const n = diff(mine, d).length; if (n < MIN_DIFF) problems.push(`too similar to ${d.name}: differs on only ${n} of ${DIMS.length} (needs ${MIN_DIFF}); change some of: ${DIMS.filter(k => mine[k] === d[k]).join(', ')}`); }
  for (const r of others) if (r.accent && (r.ground || 'neutral') === c.ground && hueDistance(r.accent, c.accent) < 30)
    problems.push(`accent ${c.accent} with ground ${c.ground} is too close to ${r.name} (${r.accent}, same ground): pick a different brand colour or ground`);
  return problems;
}

let c = null, problems = [];
// On the look-alike second pass the model's first answer is reused (no model calls); code then moves the design.
const AVOID = new Set((process.env.LOOKS_AVOID || '').split(',').filter(Boolean));
const earlier = AVOID.size ? (() => { try { const l = JSON.parse(fs.readFileSync('out/build/spec-ai.json', 'utf8')); return Object.keys(l).filter(k => /^round\d$/.test(k)).map(k => l[k].choice).filter(Boolean).pop(); } catch { return null; } })() : null;
if (earlier) { c = earlier; problems = check(c); log.reusedChoice = true; }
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
  const groundsFree = Object.keys(GROUNDS);
  const accent = candidates[0] || '#b0703c';
  const ground = groundsFree.find(g => !others.some(r => (r.ground || 'neutral') === g && r.accent && hueDistance(r.accent, accent) < 30)) || 'neutral';
  const keep = c && !problems.some(p => /accent|ground|fontPair/.test(p)) ? c : null;
  c = { ...(c || {}), accent: keep?.accent ?? accent, ground: keep?.ground ?? ground, fontPair: keep?.fontPair ?? free[0].id, motion: c?.motion || 'calm', radius: c?.radius || 'soft',
    why: (c?.why ? c.why + ' ' : '') + '(rules completed the design)', model: c?.model ? c.model + ' + rules' : 'rules' };
  log.fallback = true;
}

// Every token and slot gets a valid option; then code makes the design unique if the model did not.
const usage = (k, o) => designed.filter(d => d[k] === o).length;
const least = (k, opts) => [...opts].sort((a, b) => usage(k, a) - usage(k, b))[0];
for (const k of TOKENS) if (!(c[k] in CAT.tokens[k])) c[k] = least(k, Object.keys(CAT.tokens[k]));
c.recipe = c.recipe || {};
for (const k of SLOTS) if (!(c.recipe[k] in CAT.recipe[k])) c.recipe[k] = least(k, Object.keys(CAT.recipe[k]));
// Content fit: rails, bento and masonry need 4+ items; a split hero wants numbers to show.
const fit = () => {
  if (site.services.items.length < 4 && ['rail', 'bento'].includes(c.recipe.services)) c.recipe.services = site.services.items.length > 2 ? 'cards' : 'list';
  if ((site.featured?.images.length ?? 0) < 4 && ['rail', 'masonry'].includes(c.recipe.projects)) c.recipe.projects = 'grid';
  if (!site.stats && c.recipe.hero === 'split') c.recipe.hero = 'mosaic';
};
fit();
for (let guard = 0; guard < 40; guard++) {
  const mine = flat(c);
  const close = designed.map(d => ({ d, same: DIMS.filter(k => mine[k] === d[k]) })).filter(x => DIMS.length - x.same.length < MIN_DIFF).sort((a, b) => b.same.length - a.same.length)[0];
  if (!close) break;
  // Change the shared choice whose alternatives are least used across earlier sites (fontPair/ground are colour/type, left to the rules above).
  const k = close.same.find(x => x !== 'fontPair' && x !== 'ground') ?? close.same[0];
  const opts = Object.keys(TOKENS.includes(k) ? CAT.tokens[k] : CAT.recipe[k]).filter(o => o !== mine[k]);
  const pick = least(k, opts);
  if (TOKENS.includes(k)) c[k] = pick; else c.recipe[k] = pick;
  (log.uniqueness ||= []).push(`${k}: ${mine[k]} -> ${pick} (was too close to ${close.d.name})`);
}
// Second try after pipeline/looks.mjs found the built site LOOKS like earlier ones (LOOKS_AVOID=project,...):
// move away from each of them on the choices that change the look most (light/dark, ground tone, hero) and on
// four more choices than the usual minimum.
for (const d of designed.filter(d => AVOID.has(d.project))) {
  const heroes = Object.keys(CAT.recipe.hero).filter(o => o !== d.hero && (site.stats || o !== 'split'));
  if (c.mode === d.mode) c.mode = Object.keys(CAT.tokens.mode).find(o => o !== d.mode);
  if (c.ground === (d.ground || 'neutral')) c.ground = Object.keys(GROUNDS).filter(g => g !== (d.ground || 'neutral')).sort((a, b) => usage('ground', a) - usage('ground', b))[0];
  if (c.recipe.hero === d.hero) c.recipe.hero = least('hero', heroes);
  for (let guard = 0; guard < 20; guard++) {
    const mine = flat(c), same = DIMS.filter(k => mine[k] === d[k] && k !== 'fontPair' && k !== 'ground');
    if (DIMS.length - DIMS.filter(k => mine[k] === d[k]).length >= MIN_DIFF + 4 || !same.length) break;
    const k = same[0], opts = Object.keys(TOKENS.includes(k) ? CAT.tokens[k] : CAT.recipe[k]).filter(o => o !== mine[k]);
    if (TOKENS.includes(k)) c[k] = least(k, opts); else c.recipe[k] = least(k, opts);
  }
  (log.uniqueness ||= []).push(`looked too much like ${d.name}: now ${c.mode} mode, ${c.ground} ground, ${c.recipe.hero} hero, ${DIMS.length - DIMS.filter(k => flat(c)[k] === d[k]).length} of ${DIMS.length} choices differ`);
}

if (AVOID.size) fit(); // the moves above must still suit their content

const pair = FONTS.find(f => f.id === c.fontPair);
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
  palette, fonts: { display: pair.display, body: pair.body, css: `https://fonts.googleapis.com/css2?${fam(pair.display, pair.dAxes)}&${fam(pair.body, pair.bAxes)}&display=swap`, weight: pair.dWeight },
  motion: ['calm', 'editorial', 'lively'].includes(c.motion) ? c.motion : 'calm', radius: ['sharp', 'soft', 'round'].includes(c.radius) ? c.radius : 'soft',
  home: isCommercial ? 'practice' : 'showcase', pageImages, fontPair: pair.id, ground: c.ground, brandAccent: c.accent,
  ...Object.fromEntries(TOKENS.map(k => [k, c[k]])), recipe: c.recipe,
  note: `${c.why || ''} (chosen by ${c.model}; brand colours ${candidates.join(', ') || 'none'})`,
};
fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
log.spec = spec; log.contrast = report;
fs.writeFileSync('out/build/spec-ai.json', JSON.stringify(log, null, 1));
console.log(`Design: ${c.mode} mode, accent ${palette.accent} on ${c.ground}, ${pair.display} + ${pair.body}, hero ${c.recipe.hero}, services ${c.recipe.services}, projects ${c.recipe.projects}, shape ${c.shape}; lowest contrast ${Math.min(...report.map(r => r.ratio))} (${c.model})`);
