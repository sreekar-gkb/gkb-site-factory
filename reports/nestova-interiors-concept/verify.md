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

- Palette: Gilded Sand {"bg": "#faf7f2", "surface": "#f3efe8", "fg": "#1a1815", "muted": "#746f68", "accent": "#d4af37", "accent_contrast": "#404040"}
- Typefaces: Cormorant Garamond + DM Sans
- Hero: A hand-drawn architectural section drawing of a living-dining-kitchen space occupies the full viewport. On scroll, the 2D section extrudes into a 3D cutaway: walls thicken, floor slabs gain depth, and a warm light ray sweeps diagonally across, revealing material layers — marble veining on the island, oak grain on the floor, linen texture on the sofa. The tagline types out in sync with the extrusion.
- 3D: A procedural modular kitchen island (boxes, cylinders for legs, extruded profiles for handles) floats center-screen on a slow auto-rotate. Orbiting it are 8 material spheres (instanced meshes): 3 wood tones, 2 marble veining variants, brass, matte black, glass. Clicking a sphere projects its material onto the corresponding island faces via shader uniform swap — no textures, pure procedural noise for marble/wood, Fresnel for glass/metal.
- Interaction: Finish picker: every project card in the Gallery and Services sections shows a subtle material strip on hover. Clicking opens a bottom sheet with the same 8 spheres from the hero; selecting one recolours the card's hero image (via CSS filter + overlay blend) and updates a persistent 'moodboard' drawer that follows the user across pages.
- Layout: Magazine spread grammar: each top-level section is a full-viewport editorial spread with asymmetric full-bleed imagery and staggered typography. Project galleries use horizontal scroll-snap rails inside chapters. Alternating warm/cool bands (bg vs surface) create rhythm. Content max-width 72ch for text, images break out to viewport edges. · Motion: Framer Motion only: page transitions with shared element morph (project thumb → detail hero), scroll-reveal stagger (0.08s delay per child), subtle parallax (translateY 15%) on full-bleed images, reduced-motion respected. No smooth-scroll library; native scroll with scroll-driven animations for the hero extrusion. · Navigation: Desktop: fixed left rail (72px wide) with 5 icon-only dots (Home, About, Projects, Services, Contact). Hover expands to show label + progress ring that fills per-section. Active section dot pulses accent. Mobile: bottom tab bar with same 5 icons, safe-area inset, accent underline on active. · Close: A warm gradient band (surface → accent at 40% opacity) spanning full width. Left: three tactile material swatches rendered as CSS gradients (oak, calacatta, brushed brass) with hover lift. Right: minimal consultation form (name, email, project type select, submit). Submit triggers a subtle confetti burst of the 3D material spheres. No giant wordmark.
- Uniqueness: vs Indesign Studio (Jubilee Hills): 9/9 different

### Verification

| | Check | Details |
|---|---|---|
| ❌ | build | did not reach runtime checks (see run log) |

Fix rounds used: 6 · fixes: 10
Models: {"nvidia/nemotron-3-ultra-550b-a55b:free": 19, "openai/gpt-oss-120b": 1} · total requests 20

Every page carries the "Unofficial redesign concept by GKB Labs" strip and noindex. The enquiry form and chatbot store nothing.