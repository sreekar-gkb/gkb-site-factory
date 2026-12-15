// The two input files of every site:
//   src/content/site.json -> SiteSchema (the business's own text, photos and contact details, by section)
//   src/design/spec.json  -> SpecSchema (colours, fonts, motion)
// Sections mirror the business's original site. Optional sections can be left out and their page or
// block is simply not built. The build fails with a readable message if a file breaks these rules.
import { z } from 'astro/zod';
import CAT from '../design/catalog.json';

const id = z.string().regex(/^(m\d{3}|logo)$/, 'photo ids look like m001');
const t = z.string().min(1);
// Any Lucide icon name (node_modules/lucide-static/icons) or a kit alias (components/Icon.astro); unknown names show a neutral icon.
const icon = z.string().regex(/^[a-z0-9-]+$/);

export const SiteSchema = z.object({
  business: z.object({
    name: t, description: z.string().default(''), website: z.string().url(), city: z.string().default(''),
    phones: z.array(z.string()).default([]), emails: z.array(z.string()).default([]), whatsapp: z.string().default(''),
    address: z.string().default(''), hours: z.string().default(''),
    // Their own Google Maps embed URL (harvested); else the map searches their name and address.
    map: z.string().regex(/^(https:\/\/(www\.|maps\.)?google\.[a-z.]+\/maps\S*)?$/, 'a Google Maps embed URL').default(''),
    // Coordinates of their address (pipeline/build.mjs looks them up once, OpenStreetMap): the map's pin when there
    // is no embed of their own (Rainbow's address alone gave Google nothing to pin).
    geo: z.object({ lat: z.number(), lng: z.number() }).optional(), cityOnly: z.boolean().optional(), socials: z.record(z.string(), z.string().url()).default({}),
  }).passthrough(),
  logo: z.string().nullable().default(null),
  hero: z.object({ heading: t, sub: z.string().default(''), image: id, ctas: z.array(t).max(2).default([]) }),
  intro: z.object({ eyebrow: z.string().default('About'), heading: t, paragraphs: z.array(t).min(1), image: id, link: z.string().default('') }).optional(),
  services: z.object({ heading: t, items: z.array(z.object({ title: t, text: z.string().default(''), image: id.optional(), icon: icon.optional() })).min(1) }),
  highlights: z.object({ heading: t, items: z.array(z.object({ title: t, text: z.string().default(''), icon: icon.optional() })).min(1) }).optional(),
  featured: z.object({ heading: t, images: z.array(id).min(3) }).optional(),
  stats: z.object({ image: id.optional(), items: z.array(z.object({ value: t, label: t })).min(1) }).optional(),
  testimonials: z.object({ heading: t, intro: z.string().default(''), items: z.array(z.object({ quote: t, name: t, role: z.string().default('') })).min(1) }).optional(),
  aboutPage: z.object({
    heading: t, intro: z.array(t).min(1), sections: z.array(z.object({ heading: t, paragraphs: z.array(t) })).default([]),
    images: z.array(id).default([]), closing: z.object({ heading: t, paragraphs: z.array(t) }).optional(),
  }).optional(),
  products: z.object({ heading: t, intro: z.array(t).default([]), groups: z.array(z.object({ title: t, paragraphs: z.array(t), images: z.array(id) })).min(1) }).optional(),
  serviceDetails: z.object({ intro: z.array(t).default([]), tabs: z.array(z.object({ title: t, paragraphs: z.array(t).min(1), image: id.optional() })).min(1) }).optional(),
  careers: z.object({ sections: z.array(z.object({ heading: t, paragraphs: z.array(t), list: z.array(t).default([]) })).min(1) }).optional(),
  gallery: z.object({ groups: z.array(z.object({ title: t, images: z.array(id).min(1) })).min(1) }).optional(),
  blog: z.object({ intro: z.array(t).default([]), posts: z.array(z.object({ title: t, text: t, image: id.optional() })).min(1) }).optional(),
  // One page per service at /services/<slug>, each with the business's own text and photos.
  servicePages: z.array(z.object({ slug: z.string().regex(/^[a-z0-9-]+$/), title: t, paragraphs: z.array(t).default([]), list: z.array(t).default([]), images: z.array(id).default([]) })).min(1).optional(),
  // How the business works, step by step (their "Our Process" page).
  process: z.object({ heading: t, intro: z.string().default(''), steps: z.array(z.object({ title: t, text: t })).min(2) }).optional(),
  // Who they have worked for: names as published, plus client logos if their site shows them.
  clients: z.object({ heading: t, intro: z.string().default(''), names: z.array(t).default([]), logos: z.array(id).default([]) }).refine(c => c.names.length || c.logos.length, 'clients needs names or logos').optional(),
  team: z.object({ heading: t, members: z.array(z.object({ name: t, role: z.string().default(''), paragraphs: z.array(t).min(1), image: id.optional() })).min(1) }).optional(),
  news: z.object({ heading: t, items: z.array(z.object({ title: t, image: id })).min(1) }).optional(),
  // Their own YouTube video (id from the embed URL), shown as a click-to-play still.
  video: z.object({ title: t, youtube: z.string().regex(/^[A-Za-z0-9_-]{11}$/, 'YouTube video id'), still: z.enum(['maxresdefault', 'sddefault', 'hqdefault']).optional() }).optional(),
  contact: z.object({ heading: t, intro: z.string().default('') }).optional(),
  // Their other pages, rebuilt from their own blocks (pipeline/lib/map.mjs pagePlan): headings, text, lists and
  // photos in their order; an FAQ page also has question/answer pairs (shown as an accordion).
  extraPages: z.array(z.object({
    id: z.string().regex(/^[a-z0-9-]+$/), title: t, image: id.optional(), intro: z.array(t).default([]),
    sections: z.array(z.object({ heading: z.string().default(''), paragraphs: z.array(t).default([]), list: z.array(t).default([]), images: z.array(id).default([]),
      tiles: z.array(z.object({ image: id, title: t })).default([]) })).default([]),
    faq: z.array(z.object({ q: t, a: z.array(t).min(1) })).default([]),
    // Their page asks visitors to send something (resume, registration): the demo form is shown on it.
    form: z.boolean().default(false),
  })).optional(),
  // Every page of their site, one concept page each (same path), in the order of their site. kind = which kit
  // page template shows it; ref = which service page / gallery group / extra page. Empty in older content files:
  // the kit then builds one page per section it has (src/lib/site.ts defaultPages).
  pages: z.array(z.object({
    path: z.string().regex(/^\/[a-z0-9/_-]*$/), from: z.string().default(''), label: t,
    kind: z.enum(['home', 'about', 'services', 'service', 'process', 'gallery', 'clients', 'team', 'news', 'careers', 'products', 'blog', 'contact', 'faq', 'page']),
    ref: z.string().optional(),
    // Their text and photos on this page that the template above does not show: an extra page shown below it.
    more: z.string().optional(),
  })).default([]),
  // Their main menu as on their site: labels in their words, pointing at concept pages (by path).
  menu: z.array(z.object({ label: t, path: z.string().nullable().default(null), children: z.array(z.object({ label: t, path: z.string() })).default([]) })).default([]),
  // Page names the business itself uses, e.g. { "gallery": "Portfolio" }.
  labels: z.record(z.string(), t).default({}),
  footer: z.object({ about: z.string().default(''), services: z.array(t).default([]) }).default({}),
  images: z.array(z.object({ id, src: z.string(), w: z.number(), h: z.number(), alt: z.string() })).min(1),
});

const R = CAT.recipe as Record<string, Record<string, unknown>>;
const SLOTS = Object.keys(R);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
export const SpecSchema = z.object({
  palette: z.object({
    bg: hex, surface: hex, raised: hex, ink: hex, muted: hex, accent: hex, accentInk: hex, accentText: hex,
    paper: hex, paperInk: hex, paperMuted: hex, paperAccent: hex,
  }),
  // preload: the self-hosted heading font file(s) (pipeline/build.mjs), requested before anything else.
  fonts: z.object({ display: t, body: t, css: t, weight: z.number().int().min(300).max(800).default(500), preload: z.array(z.string()).default([]) }),
  motion: z.enum(Object.keys(CAT.motion.presets) as [string, ...string[]]).default('calm'),
  radius: z.enum(['sharp', 'soft', 'round']).default('sharp'),
  pageImages: z.record(z.string(), id).default({}),
  // Legacy preset; a recipe (below) overrides it slot by slot. src/design/catalog.json describes every option.
  home: z.enum(['showcase', 'practice']).default('showcase'),
  // Site mode: the main ground is dark (light bands between) or light (dark bands between).
  mode: z.enum(['dark', 'light']).default('dark'),
  // Style tokens (global.css): each site combines them differently.
  shape: z.enum(['rect', 'soft', 'arch', 'angled', 'pill']).default('soft'),
  cards: z.enum(['solid', 'outline', 'lifted', 'glass']).default('solid'),
  buttons: z.enum(['square', 'soft', 'pill']).default('soft'),
  heads: z.enum(['normal', 'caps', 'italic']).default('normal'),
  eyebrow: z.enum(['none', 'line', 'dot', 'index']).default('none'),
  texture: z.enum(['none', 'grain']).default('none'),
  // Section rhythm on the home page: a contrasting band right after the hero, or one section later.
  rhythm: z.enum(['band-first', 'ground-first']).default('band-first'),
  // Measured by pipeline/build.mjs: a 'light' logo vanishes on light grounds, a 'dark' one on dark grounds.
  logoTone: z.enum(['light', 'dark', 'mixed', 'plate']).default('mixed'),
  // A logo on its own opaque background (corners one colour): shown as a badge on that colour (pipeline/build.mjs).
  logoPlate: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  // Which variant of each section the site uses (src/sections/<Type><Variant>.astro); options per slot in catalog.json.
  recipe: z.object(Object.fromEntries(SLOTS.map(s => [s, z.enum(Object.keys(R[s]) as [string, ...string[]]).optional()]))).superRefine((r, ctx) => {
    for (const k of Object.keys(r)) if (!SLOTS.includes(k)) ctx.addIssue({ code: 'custom', path: [k], message: `unknown recipe slot "${k}" (slots: ${SLOTS.join(', ')})` });
  }).default({}),
  // Parameters per slot ({ hero: { flip: 'yes', ratio: 'tall' } }) and for motion ({ motion: { reveal: 'fade' } }).
  // A parameter the chosen variant does not list in catalog.json is ignored; an unknown slot errors at build.
  params: z.record(z.string(), z.record(z.string(), z.string())).default({}).superRefine((p, ctx) => {
    for (const [slot, vals] of Object.entries(p)) {
      if (slot !== 'motion' && !SLOTS.includes(slot)) { ctx.addIssue({ code: 'custom', path: [slot], message: `unknown params slot "${slot}" (slots: ${SLOTS.join(', ')}, motion)` }); continue; }
      for (const [k, v] of Object.entries(vals)) {
        const opts = slot === 'motion' ? (CAT.motion.params as Record<string, Record<string, string>>)[k] : (CAT.params as Record<string, Record<string, string>>)[k];
        if (!opts || !(v in opts)) ctx.addIssue({ code: 'custom', path: [slot, k], message: `unknown parameter value ${k}=${v}` });
      }
    }
  }),
});

export type Site = z.infer<typeof SiteSchema>;
export type Spec = z.infer<typeof SpecSchema>;
