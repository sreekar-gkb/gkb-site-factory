# GKB Site Factory

Finds interior-design businesses with weak websites, rebuilds one site a day from their own content and
photos, checks it, deploys it to Cloudflare Pages (hidden from search engines) and drafts an outreach email
for a person to approve. Everything runs in GitHub Actions; no PC needs to be on.

## The daily run (`Daily site`, 06:00 IST)
`pipeline/daily.mjs`, one business per day:

| Step | Script | Who decides |
|---|---|---|
| Pick the worst-scoring business in the queue not yet built | `build/pick.py` | code (a business is dropped after 2 failures under the same code — `pipeline/lib/code-fp.mjs` — so a landed fix gets it retried; at most 6 failures in all) |
| Harvest every page, text block, photo, contact detail and their menu (slow, polite) | `build/harvest.mjs` | code |
| Screenshot their current site (desktop + phone) | `pipeline/original.mjs` | code |
| Photo roles (hero, featured, logos, decorative) from contact sheets | `pipeline/content-ai.mjs` | free vision model, size rules as fallback |
| Content map: pointers into their harvest, never written text; one concept page per page of theirs, their menu | `pipeline/content-ai.mjs` + `pipeline/lib/map.mjs` | free model; code checks every pointer and sends errors back (4 rounds); code plans the pages |
| Design spec: their brand colour, their fonts and light/dark theme, section variants + parameters, motion | `pipeline/spec-ai.mjs` + `pipeline/lib/color.mjs` + `pipeline/lib/brand-theme.mjs` + `pipeline/lib/layouts.mjs` | free model for taste; code for their fonts/theme, contrast (WCAG AA), uniqueness and no layout reuse per slot |
| Build the static site from the kit | `pipeline/build.mjs` + `kit/` | code |
| Verify: 17 checks (their pages = our pages, every photo/text, links, overflow, axe, chat, smoothness, LCP, Lighthouse) | `pipeline/verify.mjs` | code; a failed design check is fixed automatically (`pipeline/fix.mjs`, up to 2 rounds: rebuild, verify again); verify runs twice only after a crash or when only timed checks failed (`pipeline/lib/verify-result.mjs`); any other failure stops the run |
| Side-by-side with their current site | `pipeline/compare.mjs` | code |
| Design review against their site; "hold" stops the deploy | `pipeline/review-ai.mjs` | free vision model |
| Deploy: preview, then production, each checked on Cloudflare (every built file served unchanged, noindex, every page opens without errors; about 1 min), Lighthouse on the live URL | `pipeline/deploy.mjs` + `pipeline/lib/host-check.mjs` | code (wrangler) |
| Email draft (never sent) | `pipeline/email.mjs` | fixed template, measured facts only |
| Record + Issue with the live link and the draft | `pipeline/daily.mjs`, workflow | code |

When fewer than 7 businesses are left, the run starts the refill: `Discover new businesses` → `Audit new
sites` → `Content gate` run one after another by themselves. Discovery works through the planned Hyderabad
searches in `data/discovery_queries.json`, then adds the next city automatically.

## Other workflows
| Workflow | What it does |
|---|---|
| Restyle a live site | Rebuild, their own theme, redesign or one slot to another layout for a live site (or all): every check, automatic fixes, deploy only when all pass, registry and Issue (`pipeline/restyle.mjs`; harvests kept in the private `harvests` release) |
| Regression check | On every push or pull request that changes `kit/`, `pipeline/` or `build/`: every live site rebuilt from its kept harvest, map and design with the new code, one job per site; must build, pass every verify check except the timed ones, keep its design and still look like the live site (`pipeline/regress.mjs`, no models, nothing deployed). Failures a live site already has are listed in `registry/regress-known.json` and do not fail the run. Run one site locally: `node pipeline/regress.mjs <project>` |
| Check secrets | Confirms every key still works (pass/fail only, never values) |
| Discover new businesses | Next few Google Maps searches, slowly (stops on CAPTCHA) + OpenStreetMap weekly; saves `data/discovered.json` |
| Audit new sites | 100-point rubric: Playwright + Lighthouse measure 74 points, a free vision model the 26-point reviewer share |
| Content gate | Checks each site under 70 is a real business site with real work; merges results into `data/queue.json` |

## Folders
```
kit/          the Astro site kit every concept is built from (read kit/AGENTS.md; kit/LIBRARY.md = every variant and
              parameter with the layouts still unused, written by `node pipeline/library.mjs`)
pipeline/     daily run steps (above); fixtures/ = reviewed maps and specs used as examples and tests
build/        harvest.mjs, llm.mjs (free-model client: Gemini, Cloudflare Workers AI, OpenRouter, Groq, GitHub Models), pick.py
sites/<project>/  inputs and results of every run: map, spec, photo roles, checks, review, email draft
data/         businesses, scores, queue, redesigned, build_attempts, discovery plan
registry/     kit-sites.json (design and per-slot layout of every site built; uniqueness), looks/, DESIGN_REGISTRY.md
discover/ audit/ gate/   finding, scoring and gating businesses
sheet/        Apps Script for the contacts Google Sheet; new live sites are added to it (sheet/README.md)
```

## Secrets
GitHub Models needs no secret: the workflows pass their own token (`permissions: models: read`).
`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` (free models), `CLOUDFLARE_API_TOKEN` (Account ›
Cloudflare Pages › Edit) and `CLOUDFLARE_ACCOUNT_ID`. Without the Cloudflare pair the daily run builds, checks
and reviews but does not deploy.
`SHEET_WEBHOOK_URL`: the contacts sheet's Apps Script web app (sheet/README.md); without it new sites are not added
to the sheet.

## Run locally
`npm ci && (cd kit && npm ci)`, keys in the environment, then `node pipeline/daily.mjs` (or `DEPLOY=0`).
A reviewed map can be rebuilt without models: `node pipeline/map-apply.mjs pipeline/fixtures/bnb-map.json`.
