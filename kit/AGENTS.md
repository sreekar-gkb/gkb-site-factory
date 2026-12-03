# AGENTS.md: how this site is built

A static Astro site for one interior design business, rebuilt from the business's own website by the
GKB Labs site factory. **Content lives in one file, design in another. Components are prebuilt; a site is a
combination of them.** Every page of the business's site has a page here, at the same path, and no others.

## The two input files
| File | What it holds | Rules |
|---|---|---|
| `src/content/site.json` | The business's own text, photos and contact details, section by section; their page list and menu | Only their own words and photos (copied by `pipeline/lib/map.mjs`, never written by a model). Shape: `SiteSchema` in `src/lib/schema.ts`. Every section except `hero`, `services`, `images` is optional |
| `src/design/spec.json` | Palette (12 colours), fonts, **mode**, **style tokens**, **recipe** (which variant of each section), **params** (parameters per slot and for motion), motion, banner photos | Shape: `SpecSchema`. Options are described in plain words in `src/design/catalog.json`; `LIBRARY.md` lists them all with what is still unused |

The build stops with a readable message (`site.json is invalid: services.items.0.title: Required`, or
`pages: /faq is a "faq" page, but site.json has no content for it`) if either file is wrong.

## Pages: exactly the pages of their site
`site.pages` lists every page of their site (from the harvest, error pages left out) in their order:
`{ path, from, label, kind, ref?, more? }`. `src/pages/[...route].astro` builds one page per entry at `path` (their
own path, CMS folders like `/default/pages/` dropped) and nothing else: no stub or redirect pages.

| kind | Template (`src/views/`) | Content in site.json |
|---|---|---|
| `home` | `pages/index.astro` | hero, intro, services, highlights, featured, stats, process, testimonials, clients, video |
| `about` `services` `process` `gallery` `clients` `team` `news` `careers` `products` `blog` `contact` | `About` `Services` `Process` `Gallery` `Clients` `Team` `News` `Careers` `Products` `Blog` `Contact` | the section of the same name (`aboutPage` for about) |
| `service` (ref = slug) | `Service` | one of `servicePages` |
| `gallery` with ref `"2"` or `"0,3"` | `Gallery` | those groups of `gallery` (their own page per category); without ref: every group |
| `page`, `faq` (ref = id) | `Extra` | one of `extraPages`: their headings, text, lists, photos and captioned tiles in their order; `faq` question/answer pairs as an accordion (native `<details>`); `form: true` adds the demo form |

`more` (an `extraPages` id) shows their text and photos on that page that the template does not, below it.
A section whose page their site does not have (e.g. an about text that only lives on their home page) is shown on
the home page with the same template (`embedded`), so nothing is lost. Older content files without `pages` get one
page per section at the kit's own paths (`src/lib/site.ts` `defaultPages`).

**Navigation mirrors their menu** (`site.menu`: their labels, dropdowns, order; a dropdown parent without a page of
its own is a label). Without a stored menu: their pages in their order, service and gallery pages under their parent.
Links between pages use `route(kind)` / `links.*` from `src/lib/site.ts`: a page they do not have is never linked.

## Design system (what makes each site different)
- **Their own fonts and theme**: `spec.fonts` are the business's own heading and body fonts (the closest free Google
  font when theirs is not free, e.g. Carlito for Calibri), self-hosted, only the weights used; `spec.mode` follows
  their site (light when most of their grounds are light). Set by `pipeline/spec-ai.mjs` (`pipeline/lib/brand-theme.mjs`);
  `pipeline/retheme.mjs` applies it to a site built before.
- **Mode** `dark | light`: the main ground. Sections alternate tones (`t-base`, `t-alt`); `t-dark`, `t-light`, `t-accent` are fixed. Inside any tone use only `--bg --surface --raised --ink --muted --accent-text --line` (+ `--accent --accent-ink`).
- **Style tokens** (data-* on `<html>`, `src/styles/global.css`): `shape` (rect/soft/arch/angled/pill, class `.shape`), `cards` (solid/outline/lifted/glass, class `.card`), `buttons` (square/soft/pill), `heads` (normal/caps/italic), `eyebrow` (line/dot/index), `texture` (none/grain).
- **Recipe**: one variant per slot. Home sections are `src/sections/<Slot><Variant>.astro`; the call to action
  (`Cta*`), inner-page banner (`PageHero*`) and footer (`Footer*`) are in the same folder and appear on every page.

| Slot | Variants (see `src/design/catalog.json` and `LIBRARY.md`) |
|---|---|
| hero | fullbleed, split, editorial, arch, mosaic, stack, panorama, frame, columns |
| about | badge, stack, statement, quote, panel, columns, layers |
| services | cards, list, rail, bento, accordion, stack, index, tiles |
| highlights | icons, cards, statement, split, tiles, ribbon, photo |
| projects | grid, mosaic, masonry, rail, collage, columns, feature, wall |
| stats | band, inline, cards, split, ticker, rings |
| process | rail, steps, zigzag, cards, accordion, ladder |
| reviews | carousel, spotlight, grid, marquee, split, featured |
| logos | wall, marquee, grid, rows, band, cards |
| cta | band, split, accent, card, minimal, photo, columns |
| pageHero | photo, split, type, centered, framed, mosaic, minimal |
| footer | columns, wordmark, centered, split, stacked, panel |

- **Parameters** (`spec.params.<slot>`): each variant honours some of `flip` (columns swap sides, strips run the other
  way), `ratio` (auto/tall/square/wide photo frames), `orn` (none/line/grid/ring drawn behind the section), `align`
  (start/center), `plane` (flat/layered: an offset accent plane and shadow behind photos and cards). One variant gives
  many visibly different layouts. `src/lib/recipe.ts` `P(slot)` writes them as `data-*` on the section root; global.css
  ("section parameters") styles the hook classes `.p-flip`, `.p-ratio`, `.p-text`, `.p-plane` and `<Orn />`.
- **Motion** (`spec.motion`): calm, editorial, lively, drift, crisp, cinematic (`lib/motion.ts` presets), with
  `params.motion` `reveal` (rise/fade/scale/slide) and `pace` (even/brisk).
- **Content fit**: each variant has `min` content and a `fallback` in catalog.json (`recipe.ts` `count`/`fit`; the
  same rules in `pipeline/lib/layouts.mjs` for the design step), e.g. a rail with 3 services shows as cards.
- **A built site carries only its own variants**: `pipeline/build.mjs` keeps in `src/sections/` just each slot's chosen
  variant and its fallbacks (Astro would otherwise bundle every variant's styles into every page). To try another
  variant in a built site, copy its file back from the kit.
- **No reuse**: the design step never gives a new site a layout (variant + parameters) an earlier site has in the same
  slot (`registry/kit-sites.json` `layout`).

## Libraries (pinned; loaded only where used)
| Library | Used for |
|---|---|
| Astro 5.18.2 | static site, page transitions (ClientRouter) |
| GSAP 3.13 (ScrollTrigger; SplitText, Flip, DrawSVG available) | parallax, line drawing, counters (lazy, via `lib/motion.ts`) |
| Lenis 1.3.11 | smooth scrolling |
| Embla Carousel 8.6 | draggable rails (`[data-rail]`), imported only on pages with a rail |
| PhotoSwipe 5.4.4 | zoomable, swipeable lightbox, imported on the first photo click |
| lucide-static 1.72 | 2,300+ line icons inlined at build (`<Icon name="sofa" />`), zero runtime |
| three 0.180 | optional WebGL scenes (`src/scenes`), not used by any variant |

## Motion and micro-interactions (data attributes)
`data-reveal` (fade+rise), `data-reveal="stagger"`, `="clip"` (photo uncovered), `="words"` (heading words rise),
`data-parallax`, `data-draw="x|y"`, `data-count`, `data-depth` (hero photo on a CSS 3D layer; every hero has one),
`data-tilt`, `data-magnetic` (buttons drift to the pointer), `data-glow` (card glow under the pointer), `data-rail`,
`data-preview`, `data-carousel`, `data-tabs`, `data-filter`, `data-lightbox`. Components: `Badge.astro` (rotating
circular text), `SectionHead.astro`, `Orn.astro`.

## Where things live
```
src/lib/schema.ts        shapes of site.json and spec.json (read this first)
src/lib/site.ts          loads + validates both files; pages, route(kind), links, navLinks, label(), serviceHref(), img(id), tel, wa, email
src/lib/recipe.ts        which variant each slot shows (content fit), params(slot)/P(slot), photoPool(), lastSpan()
src/design/catalog.json  every token, variant, parameter and motion preset in plain words (the design step reads it)
src/sections/            every section variant: <Slot><Variant>.astro (the design library)
src/views/               page templates (About, Gallery, Extra = any other page and FAQ, ...)
src/pages/               index.astro (home), [...route].astro (every other page), 404, llms.txt, gkb-chat.json
src/layouts/Base.astro   shell: head (noindex, inlined fonts, JSON-LD), tones, tokens and motion on <html>, GKB strip + nav, footer, GKB elements
src/components/          Img, PhotoLink, PageHero/Footer/Consult (variant dispatch), Nav, ServiceCards, Testimonials, Icon, Badge, Orn, SectionHead, Video, DemoForm, MobileBar
src/lib/motion.ts, ui.ts motion and interactions (above)
src/gkb/                 mandatory GKB Labs elements: pinned strip with a link to their real site, watermark, credit band, demo chat
public/_headers          Cloudflare headers: X-Robots-Tag noindex, caching
LIBRARY.md               every variant and parameter, which site uses which layout, capacity left (generated)
```

## Rules
- Never invent text, reviews, numbers or photos. If the business does not have it, leave the section out.
  Never drop one of their photos (a grid widens its last item with `lastSpan` instead).
- Every page stays `noindex`; the GKB strip, watermark, credit band and chat stay on every page.
- No gradient text; no decorative 01/02 numbering; hover lift 2px; photo zoom 1.03; reveals through `data-reveal`.
- Animate only transform/opacity; no backdrop-filter on pinned bars, no permanent will-change on photo lists, no masks
  over moving content; no WebGL in variants. The verifier times scrolling and fails a site with slow frames.
- A new variant: add `src/sections/<Slot><Name>.astro` (theme variables only; root `{...P('<slot>')}`, `<Orn />` first
  if it lists `orn`; every parameter it lists must change it visibly), describe it in `catalog.json` (`d`, `params`,
  `min`, `fallback`), run `node pipeline/library.mjs`. `schema.ts`, `recipe.ts`, the pages and the design step read the
  catalog, so nothing else needs listing.
