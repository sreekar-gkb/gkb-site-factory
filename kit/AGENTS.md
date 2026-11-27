# AGENTS.md: how this site is built

A static Astro site for one interior design business, rebuilt from the business's own website by the
GKB Labs site factory. **Content lives in one file, design in another. Components rarely need changing.**

## The two input files
| File | What it holds | Rules |
|---|---|---|
| `src/content/site.json` | The business's own text, photos and contact details, section by section, mirroring their original site | Only their own words and photos (copied by `pipeline/map-apply.mjs`, never written by a model). Shape: `SiteSchema` in `src/lib/schema.ts`. Every section except `hero`, `services`, `images` is optional: leave it out and its page or block is not built |
| `src/design/spec.json` | Palette (12 colours), fonts + heading weight, motion preset, corner radius, home layout, banner photo per page | Shape: `SpecSchema`. Colours used as text must pass WCAG AA on their ground (the verifier checks) |

The build stops with a readable message (`site.json is invalid: services.items.0.title: Required`) if either file is wrong.

## Pages (built only when their section exists)
| Route | Section in site.json | Notes |
|---|---|---|
| `/` | hero, intro, services, highlights, featured, stats, testimonials, process, clients | Layout from `spec.home`: `showcase` (`src/homes/Showcase.astro`, full-screen photo hero) or `practice` (`src/homes/Practice.astro`, split hero with facts, client marquee, services list with photo preview, process timeline) |
| `/about` | aboutPage | dropdown children `/team`, `/news` when those exist |
| `/services` | services (+ serviceDetails tabs) | photo cards; each links to `/services/<slug>` when `servicePages` exists |
| `/services/<slug>` | servicePages[] | their text, their photos of that work, sidebar of all services, prev/next |
| `/process` | process | vertical timeline, line draws on scroll |
| `/products`, `/careers`, `/gallery`, `/clients`, `/team`, `/news`, `/blog` | same name | |
| `/contact` | contact + business | facts, demo form (stores nothing), map |
| `/llms.txt` | everything | plain-text summary for AI assistants |

Nav labels use the business's own words via `site.labels` (e.g. `{"gallery": "Portfolio"}`).

## Where things live
```
src/lib/schema.ts        shapes of site.json and spec.json (read this first)
src/lib/site.ts          loads + validates both files; helpers: img(id), navLinks, label(), serviceHref(), tel, wa, email
src/layouts/Base.astro   every page's shell: head (noindex, inlined fonts, JSON-LD), GKB strip, nav, footer, GKB credit, watermark, phone bar
src/homes/               the two home layouts
src/pages/               one file per route (table above)
src/components/          Img (every photo: srcset, lazy), PhotoLink + Lightbox, PageHero, Nav, Footer, Consult, ServiceCards, Testimonials, DemoForm, MobileBar, Icon
src/lib/ui.ts [data-depth] the hero's 3D moment: their photo on a CSS 3D layer that leans toward the mouse + a light sweep (GPU only, no WebGL)
src/scenes/              optional WebGL scenes (plain three.js) for [data-scene]; loader.ts mounts them on mouse devices after idle. Not used by
                         the two home layouts: a full-screen WebGL hero cost 50-150 ms per frame while scrolling (measured 2026-11-27)
src/lib/motion.ts        scroll motion from data attributes: data-reveal / data-reveal="stagger" (one IntersectionObserver + CSS),
                         data-parallax, data-count, data-draw="x|y" (GSAP); Lenis smooth scroll
src/lib/ui.ts            menu, lightbox, tilt, carousel, tabs, gallery filter, service photo preview (data-preview), demo form, watermark hiding
src/styles/global.css    design system: dark ground + .on-paper / .on-surface bands, .eyebrow, .head, .btn, .link-arrow, .photo, .frame
src/gkb/                 mandatory GKB Labs elements: strip (pinned, links to their real site), watermark, credit band, demo chat
                         assistant (answers from site.json only, /gkb-chat.json). Never remove; restyle only through theme colours
public/_headers          Cloudflare headers: X-Robots-Tag noindex, caching
```

## Theme variables (use only these in styles)
`--bg --surface --raised --ink --muted --accent --accent-ink --accent-text` (dark ground),
`--paper --paper-ink --paper-muted --paper-accent` (light bands, class `.on-paper`),
`--font-display --font-body --display-weight --r --r-lg`. Never hard-code a colour.

## Commands
`npm run dev` (local), `npm run check` (types + schema), `npm run build` (static site in `dist/`).
Full checks: from the factory root, `node pipeline/verify.mjs` (every page, every photo and text block, links,
overflow, accessibility, speed, noindex, GKB elements).

## Rules
- Never invent text, reviews, numbers or photos. If the business does not have it, leave the section out.
- Every page stays `noindex` (meta + `X-Robots-Tag`); the GKB strip, watermark and credit band stay on every page.
- 3D only on the business's own photos, only on mouse devices, never blocking the first paint.
- Smooth first: animate only transform/opacity; no backdrop-filter on pinned bars, no permanent will-change on lists of photos,
  no masks over moving content. The verifier times every frame while scrolling and fails a site with slow frames.
