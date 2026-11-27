# Design registry: one fingerprint per redesigned site

**Rule (from the client, GKB Labs):** every interior-designer website we build must be unique. That means its own theme,
colours, typography, layers, 3D objects, animations and UI components, derived from that business's real website and
brand. No template reuse.

**Mandatory on every site (content fixed, styling adapted to each theme):**
1. Top strip: "Unofficial redesign concept by GKB Labs. Not the official <business> website."
2. Watermark badge, bottom-left: GKB Labs logo (white tile) + "Talk to our expert" → tel:+917595022726. Hides at the footer credit and wherever it would cover a control on phones.
3. Footer credit band: GKB Labs logo, "Website concept, design and build", "Talk to our expert" + **+91 75950 22726**.
Reference: `indesign-studio-concept/src/components/Watermark.tsx`; logo files `public/img/gkb-labs-logo*.png`.

**Gate before building a new site:** the new design must differ from **every** row below on at least 7 of these 9
dimensions: palette, typefaces, hero concept, 3D concept, signature interaction, layout grammar, motion style, navigation
treatment, ending/close pattern. If it does not, change the plan, not this file. Append the new row after shipping.

| # | Site | Palette | Typefaces | Hero concept | 3D concept | Signature interaction | Layout grammar | Motion style | Navigation | Close |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Indesign Studio (Jubilee Hills) | Deep forest green #101a16, bone #efe9df, LED amber #e7b25c | Fraunces (serif display) + Geist (sans) | Real veneer double doors swing open in 3D onto their living-room render; warm dust in the light spill | three.js floor plan: paper drawing → walls rise → furnished 3D apartment, room tour | Rooms picked in the 3D plan carry into the enquiry; day/night dimmer relights a real bedroom render | Chaptered editorial with a pinned split stage (3D left, room panel right) | GSAP ScrollTrigger scrub + Lenis smooth scroll; pinned sections; sideways project rail | Fixed transparent bar → solid on scroll, centred links, amber pill CTA | Dark form + giant wordmark footer + GKB credit band |
| 2 | Nestova Interiors (kit, showcase home) | Near-black #0b0a09, gold #d4af37, ivory paper bands | Playfair Display + Poppins (their own) | Full-screen photo hero, centred gold-gradient heading | Depth + warm light sweep shader on their own hero photo (mouse only) | Grouped lightbox with 3D tilt; review carousel | Original-first: every section of their site in their order, dark/paper alternating bands | Lenis + GSAP reveals, counters, parallax stats band | Transparent over hero -> solid black, gold Call Now | Get Free Consultation band + 4-column footer + GKB credit |
| 3 | B & B Associates (kit, practice home) | Graphite #1d2124, their terracotta #b8562b/#e08a5c, warm sand #f3eee6 | Archivo 600 + Manrope | Split hero: their headline + facts row (1987 / 100+ / 4 / 13) beside framed photo | Same depth shader on their photo (kit default; next site needs a different 3D idea) | Numbered services list whose photo preview follows hover; client-name marquee | Practice layout: service detail pages with galleries, process timeline drawn on scroll, project bento | GSAP scrub line-draw, editorial reveals | Solid graphite bar, About dropdown (Profile/Team/News), terracotta CTA | Contact Our Expert band + client logo wall + GKB credit |

## Directions already used (avoid for later sites)
- Forest green / bone / amber palette; Fraunces + Geist pairing.
- Door-opening hero; floor-plan-to-3D-home object; day/night dimmer.
- Pinned split stage; horizontal pinned project rail; giant wordmark footer.
- Black + gold, Playfair + Poppins, full-screen centred photo hero (Nestova).
- Graphite + terracotta + sand, Archivo + Manrope, split hero with facts row, hover-preview services list, client marquee (B & B).
- Depth/light-sweep shader on the hero photo is used twice now: the next site needs a different 3D moment.

## Idea bank for future sites (pick per brand, never repeat)
- Hero: material-swatch wall that assembles into a room; camera dolly through a single room; light sweeping across a marble slab; architectural section drawing that extrudes; modular-kitchen cabinets that fold open; pooja-room brass lamp glow.
- 3D: rotating modular kitchen with swappable finishes; wardrobe that opens to show internals; material library (wood/marble/fabric) on spheres; isometric villa cutaway; ceiling false-ceiling layers peeling apart; furniture configurator.
- Interaction: before/after slider on real projects; finish picker that recolours a render; budget-by-room planner; timeline of a project from site to handover; magnetic gallery; hover-reveal floor plans.
- Layout: magazine spread; single long horizontal scroll; bento grid; full-screen chapter cards; gallery-first index; dark/light alternating bands.
- Palette families: terracotta + sand; charcoal + brass; teal + cream; walnut + ivory; olive + brick; cobalt + white; blush + graphite (always taken from the business's own brand where possible).
