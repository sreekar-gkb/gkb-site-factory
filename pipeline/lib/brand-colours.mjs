// Their brand colours: their logo's strongest colours first, then the colours their CSS uses most (build/harvest.mjs,
// brand.json). Greys, black and white are not brand colours: a black-and-white brand has none (Roiretni), and then
// the design keeps to a deep neutral accent rather than inventing a colour.
// Used by pipeline/spec-ai.mjs (a new design) and pipeline/rebrand.mjs (a live site's logo and colours corrected).
import fs from 'node:fs';
import sharp from 'sharp';
import { hslOf } from './color.mjs';

// The accent of a brand with no colour of its own: a warm charcoal.
export const NEUTRAL_ACCENT = '#3d3a36';

export async function logoColours(file) {
  if (!file || !fs.existsSync(file)) return [];
  try {
    const { data, info } = await sharp(file).resize(48, 48, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const bins = new Map();
    for (let i = 0; i < data.length; i += info.channels) {
      const hex = '#' + [data[i], data[i + 1], data[i + 2]].map(v => (Math.round(v / 24) * 24).toString(16).padStart(2, '0').slice(-2)).join('');
      const [, s, l] = hslOf(hex); if (s < 0.25 || l < 0.15 || l > 0.85) continue; // skip greys, black, white
      bins.set(hex, (bins.get(hex) || 0) + 1);
    }
    return [...bins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([h]) => h);
  } catch { return []; }
}

export async function brandColours(brand, logoFile) {
  return [...new Set([...(await logoColours(logoFile)), ...(brand?.colors || [])])]
    .filter(c => /^#[0-9a-f]{6}$/i.test(c)).filter(c => { const [, s, l] = hslOf(c); return s > 0.2 && l > 0.15 && l < 0.85; }).slice(0, 6);
}
