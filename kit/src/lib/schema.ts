// The two input files of every site:
//   src/content/site.json -> SiteSchema (the business's own text, photos and contact details, by section)
//   src/design/spec.json  -> SpecSchema (colours, fonts, motion)
// Sections mirror the business's original site. Optional sections can be left out and their page or
// block is simply not built. The build fails with a readable message if a file breaks these rules.
import { z } from 'astro/zod';

const id = z.string().regex(/^(m\d{3}|logo)$/, 'photo ids look like m001');
const t = z.string().min(1);
const icon = z.enum(['home', 'kitchen', 'bed', 'certificate', 'palette', 'factory', 'shield', 'office', 'light', 'tools', 'ruler', 'star']);

export const SiteSchema = z.object({
  business: z.object({
    name: t, description: z.string().default(''), website: z.string().url(), city: z.string().default('Hyderabad'),
    phones: z.array(z.string()).default([]), emails: z.array(z.string()).default([]), whatsapp: z.string().default(''),
    address: z.string().default(''), hours: z.string().default(''), socials: z.record(z.string(), z.string().url()).default({}),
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
  video: z.object({ title: t, youtube: z.string().regex(/^[A-Za-z0-9_-]{11}$/, 'YouTube video id') }).optional(),
  contact: z.object({ heading: t, intro: z.string().default('') }).optional(),
  // Page names the business itself uses, e.g. { "gallery": "Portfolio" }.
  labels: z.record(z.string(), t).default({}),
  footer: z.object({ about: z.string().default(''), services: z.array(t).default([]) }).default({}),
  images: z.array(z.object({ id, src: z.string(), w: z.number(), h: z.number(), alt: z.string() })).min(1),
});

const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
export const SpecSchema = z.object({
  palette: z.object({
    bg: hex, surface: hex, raised: hex, ink: hex, muted: hex, accent: hex, accentInk: hex, accentText: hex,
    paper: hex, paperInk: hex, paperMuted: hex, paperAccent: hex,
  }),
  fonts: z.object({ display: t, body: t, css: t, weight: z.number().int().min(300).max(800).default(500) }),
  motion: z.enum(['calm', 'editorial', 'lively']).default('calm'),
  radius: z.enum(['sharp', 'soft', 'round']).default('sharp'),
  pageImages: z.record(z.string(), id).default({}),
  // Home page layout: 'showcase' = full-screen photo hero, centred (luxury residential);
  // 'practice' = split hero with key facts, client marquee, process timeline (established firms, commercial work).
  home: z.enum(['showcase', 'practice']).default('showcase'),
});

export type Site = z.infer<typeof SiteSchema>;
export type Spec = z.infer<typeof SpecSchema>;
