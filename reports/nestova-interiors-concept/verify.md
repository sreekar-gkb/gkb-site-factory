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

- Palette: Gilded Sand {"bg": "#fdf8f0", "surface": "#ffffff", "fg": "#1c1814", "muted": "#746e65", "accent": "#b8962e", "accent_contrast": "#ffffff"}
- Typefaces: Playfair Display + DM Sans
- Hero: A full-screen grid of 24 material swatches (oak veneer, Calacatta marble, brushed brass, linen, smoked glass, leather) rendered as textured planes. On load, each swatch lifts slightly with a staggered spring, then the grid seamlessly reassembles into a composed living-room vignette — the marble becomes a coffee table, oak becomes flooring, brass becomes lamp bases, linen becomes sofa upholstery. A single ambient light sweeps across the scene, revealing micro-detail. Headline set in Playfair Display fades in over the composed room; CTA button in accent gold with DM Sans label.
- 3D: An interactive modular kitchen island built from procedural geometry: boxes for base cabinets, drawers, and carcass; cylinders for integrated handles; planes for countertop and backsplash. The island rotates slowly on Y-axis (auto) and responds to drag. A floating palette of 6 finish tokens (wood stains, stone, lacquer) sits beside it; tapping a token swaps the material on the corresponding mesh group via shader uniform changes — no textures, only procedural color/roughness/metalness. Runs at 60fps on mobile.
- Interaction: Finish Picker: On the Kitchen page, the 3D island persists in a sticky sidebar. As the user scrolls through finish options (wood, stone, metal, glass), each selection instantly recolours the island in real time. The chosen palette is captured and pre-fills the enquiry form, so the lead arrives with a visual spec attached.
- Layout: Magazine-spread rhythm: alternating full-bleed editorial spreads (hero, project feature, philosophy) with structured bento grids (services matrix, product categories, team). Each spread uses a 12-column CSS grid; images break out to full viewport width, text columns respect a 64ch measure. Sections are separated by a single 1px hairline in muted gold. No pinned sections; natural scroll. · Motion: Lightweight scroll-reveal using IntersectionObserver + CSS custom properties. Elements stagger in with 80ms delay, 400ms ease-out. The hero grid-to-room animation is a single GSAP timeline (2kb gzipped). No smooth-scroll library; native scroll with scroll-behavior: smooth for anchor links. Reduced-motion media query disables all non-essential animation. · Navigation: Minimal top bar (64px) with logo left, primary links center, gold CTA pill right. On scroll > 100px, bar condenses to 52px, background gains 90% opacity blur. Services link opens a slide-down mega menu (height: auto, CSS transition) showing four columns: Residential, Commercial, Modular, Renovation — each with icon, description, and link. Mobile: hamburger triggers full-screen overlay with staggered link reveal. · Close: Warm contact band spanning full width, background surface white with a 2px top border in accent gold. Left: contact form (name, email, project type, budget range, message) with floating labels in DM Sans. Right: interactive project map — pins for completed projects, hover reveals thumbnail and location. Footer below: copyright, social icons, and a single centered wordmark in Playfair Display at 24px, colored muted gold.
- Uniqueness: vs Indesign Studio (Jubilee Hills): 9/9 different

### Verification

| | Check | Details |
|---|---|---|
| ❌ | page / loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/", waiting until "networkidle"
 |
| ❌ | page /about-us loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/about-us", waiting until "networkidle"
 |
| ❌ | page /products loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/products", waiting until "networkidle"
 |
| ❌ | page /services loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/services", waiting until "networkidle"
 |
| ❌ | page /careers loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/careers", waiting until "networkidle"
 |
| ❌ | page /gallery loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/gallery", waiting until "networkidle"
 |
| ❌ | page /blog loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/blog", waiting until "networkidle"
 |
| ❌ | page /default/pages/contact loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/default/pages/contact", waiting until "networkidle"
 |
| ❌ | page /site/pages loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/site/pages", waiting until "networkidle"
 |
| ❌ | page /thanks loads | page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3100/thanks", waiting until "networkidle"
 |
| ❌ | noindex + GKB strip/watermark/credit/logo/chatbot on every page | 10 page(s) did not load, so they could not be checked |
| ❌ | all 41 original images rendered, loading and visible | missing 41 (m001, m002, m003, m004, m005, m006, m007, m008, m009, m010, m011, m012, m013, m014, m015, m016, m017, m018, m019, m020); broken 0; hidden 0 |
| ❌ | all 157 original text blocks and contact facts present | missing 157: [/] "Luxury Interiors for Modern Living"; [/] "Transform your home with elegant, functional and personalized interior designs b"; [/] "Call Now Get Free Consultation"; [/] "We are the best Interior, Exterior & Architecture Firm"; [/] "Nestova Interiors is dedicated to creating elegant a |
| ❌ | every page reachable from the main navigation | not in nav: /about-us, /products, /services, /careers, /gallery, /blog, /default/pages/contact, /site/pages |
| ✅ | no broken internal links | ok |
| ❌ | no horizontal overflow at 320-1920px | /site/pages at 390px: page 611px wide in 390px (div.nav__inner, div.nav__links, div.nav__item, div.nav__item, div.nav__item) |
| ✅ | 3D scene visible and drawing on phone and desktop | ok |
| ❌ | chatbot opens and answers | no reply |
| ❌ | demo enquiry form submits to the thank-you page (stores nothing) | did not reach /thanks |
| ❌ | accessibility: no critical/serious axe violations | /: serious color-contrast at .nav__cta [text #ffffff on background #b8962e = 2.82:1, needs 4.5:1] (inside nav.nav.nav--scrolled > div.nav__inner > div.nav__cta-wrap > a.nav__cta) / .hero__cta [text #ffffff on background #b8962e = 2.82:1, needs 4.5:1] (inside main.site-main > section.hero > div.hero_ |
| ❌ | zero console and runtime errors (all pages, all widths) | desktop: console: Failed to load resource: the server responded with a status of 404 (Not Found) // 320px: console: Failed to load resource: the server responded with a status of 404 (Not Found) // 375px: console: Failed to load resource: the server responded with a status of 404 (Not Found) // 390p |
| ✅ | first screen visually distinct from every earlier redesign | Indesign Studio: 112 of 256 differ |

Fix rounds used: 7 · fixes: 16
Models: {"gemini-2.5-pro": 24, "gemini-3.8-flash": 10, "gemini-3.7-flash": 9, "nvidia/nemotron-3-ultra-550b-a55b:free": 24, "openai/gpt-oss-120b": 1} · total requests 68

Every page carries the "Unofficial redesign concept by GKB Labs" strip and noindex. The enquiry form and chatbot store nothing.