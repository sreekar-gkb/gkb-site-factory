// Gives a built site THEIR fonts and light/dark theme (lib/brand-theme.mjs) without changing anything else of its
// design (layouts, accent, tokens): for sites that went live before spec-ai.mjs applied this rule.
// Usage: node pipeline/retheme.mjs     reads out/build/{spec.json,brand.json}, rewrites out/build/spec.json
import fs from 'node:fs';
import { buildPalette, paletteReport } from './lib/color.mjs';
import { ownFonts, themeMode, groundFor } from './lib/brand-theme.mjs';

const spec = JSON.parse(fs.readFileSync('out/build/spec.json', 'utf8'));
const brand = JSON.parse(fs.readFileSync('out/build/brand.json', 'utf8'));
const before = `${spec.fonts.display} + ${spec.fonts.body}, ${spec.mode}, ${spec.ground || '?'} ground`;
const own = await ownFonts(brand);
if (own) {
  spec.fonts = { display: own.display, body: own.body, css: own.css, weight: own.dWeight };
  spec.fontPair = own.id;
}
const mode = themeMode(brand.theme), ground = mode ? groundFor(brand.theme) : null;
if (mode) spec.mode = mode;
if (ground && ground !== spec.ground) { spec.ground = ground; spec.palette = buildPalette(spec.brandAccent || spec.palette.accent, ground); }
const low = Math.min(...paletteReport(spec.palette).map(r => r.ratio));
spec.note = `${(spec.note || '').replace(/\s*Their own fonts and theme:.*$/, '')} Their own fonts and theme: ${own ? own.note : 'fonts unknown'}, ${mode || 'mode unknown'}.`;
fs.writeFileSync('out/build/spec.json', JSON.stringify(spec, null, 1));
console.log(`Retheme: ${before} -> ${spec.fonts.display} + ${spec.fonts.body}, ${spec.mode}, ${spec.ground} ground (lowest contrast ${low})`);
