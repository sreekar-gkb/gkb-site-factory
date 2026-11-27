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

const isCommercial = /office|corporate|commercial|workstation|partition|contract|institution|turnkey|fit.?out|hospital|showroom/i.test(JSON.stringify(site.services) + (site.business.description || ''));

async function choose(feedback = '') {
  const { text, model } = await ask({
    label: 'design spec', prefer: 'groq', maxTokens: 1500, json: true,
    system: 'You are the art director of a web studio redesigning an interior design company\'s website. You choose a design direction that grows out of THEIR brand and feels premium. Answer with JSON only.',
    user: `Business: ${site.business.name} (${site.business.city}). They say: "${(site.business.description || site.hero.sub || '').slice(0, 300)}"
Services: ${site.services.items.map(s => s.title).slice(0, 12).join(', ')}
Their brand colours (from their logo and CSS): ${candidates.join(', ') || 'none found'}
Their current fonts: ${JSON.stringify(brand.fonts)}
Font pairs you may use (id: display + body, mood): ${FONTS.filter(f => !usedFonts.has(f.id)).map(f => `${f.id}: ${f.display} + ${f.body} (${f.mood})`).join('; ')}
Ground tones (dark base colour): ${Object.keys(GROUNDS).join(', ')}
Sites already built (do not look like them): ${others.map(r => `${r.name}: accent ${r.accent}, ground ${r.ground || r.tone}, fonts ${r.fontPair}, home ${r.home || '-'}`).join('; ') || 'none'}
Home layouts: "showcase" = full-screen photo hero, centred heading (luxury homes, residential); "practice" = split hero with facts, client names, numbered services, process timeline (established firms, commercial or turnkey work).
${feedback}
Return JSON: {"accent": "#hex (one of their brand colours, or a richer/deeper version of it if it is too pale or neon; only if they have none, a colour that suits them)", "ground": "<ground tone>", "fontPair": "<id>", "home": "showcase|practice", "motion": "calm|editorial|lively", "radius": "sharp|soft|round", "why": "one sentence"}`,
  });
  return { ...jsonOf(text), model };
}

function check(c) {
  const problems = [];
  if (!/^#[0-9a-f]{6}$/i.test(c.accent || '')) problems.push('accent must be a #rrggbb colour');
  if (!GROUNDS[c.ground]) problems.push(`ground must be one of ${Object.keys(GROUNDS).join(', ')}`);
  if (!FONTS.some(f => f.id === c.fontPair)) problems.push('fontPair must be an id from the list');
  else if (usedFonts.has(c.fontPair)) problems.push(`font pair ${c.fontPair} is already used by another site`);
  if (!['showcase', 'practice'].includes(c.home)) problems.push('home must be showcase or practice');
  if (problems.length) return problems;
  for (const r of others) if (r.accent && (r.ground || 'neutral') === c.ground && hueDistance(r.accent, c.accent) < 30)
    problems.push(`accent ${c.accent} with ground ${c.ground} is too close to ${r.name} (${r.accent}, same ground): pick a different brand colour or ground`);
  return problems;
}

let c = null, problems = [];
for (let round = 1; round <= 3; round++) {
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
  c = { accent, ground, fontPair: free[0].id, home: isCommercial ? 'practice' : 'showcase', motion: 'calm', radius: 'soft', why: 'code fallback (model unavailable or rules not met)', model: 'rules' };
  log.fallback = c;
}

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
  home: c.home, pageImages, fontPair: pair.id, ground: c.ground, brandAccent: c.accent,
  note: `${c.why || ''} (chosen by ${c.model}; brand colours ${candidates.join(', ') || 'none'})`,
};
fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
log.spec = spec; log.contrast = report;
fs.writeFileSync('out/build/spec-ai.json', JSON.stringify(log, null, 1));
console.log(`Design: accent ${palette.accent} on ${c.ground}, ${pair.display} + ${pair.body}, ${c.home} home, lowest contrast ${Math.min(...report.map(r => r.ratio))} (${c.model})`);
