// Their own fonts and theme, from the harvest (out/build/brand.json: fonts = computed font-family of their headings
// and body text; theme = the grounds of their pages, measured by build/harvest.mjs). Used by spec-ai.mjs for every
// new site and by retheme.mjs for live sites. Rules:
//   fonts  their heading and body families when Google Fonts has them (the kit self-hosts them); a system font
//          without a free webfont gets its closest free match (Calibri -> Carlito, Helvetica -> Inter, ...)
//   mode   light when most of their grounds are light, dark when most are dark; a mixed page follows its most used ground
//   ground the dark ground tone (color.mjs GROUNDS) nearest to their own darkest ground, when they have one
import { GROUNDS, hslOf, hexToRgb } from './color.mjs';

// Fonts with no free webfont -> their closest free match on Google Fonts (metric-compatible where one exists).
const SUBST = {
  calibri: 'Carlito', cambria: 'Caladea', arial: 'Arimo', helvetica: 'Inter', 'helvetica neue': 'Inter', 'segoe ui': 'Open Sans',
  verdana: 'Noto Sans', tahoma: 'Noto Sans', 'trebuchet ms': 'Fira Sans', georgia: 'Gelasio', 'times new roman': 'Tinos', times: 'Tinos',
  'century gothic': 'Questrial', futura: 'Jost', 'gill sans': 'Lato', garamond: 'EB Garamond', 'book antiqua': 'Gelasio', 'franklin gothic': 'Libre Franklin',
};
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|-apple-system|blinkmacsystemfont|ui-sans-serif|ui-serif|emoji|apple color emoji|segoe ui emoji|segoe ui symbol|noto color emoji|inherit|initial|regular|bold)$/i;

/** First real family of a CSS font-family list ("\"Open Sans\", system-ui, ..." -> "Open Sans"). */
export function firstFamily(css = '') {
  for (const raw of String(css).split(',')) {
    const f = raw.trim().replace(/^["']|["']$/g, '').trim();
    if (f && !GENERIC.test(f)) return f;
  }
  return '';
}
const title = s => s.replace(/\b\w/g, c => c.toUpperCase());

/** A Google Fonts family and the weights it has (400..700 asked), or null when Google Fonts does not serve it.
 *  A network failure is retried (a lost lookup must not swap their font for another), then thrown. */
export async function googleFont(name) {
  const fam = name.replace(/ /g, '+');
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
  const get = async url => {
    for (let k = 1; ; k++) {
      try {
        const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
        if (r.status >= 500 && k < 4) throw new Error(`HTTP ${r.status}`);
        return r.ok ? await r.text() : null; // 400: Google Fonts does not have it in this form
      } catch (e) { if (k >= 4) throw new Error(`Google Fonts unreachable for ${name}: ${e.message}`); await new Promise(r => setTimeout(r, 1500 * k)); }
    }
  };
  for (const axes of ['wght@400;500;600;700', 'wght@400;700', '']) {
    const css = await get(`https://fonts.googleapis.com/css2?family=${fam}${axes ? ':' + axes : ''}&display=swap`);
    if (css == null) continue;
    // Only the open catalogue: Google also serves some licensed Docs fonts (e.g. Calibri) as TrueType from
    // /l/font?kit=..., which are not free to self-host; those get their free match instead.
    if (!/\.woff2\)/.test(css) || !/\/\* latin \*\//.test(css)) return null;
    const weights = [...new Set([...css.matchAll(/font-weight:\s*(\d+)/g)].map(m => +m[1]))].sort((x, y) => x - y);
    return { family: (css.match(/font-family:\s*'([^']+)'/) || [])[1] || name, variable: axes !== '', weights };
  }
  return null;
}
/** Google Fonts family for one of their CSS font-family lists: their own font, else its closest free match. */
async function resolve(css) {
  const f = firstFamily(css); if (!f) return null;
  const own = await googleFont(f) || (title(f.toLowerCase()) !== f ? await googleFont(title(f.toLowerCase())) : null);
  if (own) return { ...own, from: f, substitute: false };
  const sub = SUBST[f.toLowerCase()];
  const alt = sub && await googleFont(sub);
  return alt ? { ...alt, from: f, substitute: true } : null;
}
/** Their fonts as a kit font pair ({ id, display, body, dAxes, bAxes, dWeight, css, note }), or null when unknown.
 *  Only the weights the kit uses are requested (text 400 and 600, headings dWeight): each weight is a download. */
export async function ownFonts(brand) {
  const h = await resolve(brand?.fonts?.heading), b = await resolve(brand?.fonts?.body);
  const display = h || b, body = b || h;
  if (!display) return null;
  const has = (x, w) => x.weights.includes(w);
  const dWeight = [600, 700, 500].find(w => has(display, w)) ?? display.weights.at(-1) ?? 400;
  const textWeights = x => [400, has(x, 600) ? 600 : has(x, 700) ? 700 : null].filter(w => w && has(x, w));
  const axesOf = ws => (ws.length > 1 || ws[0] !== 400 ? `wght@${[...new Set(ws)].sort((p, q) => p - q).join(';')}` : '');
  const same = display.family === body.family;
  const dAxes = axesOf(same ? [...textWeights(body), dWeight] : [dWeight]), bAxes = same ? dAxes : axesOf(textWeights(body));
  const fam = (n, a) => `family=${n.replace(/ /g, '+')}${a ? ':' + a : ''}`;
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return {
    id: `own-${slug(display.family)}${same ? '' : `-${slug(body.family)}`}`,
    display: display.family, body: body.family, dAxes, bAxes, dWeight,
    css: `https://fonts.googleapis.com/css2?${fam(display.family, dAxes)}${same ? '' : '&' + fam(body.family, bAxes)}&display=swap`,
    note: [display, ...(same ? [] : [body])].map(x => x.substitute ? `${x.family} (for their ${x.from})` : x.family).join(' + '),
  };
}

/** Their light or dark theme from the harvest's measurement, or null when it was not measured. */
export function themeMode(theme) {
  if (!theme || typeof theme.light !== 'number') return null;
  if (theme.light >= 0.6) return 'light';
  if (theme.light <= 0.25) return 'dark';
  const [r, g, b] = hexToRgb(theme.main || '#ffffff');
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5 ? 'light' : 'dark';
}
/** The kit ground tone nearest to their darkest ground (hue and saturation), or null when they have none. */
export function groundFor(theme) {
  if (!theme?.dark) return null;
  const [h, s] = hslOf(theme.dark);
  if (s < 0.08) return 'neutral'; // black / graphite
  const dist = ([gh, gs]) => { const d = Math.abs(gh - h) % 360; return Math.min(d, 360 - d) / 180 + Math.abs(gs - s); };
  return Object.entries(GROUNDS).sort((a, b) => dist(a[1]) - dist(b[1]))[0][0];
}
