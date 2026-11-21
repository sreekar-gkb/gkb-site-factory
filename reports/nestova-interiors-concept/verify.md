## Nestova Interiors™: NOT published

The site was built but did not pass every check after 3 fix rounds, so nothing was deployed.

Queue rank #1 · audit score 68.8 · reach 33.5

| Before (their current site) | After (concept) |
|---|---|
| ![before](../blob/main/reports/nestova-interiors-concept/before.jpg?raw=true) | ![after](../blob/main/reports/nestova-interiors-concept/after.jpg?raw=true) |

Phone: ![phone](../blob/main/reports/nestova-interiors-concept/after-phone.jpg?raw=true)

### Content carried over

- Pages: 4 · text blocks: 18 · words: 127 · logo: yes
- Images: 0 found on the old site, 0 unique saved, 0 visual duplicates merged, 0 icons under 100px skipped, 0 could not be downloaded from the old site

### Design

- Palette: Warm Gilded Nest {"bg": "#faf8f3", "surface": "#f0ebe0", "fg": "#1a1814", "muted": "#757066", "accent": "#c8a030", "accent_contrast": "#1a1814"}
- Typefaces: Cormorant Garamond + DM Sans
- Hero: A hand-drawn architectural section of a living room (floor, walls, ceiling, built-ins) rendered as clean SVG lines. On load, each layer extrudes into 3D depth via react-three-fiber boxes and planes, staggered with a warm directional light sweep that reveals materiality — oak floor grain suggested by subtle plane subdivision, plaster walls by soft normal perturbation, brass hardware as thin cylinders. No textures, only procedural geometry and palette colours.
- 3D: The hero section extrude remains interactive: a rotatable, zoomable room shell built from instanced boxes (studs, joists), planes (walls, slabs), and cylinders (brass pulls, lamp stems). Clicking any surface opens a finish picker (see interaction). On About page, a second scene: an isometric 'nest' — a series of concentric rounded boxes peeling open like cabinet layers, each labelled with a service phase (Concept, Detail, Build, Style).
- Interaction: Finish picker: clicking a surface in the 3D room (floor, wall, cabinet face, countertop) summons a radial menu of 4–6 procedural material swatches (oak, walnut, limewash, Venetian plaster, honed stone, brushed brass). Selection recolours the mesh in real time via MeshStandardMaterial.color and roughness. The chosen palette persists into the enquiry form as hidden fields.
- Layout: Magazine spread grammar: asymmetric 12-column grid with generous gutters. Sections alternate between full-bleed 3D canvas, editorial text blocks in wide measure (68ch), and bento-style project cards (when photography exists). Generous vertical rhythm (8px baseline). No pinned sections; natural scroll with scroll-triggered fade-up and subtle parallax on background planes. · Motion: GSAP ScrollTrigger for fade-up (y: 30, opacity) and gentle parallax (background planes translateY 10–20px). Hero extrusion timeline plays once on mount. Reduced-motion media query disables parallax and auto-play, keeps instant state. Lenis smooth scroll optional, not required. · Navigation: Minimal fixed top bar (bg at 90% opacity, backdrop-blur). Logo left (wordmark in Cormorant Garamond, accent underline on hover). Primary links right, spaced, accent underline animation on hover. Mobile: hamburger slides full-screen overlay with staggered link reveal. No pill CTA; contact is a footer band. · Close: Warm gold band (accent) spanning viewport, inner container with centred contact form (name, email, project type select, message). Submit button in fg with accent hover. Above form, a subtle animated 'nest' icon — three concentric rounded rectangles that breathe (scale 1 → 1.02) in CSS. Social icons in muted, accent on hover. Copyright in fg at 40% opacity.
- Uniqueness: vs Indesign Studio (Jubilee Hills): 7/9 different

### Verification

| | Check | Details |
|---|---|---|
| ❌ | build | did not reach runtime checks (see run log) |

Fix rounds used: 3 · fixes: 5
Models: {"nvidia/nemotron-3-ultra-550b-a55b:free": 15, "google/gemma-4-31b-it:free": 3, "baidu/ernie-5.5-flash-preview:free": 1, "inclusionai/ling-3.2-flash:free": 3, "liquid/lfm-3-1.7b:free": 3, "particle-ai/particle-1:free": 3, "openai/gpt-oss-120b": 1} · total requests 29

Every page carries the "Unofficial redesign concept by GKB Labs" strip and noindex. The enquiry form and chatbot store nothing.