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

- Palette: Smoked Ebony & Brushed Champagne {"bg": "#161513", "surface": "#23211d", "fg": "#f8f5ee", "muted": "#a8a296", "accent": "#d4a34b", "accent_contrast": "#161513"}
- Typefaces: Marcellus + Plus Jakarta Sans
- Hero: A low-angle cinematic viewport displaying an exploded 3D modular kitchen island that docks together upon scroll, flanked by bold Roman typography and live project coordinates in gold wireline badges.
- 3D: A procedural modular kitchen island built in react-three-fiber using stacked stone-textured boxes, a radial ring of brass instanced cylinders for the fluted island base, and two push-latch cabinet drawers that smoothly glide forward on hover, revealing soft amber warm-glow interior point lights.
- Interaction: Finish Switcher: Toggling between three signature finishes (Fluted Oak & Brass, Charcoal Slate & Champagne Gold, Alabaster & Bronze) instantly updates the procedural 3D island shaders and dynamically live-filters the 40 real project photos below into matching aesthetic categories.
- Layout: Asymmetric architectural bento grid alternating full-bleed 16:9 spatial photographs with modular detail callouts, spatial square-footage badges, and two-column brief-versus-execution case breakdowns. · Motion: Weighted spring physics on drawer slides, staggered clip-path reveals for gallery imagery, and subtle camera pitch shifts in three.js coupled to window scroll progress via cubic-bezier(0.16, 1, 0.3, 1). · Navigation: Bottom-docked pill navbar in frosted dark glass with fine gold hairline borders, containing section anchor pills, a live project finish filter, and a magnetic 'Book Consultation' action button. · Close: The Blueprint Session: An architectural estimate module with interactive room-by-room sliders (Kitchen, Master Suite, Living), calculating custom scope estimates in real time before generating a pre-filled direct WhatsApp design brief.
- Uniqueness: vs Indesign Studio (Jubilee Hills): 7/9 different

### Verification

| | Check | Details |
|---|---|---|
| ✅ | noindex + GKB strip/watermark/credit/logo/chatbot on every page | all pages |
| ❌ | all 41 original images rendered, loading and visible | missing 0; broken 9; hidden 0 |
| ✅ | all 157 original text blocks and contact facts present | all present |
| ✅ | every page reachable from the main navigation | ok |
| ✅ | no broken internal links | ok |
| ✅ | no horizontal overflow at 320-1920px | ok |
| ✅ | 3D scene visible and drawing on phone and desktop | ok |
| ✅ | chatbot opens and answers | ok |
| ✅ | demo enquiry form submits to the thank-you page (stores nothing) | ok |
| ✅ | accessibility: no critical/serious axe violations | ok |
| ✅ | zero console and runtime errors (all pages, all widths) | ok |
| ✅ | first screen visually distinct from every earlier redesign | Indesign Studio: 105 of 256 differ |

Fix rounds used: 8 · fixes: 20
Models: {"gemini-2.5-pro": 30, "gemini-3.8-flash": 15, "openai/gpt-oss-120b": 18, "gemini-3.7-flash": 5, "qwen/qwen3.8-27b": 3} · total requests 71

Every page carries the "Unofficial redesign concept by GKB Labs" strip and noindex. The enquiry form and chatbot store nothing.