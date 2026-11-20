# Reviewer brief: visual judgments for the Hyderabad interior-design website audit

You are scoring the **reviewer share** of a 100-point website audit. Everything else (performance, SEO,
links, forms, phone links) is measured by tools and is NOT your job. Judge only from the evidence files.

## Evidence for each site (folder `evidence/<slug>/`)
- `desktop-fold.png` first screen at 1440x900
- `mobile-fold.png` first screen on a phone (412x915)
- `desktop-full.png` long desktop page (up to ~5200 px)
- `mobile-full.png` long phone page (optional, look if mobile-fold is unclear)
- `audit.json` for context only (title, h1, ctaTexts, pages). Do not re-score measured items.

Open each image with the Read tool. Look at every site's desktop-fold, mobile-fold and desktop-full at minimum.

## The five fields you score (use these exact keys)
| key | range | what it means |
|---|---|---|
| `ui` | 0-15 | Visual design and brand perception: hierarchy, typography, colour, spacing, imagery quality, consistency, credibility as a premium interior studio. **13-15** distinctive, premium, consistent. **10-12** modern and polished, some template feel. **7-9** competent but generic. **4-6** dated, cluttered or visually broken in places. **0-3** broken, empty, or unrelated to the business. |
| `ux` | 0-5 | Clarity of offer and journey: can a visitor tell what is offered, where, and what to do next on the first screen? Deduct for pop-ups or chat panels covering the first screen, template leftovers (e.g. "Cart", "Free shipping"), confusing navigation. |
| `mob` | 0-1.5 | Phone composition: hero readable, nothing blank, cut off, overlapping or covering the screen. A blank/black/loading phone first screen scores 0.5 or less. |
| `cta` | 0-2 | Prominence and wording of the primary call to action on the first screen (e.g. "Book a free consultation" button clearly visible = 2; vague "Learn more" or none = 0-0.75). |
| `content` | 0-2.5 | Portfolio and copy quality as seen: real named projects, good photography, specific copy, no empty galleries or placeholder boxes. |

Use halves/quarters if useful (e.g. 1.25). Be consistent and strict; do not inflate.

## Flags (set true only with clear evidence, explain in notes)
- `mismatch`: the website belongs to a different business than the listed name (e.g. a foreign designer, an unrelated company).
- `not_interior`: the site is clearly not an interior design / renovation / modular-kitchen business.
- `broken`: the page is effectively unusable (blank, error page, parked domain, under construction).

## Calibration: sites already scored by the lead reviewer (match this scale)
| site | ui | ux | mob | cta | content | note |
|---|---|---|---|---|---|---|
| Whisper Vintage | 13 | 4 | 1.25 | 1.25 | 2 | distinctive premium editorial design |
| Satyam Interiors | 12 | 4.5 | 1.5 | 2 | 2 | modern, clear offer, quote + WhatsApp in hero, project grid |
| D'interio | 11 | 4 | 1.5 | 2 | 2.25 | confident dark luxury hero, clear CTA, testimonials |
| Crafting Spaces | 9 | 3.5 | 1.25 | 1.75 | 2 | warm, readable, standard but coherent |
| Pushpa Interiors | 8 | 3.5 | 1.25 | 1.25 | 1.5 | clean photo hero, headline says nothing about the offer |
| Treefold | 6 | 2.5 | 0.5 | 1.75 | 1.75 | lead-form modal covers most of first screen on both devices |
| Imagino (Wix) | 6 | 2.5 | 1 | 0.75 | 1 | template with Cart/Log In/Book Online leftovers, thin content |
| Indesign Studio | 5 | 2.5 | 1 | 1 | 1.25 | dated slider, empty portfolio, no tap-to-call |
| Best Interior | 5 | 2 | 0.75 | 0.75 | 1.25 | announcement modal + cookie banner cover first screen; "Free shipping" leftover |
| Perfect Spaces | 4 | 2.5 | 1 | 1 | 1 | dated slider, low-contrast headline, lime accents, thin content |

## Output
Write ONE JSON file (path given in your task) shaped exactly like:
```json
{
 "042-lucky-interiors": {"ui": 6, "ux": 2.5, "mob": 1, "cta": 1, "content": 1.25,
   "mismatch": false, "not_interior": false, "broken": false,
   "notes": "One or two factual sentences naming what you saw (what covers the screen, what is missing, what is strong)."}
}
```
Every slug in your batch must appear. Notes must describe what is visible, not guesses. Do not edit any other file.
