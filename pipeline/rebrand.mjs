// Corrects a live site's logo and brand colours from a fresh look at their own site, keeping everything else of its
// design (layouts, fonts, ground, photos, text): for sites built before build/harvest.mjs read inline SVG logos,
// Wix image addresses and visible-only colours (Roiretni, run 80, 9 Dec 2026: no logo, and a blue accent taken from
// Wix's hidden controls for a black-and-white brand).
// Usage: node pipeline/rebrand.mjs <fresh harvest dir>   (that dir holds out/build/{site/site.json, site/media/logo.webp,
// brand.json} from build/harvest.mjs run on their site now). Rewrites out/build/{site/site.json, brand.json, spec.json}.
import fs from 'node:fs';
import path from 'node:path';
import { buildPalette, paletteReport } from './lib/color.mjs';
import { brandColours, NEUTRAL_ACCENT } from './lib/brand-colours.mjs';

const FRESH = process.argv[2];
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
if (!FRESH || !fs.existsSync(path.join(FRESH, 'out/build/site/site.json'))) { console.error('rebrand: no fresh harvest'); process.exit(1); }
const fresh = read(path.join(FRESH, 'out/build/site/site.json'));
const freshBrand = read(path.join(FRESH, 'out/build/brand.json'));
const site = read('out/build/site/site.json'), brand = read('out/build/brand.json'), spec = read('out/build/spec.json');

const notes = [];
if (fresh.logo) {
  fs.copyFileSync(path.join(FRESH, 'out/build/site', fresh.logo), path.join('out/build/site', fresh.logo));
  notes.push(site.logo ? 'logo replaced with the one on their site now' : 'their logo added (there was none)');
  site.logo = fresh.logo;
} else notes.push(site.logo ? 'no logo found on their site now: the kept one stays' : 'no logo found on their site');
brand.colors = freshBrand.colors || [];
fs.writeFileSync('out/build/site/site.json', JSON.stringify(site, null, 1));
fs.writeFileSync('out/build/brand.json', JSON.stringify(brand, null, 1));

const candidates = await brandColours(brand, site.logo ? 'out/build/site' + site.logo : null);
const before = spec.brandAccent || spec.palette?.accent;
const accent = candidates[0] || NEUTRAL_ACCENT;
spec.brandAccent = accent;
// A black-and-white brand gets plain grey dark bands too, not a tinted ground.
if (!candidates.length) spec.ground = 'neutral';
spec.palette = buildPalette(accent, spec.ground);
spec.note = `${(spec.note || '').replace(/\s*Brand corrected:.*$/, '')} Brand corrected: accent ${accent} (${candidates.length ? 'their brand colours ' + candidates.join(', ') : 'their brand is black, white and grey'}).`;
fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
const low = Math.min(...paletteReport(spec.palette).map(r => r.ratio));
console.log(`Rebrand: ${notes.join('; ')}; accent ${before} -> ${accent} (lowest contrast ${low})`);
