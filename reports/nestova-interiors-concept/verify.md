## Nestova Interiors™: NOT published

The site was built but did not pass every check after the fix rounds, so nothing was deployed.

Queue rank #1 · audit score 68.8 · reach 33.5

| Before (their current site) | After (concept) |
|---|---|
| ![before](../blob/main/reports/nestova-interiors-concept/before.jpg?raw=true) | ![after](../blob/main/reports/nestova-interiors-concept/after.jpg?raw=true) |

Phone: ![phone](../blob/main/reports/nestova-interiors-concept/after-phone.jpg?raw=true)

### Content carried over

- Pages: 9 · text blocks: 144 · words: 2495 · logo: yes
- Images: 62 found on the old site, 40 unique saved, 20 visual duplicates merged, 1 icons under 100px skipped, 1 could not be downloaded from the old site

### Design

- Palette: Gilded Nest {"bg": "#faf7f2", "surface": "#f0ebe0", "fg": "#1a1612", "muted": "#756f66", "accent": "#d4af37", "accent_contrast": "#1a1612"}
- Typefaces: Playfair Display + DM Sans
- Hero: A full-screen material-swatch wall: large-format samples of walnut veneer, Calacatta marble, brushed brass, linen, and smoked glass float in a slow, choreographed grid. As the user scrolls 100 px, the swatches glide into place, assembling an isometric living-room vignette — sofa, coffee table, sideboard — each piece built from the very swatches that formed it. The tagline fades in letter-by-letter in Playfair Display, gold accent on the word “Nestova”. No video, pure CSS/Canvas geometry.
- 3D: A procedural modular kitchen island (React Three Fiber): base cabinets as instanced boxes, countertop as a rounded plane, hardware as thin cylinders. Three finish slots — wood, stone, lacquer — driven by a uniform array. The island rotates slowly on Y; hovering a finish chip in the UI (wood/marble/brass) swaps the material uniforms instantly via a subtle cross-fade shader. No external models, all geometry generated at runtime.
- Interaction: Finish picker that recolours the 3D kitchen in real time. A horizontal chip bar (Wood • Marble • Brass • Lacquer) sits below the canvas. Clicking a chip updates the island’s material uniforms and simultaneously recolours the 2D project cards in the gallery section via CSS custom properties, creating a cohesive ‘material mood’ across the page.
- Layout: Magazine-spread grammar: alternating full-bleed editorial spreads (asymmetric image + generous copy set in Playfair Display headlines, DM Sans body) and strict bento grids (4/6/12 column) for Products, Services, and Gallery. Sections are separated by a single 1 px gold rule. Horizontal scroll only on the bento grids; everything else vertical. Content max-width 1120 px, centered. · Motion: Subtle parallax on editorial images (0.15x scroll), fade-up stagger (0.08 s delay per element) on bento cards, and a 300 ms ease-out cross-fade on the 3D material swap. No smooth-scroll library, no pinned sections — native scroll with requestAnimationFrame parallax only. · Navigation: Minimal left-side rail (fixed, 72 px wide) with the wordmark rotated 90°, five icon-only links (Home, Projects, Services, About, Contact), and a thin gold progress bar that fills as the user scrolls. On mobile, collapses to a top bar with hamburger and wordmark. · Close: Warm contact band: surface background, gold rule above. Left column — concise form (Name, Email, Project Type select, Budget range slider, Message). Right column — a mini masonry of 6 recent project thumbnails linking to Gallery. Submit button is gold with charcoal label. Footer is a single centered line: “Nestova Interiors™ — Crafting homes since 2018” in muted small caps.
- Uniqueness: vs Indesign Studio (Jubilee Hills): 9/9 different

### Verification

| | Check | Details |
|---|---|---|
| ❌ | build | did not reach runtime checks (see run log) |

Fix rounds used: 3 · fixes: 7
Models: {"nvidia/nemotron-3-ultra-550b-a55b:free": 15, "openai/gpt-oss-120b": 3} · total requests 18

Every page carries the "Unofficial redesign concept by GKB Labs" strip and noindex. The enquiry form and chatbot store nothing.