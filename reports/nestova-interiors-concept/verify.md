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

- Palette: Midnight Gold {"bg": "#1a1a1a", "surface": "#2e2e2e", "fg": "#ffffff", "muted": "#f5f5f5", "accent": "#d4af37", "accent_contrast": "#0a3d62"}
- Typefaces: Playfair Display + Montserrat
- Hero: A full‑bleed hero where a wall of curated material swatches (marble, wood, fabric) animates into place, forming a single, elegantly lit living‑room scene; the camera dolly sweeps forward to reveal the finished space while soft ambient light glides across the surfaces.
- 3D: A react‑three‑fiber scene of a modular kitchen built from boxes and planes; each cabinet can be clicked to rotate and reveal interchangeable finish panels (gold‑tone, matte black, warm walnut) that snap into place using instanced meshes and simple lighting.
- Interaction: A before‑after image slider that overlays a high‑resolution project photo with its original state; dragging the handle reveals the transformation, with a subtle haptic feedback cue and a caption that updates in real time.
- Layout: Magazine‑spread grammar: alternating full‑width hero image + headline, then two‑column text‑image blocks, followed by a bento‑grid of project cards (3‑col on desktop, 1‑col on mobile) that expand on hover to show brief specs. · Motion: GSAP‑driven scroll‑triggered fade‑ins and gentle parallax layers; Lenis smooth scrolling for buttery feel; micro‑animations on button hover (scale 1.05, color shift to accent). · Navigation: Fixed vertical navigation bar on the left edge, thin line with minimalist icons for each top‑level page; on hover the bar expands, labels fade in, and the active section highlights with the accent gold. · Close: A full‑width contact band anchored at the bottom: surface‑colored background, large centered CTA “Start Your Dream Space”, muted‑text subcopy, and a concise contact form (name, email, phone, message) with rounded fields (radius 8 px) and accent‑colored submit button.
- Uniqueness: vs Indesign Studio (Jubilee Hills): 7/9 different

### Verification

| | Check | Details |
|---|---|---|
| ✅ | noindex + GKB strip/watermark/credit/logo/chatbot on every page | all pages |
| ✅ | all 41 original images rendered, loading and visible | missing 0; broken 0; hidden 0 |
| ✅ | all 157 original text blocks and contact facts present | all present |
| ✅ | every page reachable from the main navigation | ok |
| ✅ | no broken internal links | ok |
| ✅ | no horizontal overflow at 320-1920px | ok |
| ✅ | 3D scene visible and drawing on phone and desktop | ok |
| ✅ | chatbot opens and answers | ok |
| ✅ | demo enquiry form submits to the thank-you page (stores nothing) | ok |
| ❌ | accessibility: no critical/serious axe violations | /products: serious color-contrast at p:nth-child(9); /services: serious color-contrast at ul:nth-child(8) > li:nth-child(1) / ul:nth-child(8) > li:nth-child(2) / ul:nth-child(8) > li:nth-child(3); /careers: serious color-contrast at h3:nth-child(1) / .footer-blocks > p:nth-child(2) / h3:nth-child(3) |
| ✅ | zero console and runtime errors (all pages, all widths) | ok |
| ✅ | first screen visually distinct from every earlier redesign | Indesign Studio: 122 of 256 differ |

Fix rounds used: 6 · fixes: 7
Models: {"gemini-2.5-pro": 18, "gemini-3.8-flash": 1, "openai/gpt-oss-120b": 18, "qwen/qwen3.8-27b": 3} · total requests 40

Every page carries the "Unofficial redesign concept by GKB Labs" strip and noindex. The enquiry form and chatbot store nothing.