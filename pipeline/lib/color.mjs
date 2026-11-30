// Colour maths for the design step: hex/HSL conversion, WCAG contrast, and building the kit's 12-colour
// palette from one accent and a ground tone, with every text colour pushed until it passes WCAG AA (4.5:1).

export const hexToRgb = h => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const rgbToHex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function hslToRgb([h, s, l]) {
  h = ((h % 360) + 360) % 360 / 360;
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
export const hsl = (h, s, l) => rgbToHex(hslToRgb([h, s, l]));
export const hslOf = hex => rgbToHsl(hexToRgb(hex));
const lum = hex => { const c = hexToRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const hueDistance = (a, b) => { const d = Math.abs(hslOf(a)[0] - hslOf(b)[0]) % 360; return d > 180 ? 360 - d : d; };

/** CSS color-mix(in srgb, a t, b) as a hex (the kit's light card ground is paper 93% + paperInk). */
export const mixHex = (a, b, t) => { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.map((v, i) => v * t + y[i] * (1 - t))); };
export const paperSurface = p => mixHex(p.paper, p.paperInk, 0.93);

/** Re-check the light-ground text colours on every light ground the kit paints (paper, cards, white) and push any
 *  that fall short. Safe to run on an existing palette (build.mjs does, so older specs are repaired too). */
export function fixLight(p) {
  const grounds = [p.paper, paperSurface(p), '#ffffff'];
  return { ...p, paperMuted: pushTo(p.paperMuted, grounds, 4.6, -1), paperAccent: pushTo(p.paperAccent, grounds, 4.6, -1) };
}

/** Move a colour's lightness up (dir 1) or down (-1) until it reaches `min` contrast on every ground. */
export function pushTo(hex, grounds, min = 4.5, dir = 1) {
  let [h, s, l] = hslOf(hex);
  for (let i = 0; i < 100 && grounds.some(g => contrast(hsl(h, s, l), g) < min); i++) l = Math.max(0, Math.min(1, l + dir * 0.01));
  return hsl(h, s, l);
}

// Ground tones: the hue and saturation of the dark ground (lightness is fixed by the builder).
export const GROUNDS = {
  neutral: [30, 0.06], warm: [28, 0.16], espresso: [22, 0.28], cool: [210, 0.12], navy: [222, 0.38],
  green: [150, 0.2], olive: [75, 0.18], plum: [300, 0.16], teal: [185, 0.3], charcoal: [200, 0.05],
};

/** The kit's palette (src/lib/schema.ts SpecSchema) from an accent and a ground tone. */
export function buildPalette(accentHex, ground = 'neutral') {
  const [gh, gs] = GROUNDS[ground] || GROUNDS.neutral;
  const [ah, as] = hslOf(accentHex);
  const bg = hsl(gh, gs, 0.075), surface = hsl(gh, gs, 0.11), raised = hsl(gh, gs, 0.15);
  const ink = hsl(gh || ah, 0.25, 0.93);
  const muted = pushTo(hsl(gh, 0.08, 0.66), [bg, surface, raised], 4.6, 1);
  // Accent as a button: keep the brand colour if white or near-black text reads on it, else darken it until white does.
  let accent = accentHex, accentInk = '#ffffff';
  if (contrast(accent, '#ffffff') < 4.5) {
    if (contrast(accent, bg) >= 4.5) accentInk = bg; // light accent (gold, sand): dark text on it
    else accent = pushTo(accent, ['#ffffff'], 4.6, -1);
  }
  const accentText = pushTo(accentHex, [bg, surface, raised], 4.6, 1);
  const paper = hsl(ah, Math.min(as, 0.35), 0.955);
  const paperInk = hsl(gh, Math.max(gs, 0.1), 0.1);
  const paperMuted = pushTo(hsl(gh, 0.06, 0.42), [paper, '#ffffff'], 4.8, -1);
  const paperAccent = pushTo(accentHex, [paper, '#ffffff'], 4.6, -1);
  return fixLight({ bg, surface, raised, ink, muted, accent, accentInk, accentText, paper, paperInk, paperMuted, paperAccent });
}

/** Every text/ground pair the kit uses, with its contrast; all must be >= 4.5. */
export function paletteReport(p) {
  const pairs = [['ink', 'bg'], ['muted', 'bg'], ['muted', 'surface'], ['accentText', 'bg'], ['accentText', 'surface'], ['accentInk', 'accent'],
    ['paperInk', 'paper'], ['paperMuted', 'paper'], ['paperAccent', 'paper'], ['paperMuted', 'paperSurface'], ['paperAccent', 'paperSurface']];
  const q = { ...p, paperSurface: paperSurface(p) };
  return pairs.map(([t, g]) => ({ pair: `${t} on ${g}`, ratio: +contrast(q[t], q[g]).toFixed(2) }));
}
