# AGENTS.md: how this site is built

A static Astro site for one interior design business, rebuilt from the business's own website by the
GKB Labs site factory. **Content lives in one file, design in another. Components are prebuilt; a site is a
combination of them.**

## The two input files
| File | What it holds | Rules |
|---|---|---|
| `src/content/site.json` | The business's own text, photos and contact details, section by section, mirroring their original site | Only their own words and photos (copied by `pipeline/lib/map.mjs`, never written by a model). Shape: `SiteSchema` in `src/lib/schema.ts`. Every section except `hero`, `services`, `images` is optional: leave it out and its page or block is not built |
| `src/design/spec.json` | Palette (12 colours), fonts, **mode**, **style tokens**, **recipe** (which variant of each section), motion, banner photos | Shape: `SpecSchema`. Options are described in plain words in `src/design/catalog.json` |

The build stops with a readable message (`site.json is invalid: services.items.0.title: Required`) if either file is wrong.

## Design system (what makes each site different)
- **Mode** `dark | light`: the main ground. Sections alternate tones (`t-base`, `t-alt`); `t-dark`, `t-light`, `t-accent` are fixed. Inside any tone use only `--bg --surface --raised --ink --muted --accent-text --line` (+ `--accent --accent-ink`).
- **Style tokens** (data-* on `<html>`, `src/styles/global.css`): `shape` (rect/soft/arch/angled/pill, class `.shape`), `cards` (solid/outline/lifted/glass, class `.card`), `buttons` (square/soft/pill), `heads` (normal/caps/italic), `eyebrow` (line/dot/index), `texture` (none/grain).
- **Recipe**: one variant per section, `src/sections/<Type><Variant>.astro`:

| Slot | Variants |
|---|---|
| hero | Fullbleed, Split, Editorial, Arch, Mosaic |
| about | Badge, Stack, Statement |
| services | Cards, List, Rail, Bento |
| highlights | Icons, Cards, Statement |
| projects | Grid, Mosaic, Masonry, Rail |
| stats | Band, Inline |
| process | Rail, Steps |
| reviews | Carousel, Spotlight |
| logos | Wall, Marquee |
| cta | Band, Split, Accent (all pages, via `components/Consult.astro`) |
| pageHero | photo, split, type (all inner pages, via `components/PageHero.astro`) |
| footer | columns, wordmark |

`src/pages/index.astro` assembles the home page from the recipe; `src/lib/recipe.ts` resolves it (legacy `home: showcase|practice` presets fill any slot the recipe leaves out). Variants that need 4+ items fall back (rail/bento -> cards, rail/masonry -> grid).

## Pages (built only when their section exists)
| Route | Section in site.json |
|---|---|
| `/` | hero, intro, services, highlights, featured, stats, process, testimonials, clients, video |
| `/about` (+ `/team`, `/news` in a dropdown) | aboutPage, team, news |
| `/services`, `/services/<slug>` | services, servicePages (their text and photos per service) |
| `/process`, `/products`, `/careers`, `/gallery`, `/clients`, `/blog` | same name |
| `/contact` | contact + business: facts, demo form (stores nothing), map |
| `/llms.txt`, `/gkb-chat.json` | plain-text summary for AI assistants; answers for the demo chat |

Nav labels use the business's own words via `site.labels` (e.g. `{"gallery": "Portfolio"}`).

## Libraries (pinned; loaded only where used)
| Library | Used for |
|---|---|
| Astro 5.18.2 | static site, page transitions (ClientRouter) |
| GSAP 3.13 (ScrollTrigger; SplitText, Flip, DrawSVG available) | parallax, line drawing, counters |
| Lenis 1.3.11 | smooth scrolling |
| Embla Carousel 8.6 | draggable rails (`[data-rail]`), imported only on pages with a rail |
| PhotoSwipe 5.4.4 | zoomable, swipeable lightbox, imported on the first photo click |
| lucide-static 1.72 | 2,300+ line icons inlined at build (`<Icon name="sofa" />`), zero runtime |
| three 0.180 | optional WebGL scenes (`src/scenes`), not used by the default heroes |

## Motion and micro-interactions (data attributes)
`data-reveal` (fade+rise), `data-reveal="stagger"`, `="clip"` (photo uncovered), `="words"` (heading words rise),
`data-parallax`, `data-draw="x|y"`, `data-count`, `data-depth` (hero photo on a CSS 3D layer), `data-tilt`,
`data-magnetic` (buttons drift to the pointer), `data-glow` (card glow under the pointer), `data-rail`,
`data-preview`, `data-carousel`, `data-lightbox`. Components: `Badge.astro` (rotating circular text), `SectionHead.astro`.

## Where things live
```
src/lib/schema.ts        shapes of site.json and spec.json (read this first)
src/lib/site.ts          loads + validates both files; helpers: img(id), navLinks, label(), serviceHref(), tel, wa, email
src/lib/recipe.ts        which variant each slot uses; photoPool() for layered layouts
src/sections/            every section variant (the design library)
src/layouts/Base.astro   shell: head (noindex, inlined fonts, JSON-LD), tones and tokens on <html>, GKB strip + nav, footer, GKB elements
src/components/          Img, PhotoLink, PageHero, Nav, Footer, Consult, ServiceCards, Testimonials, Icon, Badge, SectionHead, Video, DemoForm, MobileBar
src/lib/motion.ts, ui.ts  motion and interactions (above)
src/gkb/                 mandatory GKB Labs elements: pinned strip with a link to their real site, watermark, credit band, demo chat
public/_headers          Cloudflare headers: X-Robots-Tag noindex, caching
```

## Rules
- Never invent text, reviews, numbers or photos. If the business does not have it, leave the section out.
- Every page stays `noindex`; the GKB strip, watermark, credit band and chat stay on every page.
- Animate only transform/opacity; no backdrop-filter on pinned bars, no permanent will-change on photo lists, no masks over
  moving content. The verifier times scrolling and fails a site with slow frames.
- A new variant: add `src/sections/<Type><Name>.astro` (theme variables only), list it in `schema.ts` (recipe enum),
  `catalog.json` (plain-words description), `lib/recipe.ts` and `pages/index.astro`.
