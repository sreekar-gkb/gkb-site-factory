# GKB Site Factory

Cloud pipeline that finds Hyderabad interior-design websites, audits them, picks the ones worth
redesigning, rebuilds them, verifies them and deploys each to its own Vercel project.
Everything runs in GitHub Actions; nothing runs on a PC.

## Workflows (Actions tab → pick one → Run workflow)
| Workflow | What it does |
|---|---|
| Check secrets | Confirms every key still works (prints only pass/fail, never values) |
| Discover new businesses | Runs the next few planned Google Maps searches slowly (3-6 min between searches, 20-40 s between scrolls, stops on CAPTCHA), adds OpenStreetMap weekly, skips anything already known (place ID, domain, phone, name), saves `data/discovered.json`, posts an Issue |
| Content gate | Crawls every site scoring under 70 slowly, checks it is a real site with real work, ranks by lowest Reach, saves `data/queue.json` and posts the queue as an Issue |

## Folders
```
data/        businesses.json (372 from Google Maps), scores.json (audit), redesigned.json, queue.json
discover/    discovery: maps.mjs + osm.py → merge.py (plan in data/discovery_queries.json)
gate/        content gate: targets.py → crawl.mjs → judge.mjs → rank.py
registry/    DESIGN_REGISTRY.md: fingerprint of every redesigned site (uniqueness rule)
```

## Secrets
`GH_PAT`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`

## Models
Free models only: Groq (gpt-oss-120b, qwen3.8-27b) first, OpenRouter free models as fallback.
