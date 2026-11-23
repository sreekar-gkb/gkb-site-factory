// Design step: (1) a unique design brief, checked for contrast, real Google Fonts and >=7/9 difference
// from every site in the registry; (2) the design-layer files, written by a free model against a strict
// contract. Only src/design/* is model-written; content, images and GKB elements are fixed scaffold code.
import fs from 'node:fs';
import { ask, code, jsonOf } from './llm.mjs';

// ---------- colour helpers ----------
const hex = h => { const m = /^#?([0-9a-f]{6})$/i.exec((h || '').trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };
const lum = rgb => { const c = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const A = hex(a), B = hex(b); if (!A || !B) return 0; const [x, y] = [lum(A), lum(B)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const dist = (a, b) => { const A = hex(a), B = hex(b); return A && B ? Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) : 999; };
const toHex = rgb => '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => toHex(hex(a).map((v, i) => v + (hex(b)[i] - v) * t));

/** Nudges a colour toward black or white until it reaches the target contrast on `bg`. */
export function ensure(color, bg, target) {
  if (contrast(color, bg) >= target) return color;
  const toward = lum(hex(bg)) > 0.4 ? '#000000' : '#ffffff';
  for (let t = 0.05; t <= 1; t += 0.05) { const c = mix(color, toward, t); if (contrast(c, bg) >= target) return c; }
  return toward;
}

async function fontExists(name) {
  try { const r = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}&display=swap`, { signal: AbortSignal.timeout(15000) }); return r.ok; }
  catch { return false; }
}

const DIMS = ['palette', 'typefaces', 'hero', 'three_d', 'interaction', 'layout', 'motion', 'navigation', 'close'];

function siteSummary(site, brand) {
  const p = site.pages.map(x => `${x.label} (${x.path}): ${x.blocks.filter(b => b.t !== 'img').length} text blocks, ${x.blocks.filter(b => b.t === 'img').reduce((n, b) => n + b.ids.length, 0)} images`).join('\n');
  const firstText = site.pages[0].blocks.filter(b => b.t === 'p' || b.t === 'h').slice(0, 8).map(b => b.text).join(' / ');
  return `Business: ${site.business.name}
Website: ${site.business.website}
Tagline: ${site.business.tagline}
Description: ${site.business.description}
Their current brand colours (computed from the old site): ${brand.colors.join(', ') || 'none detected'}
Their current fonts: heading ${brand.fonts.heading}; body ${brand.fonts.body}
Images: ${site.images.length} of their own project photos.
Pages:\n${p}
Home page opening text: ${firstText.slice(0, 900)}`;
}

/** Step 1: brief with validation and uniqueness gate. */
export async function makeBrief(site, brand, registry, ideaBank) {
  const reg = registry.map(r => `- ${r.site}: ${DIMS.map(d => `${d}=${JSON.stringify(r[d])}`).join('; ')}`).join('\n');
  let feedback = '';
  for (let round = 1; round <= 5; round++) {
    const { text, model } = await ask({
      label: `brief r${round}`, json: true, maxTokens: 3000,
      system: 'You are the design director of a premium web studio. You design one-of-a-kind websites for interior-design businesses. Answer with one JSON object only.',
      user: `Design a premium, distinctive website concept for this business. It must feel like the business's own brand, elevated.
${siteSummary(site, brand)}

Already-built sites (your design MUST differ from EACH of them on at least 7 of these 9 dimensions: ${DIMS.join(', ')}):
${reg || '(none)'}

Idea bank (optional inspiration, never copy an already-used direction):
${ideaBank}

Rules:
- Palette: 6 hex colours. Derive it from the business's own brand colours where they exist, refined. bg/fg contrast >= 7, muted/bg >= 4.5, accent_contrast/accent >= 4.5.
- Typefaces: two real Google Fonts families (exact family names), display + body. Not Fraunces, not Geist.
- three_d: a 3D idea buildable in react-three-fiber from primitive/procedural geometry only (boxes, planes, cylinders, extrusions, instanced meshes, lights). No external models or textures.
- Everything must be implementable by a mid-level developer in one day; be concrete.
${feedback}
Return exactly:
{"palette_name": "...", "palette": {"bg": "#", "surface": "#", "fg": "#", "muted": "#", "accent": "#", "accent_contrast": "#"},
 "typefaces": {"display": "Google Font name", "body": "Google Font name"}, "radius_px": n,
 "hero": "concrete first-screen concept", "three_d": "concrete 3D scene", "interaction": "one signature interaction",
 "layout": "layout grammar for sections", "motion": "motion style", "navigation": "navigation treatment", "close": "how the page ends (contact band)",
 "rationale": "why this fits the business"}`,
    });
    let b;
    try { b = jsonOf(text); } catch (e) { feedback = `Your last answer was not valid JSON (${e.message}).`; continue; }
    const errs = [];
    const P = b.palette || {};
    for (const k of ['bg', 'surface', 'fg', 'muted', 'accent', 'accent_contrast']) if (!hex(P[k])) errs.push(`palette.${k} is not a #rrggbb colour`);
    if (!errs.length) { // deterministic contrast repair (documented in the report)
      P.fg = ensure(P.fg, P.bg, 7); P.muted = ensure(P.muted, P.bg, 4.5); P.accent_contrast = ensure(P.accent_contrast, P.accent, 4.5);
      if (contrast(P.fg, P.surface) < 4.5) P.surface = mix(P.surface, P.bg, 1);
    }
    for (const f of ['display', 'body']) if (!b.typefaces?.[f] || !(await fontExists(b.typefaces[f]))) errs.push(`typeface ${f} "${b.typefaces?.[f]}" is not a Google Fonts family`);
    if (/fraunces|geist/i.test(JSON.stringify(b.typefaces || {}))) errs.push('Fraunces/Geist are already used');
    // Uniqueness: palette + typefaces checked by numbers, the other 7 dimensions judged by a model.
    const fails = [];
    for (const r of registry) {
      let differ = 0; const same = [];
      const palDiff = dist(P.bg, r.palette_hex?.bg) > 60 || dist(P.accent, r.palette_hex?.accent) > 60;
      palDiff ? differ++ : same.push('palette');
      const tf = JSON.stringify(r.typefaces).toLowerCase();
      (!tf.includes((b.typefaces?.display || '').toLowerCase()) && !tf.includes((b.typefaces?.body || '').toLowerCase())) ? differ++ : same.push('typefaces');
      const judge = await ask({
        label: `uniqueness vs ${r.site}`, json: true, maxTokens: 1200, prefer: 'groq',
        system: 'You compare two website design concepts dimension by dimension. Answer with JSON only.',
        user: `For each dimension say "same" if the two concepts share the same distinctive core idea (same concept, even if worded differently), else "different".
Judge the distinctive idea, not generic traits that almost every website shares (a sticky header, a contact band at the end, fade-in on scroll, a dark background): those alone do not make two concepts the same.
Every site is built with the same toolkit (react-three-fiber for 3D, GSAP + ScrollTrigger and Lenis for motion), so naming the same library never makes a dimension "same": compare what the visitor actually sees and does.
A (new): ${JSON.stringify({ hero: b.hero, three_d: b.three_d, interaction: b.interaction, layout: b.layout, motion: b.motion, navigation: b.navigation, close: b.close })}
B (existing ${r.site}): ${JSON.stringify({ hero: r.hero, three_d: r.three_d, interaction: r.interaction, layout: r.layout, motion: r.motion, navigation: r.navigation, close: r.close })}
Return {"hero": "same|different", "three_d": "...", "interaction": "...", "layout": "...", "motion": "...", "navigation": "...", "close": "..."}`,
      });
      let v = {}; try { v = jsonOf(judge.text); } catch { v = {}; }
      for (const d of DIMS.slice(2)) (v[d] === 'different') ? differ++ : same.push(d);
      if (differ < 7) {
        // Tell the model exactly what the existing site used for each clashing dimension, so it can move away from it.
        const used = same.map(d => d === 'palette' ? `palette (theirs: bg ${r.palette_hex?.bg}, accent ${r.palette_hex?.accent}; yours must move the bg or the accent clearly away, e.g. a different hue family or light vs dark)`
          : d === 'typefaces' ? `typefaces (theirs: ${JSON.stringify(r.typefaces)})` : `${d} (theirs: ${JSON.stringify(r[d]).slice(0, 220)})`);
        fails.push(`vs ${r.site}: only ${differ}/9 different. Too close on: ${used.join('; ')}`);
      }
      b.uniqueness = [...(b.uniqueness || []), { vs: r.site, different: differ, same }];
    }
    if (fails.length) errs.push(`Not unique enough: ${fails.join('; ')}. Change those dimensions.`);
    if (!errs.length) { b.palette = P; b.model = model; b.rounds = round; return b; }
    feedback = `Your previous brief was rejected: ${errs.join(' ')} Fix these problems.`;
    console.log('  brief rejected:', errs.join(' | '));
  }
  throw new Error('Could not produce a valid, unique design brief in 5 rounds: ' + feedback);
}

// ---------- Step 2: design-layer files ----------
const COMMON = `Rules for every file:
- Next.js 15 App Router + React 19 + TypeScript strict. No "any", no unused variables or imports, no @ts-ignore, no eslint-disable.
- Allowed imports ONLY: react, next/link, next/navigation, three, @react-three/fiber, @react-three/drei, gsap, gsap/ScrollTrigger, lenis,
  '@/lib/site' (types Site, Img, Block; helpers), '@/components/Img' ({ Img } renders a business photo, props { img, className?, eager?, sizes? }),
  '@/components/SceneLazy' ({ SceneLazy } client-only mount of the 3D scene).
- NOT installed, never import: framer-motion, motion, styled-components, tailwind, clsx, any icon library. Lenis options: new Lenis({ lerp: 0.1, smoothWheel: true }) (there is no "smooth" option). MeshStandardMaterial has no "transmission" (that is MeshPhysicalMaterial).
- theme.css is plain CSS: no SCSS nesting with &, no // comments, no @apply, no Tailwind directives.
- Never invent business facts, numbers, awards, testimonials or claims. Text may only come from the props/site data, plus short UI labels ("Menu", "Close", "Scroll").
- No external URLs, images, models or textures. Only the business photos passed in props.
- Accessible: visible focus states, buttons and links >= 44px tap height on touch, meaningful aria-labels, respects prefers-reduced-motion.
- Mobile-first: no horizontal overflow at 320px wide; use clamp() and flexible grids; long words wrap.
- Never use position: fixed at the bottom of the screen (bottom-left/right are reserved for the GKB badge and chat).
- Use plain CSS class names (BEM-like, prefixed with the component name); all styling goes in theme.css, not inline style objects (CSS variables via style are fine).
Return ONLY the complete file in one \`\`\`tsx (or \`\`\`css) code block.`;

const FILES = [
  { file: 'Nav.tsx', contract: `export function Nav({ site, items }: { site: Site; items: { href: string; label: string }[] }): server or client component ('use client' only if it needs state).
Must render a <nav aria-label="Main"> containing a next/link <Link> to EVERY item (all pages must be reachable). On small screens a menu button (aria-expanded) toggles the list. Brand: site.business.name linking to "/" (the logo image is shown elsewhere; do not add it here). May be sticky at the top. Implements the brief's navigation treatment.` },
  { file: 'Hero.tsx', contract: `export function Hero({ site, images }: { site: Site; images: Img[] }) - home page first screen (server component).
Must render exactly one <h1> containing site.business.name. Must render <SceneLazy /> inside an element with class "hero__scene" that has an explicit height on every screen size (the 3D must be visible on phones too). May show site.business.tagline and some of images (use <Img img={...} eager />). Implements the brief's hero concept.` },
  { file: 'Scene.tsx', contract: `'use client'; export function Scene(): the 3D scene with @react-three/fiber <Canvas> (dpr={[1, 2]}, gl={{ antialias: true, powerPreference: 'low-power' }}) and @react-three/drei helpers if useful.
Primitive/procedural geometry and lights only, under ~40 meshes (use instancing for repeats).
TypeScript patterns that compile with our exact versions (three 0.170, @react-three/fiber 9, drei 10): refs are useRef<THREE.Mesh>(null) / useRef<THREE.Group>(null) / useRef<THREE.InstancedMesh>(null) with "import * as THREE from 'three'"; always check ref.current before use; useFrame((state, delta) => ...); instancing via <instancedMesh ref={ref} args={[undefined, undefined, count]}> with setMatrixAt in useEffect; never read refs during render. A compiling reference is included below: build your own scene but follow its typing patterns exactly. Animate with useFrame; when prefers-reduced-motion is set, keep it still. Use the palette colours as literal hex values. Must render without errors and look intentional at any aspect ratio. Implements the brief's 3D concept.` },
  { file: 'Section.tsx', contract: `export function Section({ index, heading, children }: { index: number; heading?: string; children: ReactNode }) (import type { ReactNode } from 'react').
Wraps one content section of any page. If heading is given render it as <h2>. Always render children (the business's text blocks and galleries) fully; never truncate or hide them. May vary the layout by index (e.g. alternating) per the brief's layout grammar. Add data-reveal to elements that Motion should animate.` },
  { file: 'Gallery.tsx', contract: `export function Gallery({ images }: { images: Img[] }): renders EVERY image in the array with <Img img={...} /> - never slice, never filter, never hide. All images must be in the DOM and visible on screen when scrolled to (no display:none, no zero size, no off-canvas carousels hiding images). Layout per the brief (grid, masonry, editorial). May be a client component with the brief's signature interaction (e.g. hover reveal, lightbox) as long as every image stays visible in the page flow.` },
  { file: 'Close.tsx', contract: `export function Close({ site, children }: { site: Site; children: ReactNode }): the page-ending contact band, rendered in a <footer>.
Must render {children} in full (it contains the enquiry form, the business's contact facts and footer text). May add a heading using site.business.name. Implements the brief's close pattern.` },
  { file: 'Motion.tsx', contract: `'use client'; export function Motion(): sets up smooth scrolling with lenis and GSAP + ScrollTrigger animations for elements with [data-reveal] (and any data- hooks you used). Return null.
Use gsap.fromTo with scrollTrigger { once: true } so content is visible when animation ends; never leave content hidden. If prefers-reduced-motion: reduce, do nothing. Clean up (ScrollTrigger.killAll / lenis.destroy) in the effect cleanup. Register the plugin inside the effect.` },
];

const THEME = `theme.css: the complete stylesheet for the site.
- Start with @import of the two Google Fonts (https://fonts.googleapis.com/css2?family=...&display=swap).
- :root must define exactly these variables: --bg --surface --fg --muted --accent --accent-contrast (palette), --radius, --font-display, --font-body.
- Global: box-sizing, html/body margin 0, body overflow-x: clip, background var(--bg), color var(--fg), font var(--font-body); img max-width 100% height auto; a colours; h1-h4 with --font-display and overflow-wrap: anywhere; :focus-visible outline.
- Style every class used by the components below, plus these fixed-scaffold classes: .site-main, .page-head (sub-page title), .footer-blocks, .contact-facts, .contact-facts__logo (max-height 72px), .contact-facts__name, .contact-facts__social (links in a row), .thanks, and plain p, ul, li, blockquote, h3, h4 inside sections.
- Responsive breakpoints for 320-1920px; no horizontal overflow anywhere.`;

const PLACEHOLDER = {};
async function writeOne(dir, site, brief, f, note = '') {
  const sum = `Business: ${site.business.name}. Pages: ${site.pages.map(p => p.label).join(', ')}. ${site.images.length} business photos.`;
  PLACEHOLDER[f.file] ||= fs.readFileSync(`${dir}/src/design/${f.file}`, 'utf8');
  const skeleton = f.file === 'Scene.tsx'
    ? `\n\nCompiling reference for typings (do not copy its look):\n\`\`\`tsx\n${fs.readFileSync('build/skeletons/Scene.tsx', 'utf8')}\`\`\``
    : '';
  const { text, model } = await ask({
    label: f.file + (note ? ' (rewrite)' : ''), maxTokens: 8000,
    system: 'You are a senior front-end engineer who builds award-winning, accessible websites. You write complete, compiling files.',
    user: `Write src/design/${f.file} for this site.\n\nDesign brief:\n${JSON.stringify(brief, null, 1)}\n\n${sum}\n\nContract:\n${f.contract}\n\n${COMMON}${note}\n\nPlaceholder version (same interface; replace its look entirely):\n\`\`\`tsx\n${PLACEHOLDER[f.file]}\`\`\`${skeleton}`,
  });
  fs.writeFileSync(`${dir}/src/design/${f.file}`, code(text));
  return model;
}

/** Fresh rewrite of a file that keeps failing to compile: simpler, same contract. */
export async function regenerate(dir, site, brief, file, errors) {
  const f = FILES.find(x => x.file === file);
  if (!f) return fixFile(dir, file, errors, brief);
  return writeOne(dir, site, brief, f, `\n\nIMPORTANT: earlier versions of this file failed to compile/lint with:\n${errors.slice(0, 3000)}\nWrite a SIMPLER version that certainly compiles: fewer features, explicit types, no clever generics. Keep the design intent.`);
}

export async function writeDesign(dir, site, brief) {
  const briefText = JSON.stringify(brief, null, 1);
  const made = {};
  for (const f of FILES) made[f.file] = await writeOne(dir, site, brief, f);
  const comps = FILES.map(f => `/* ${f.file} */\n${fs.readFileSync(`${dir}/src/design/${f.file}`, 'utf8')}`).join('\n');
  const { text, model } = await ask({
    label: 'theme.css', maxTokens: 10000,
    system: 'You are a senior front-end engineer and typographer. You write complete, polished CSS.',
    user: `Write src/design/theme.css.\n\nDesign brief:\n${briefText}\n\n${THEME}\n\n${COMMON}\n\nThe components to style:\n${comps.slice(0, 24000)}`,
  });
  fs.writeFileSync(`${dir}/src/design/theme.css`, code(text));
  made['theme.css'] = model;
  fs.writeFileSync(`${dir}/src/design/design.json`, JSON.stringify({ ...brief, files_by_model: made }, null, 1));
  return made;
}

/** Fix one design file given the errors that point at it. */
export async function fixFile(dir, file, errors, brief) {
  const path = `${dir}/src/design/${file}`;
  const cur = fs.readFileSync(path, 'utf8');
  const contract = FILES.find(f => f.file === file)?.contract || THEME;
  const { text, model } = await ask({
    label: `fix ${file}`, maxTokens: 9000,
    system: 'You are a senior front-end engineer. You fix files so they compile, lint cleanly and meet the contract, changing as little of the design as possible.',
    user: `Fix src/design/${file}. Problems found by the build/verification:\n${errors.slice(0, 6000)}\n\nContract:\n${contract}\n\n${COMMON}\n\nDesign brief (keep the design):\n${JSON.stringify(brief).slice(0, 3000)}\n\nCurrent file:\n\`\`\`\n${cur}\`\`\``,
  });
  fs.writeFileSync(path, code(text));
  return model;
}

export const DESIGN_FILES = [...FILES.map(f => f.file), 'theme.css'];
