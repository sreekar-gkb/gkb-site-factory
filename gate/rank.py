"""Apply the content-gate rules, compute Reach, rank the queue.

Reads out/targets.json, out/gate/*.json, out/judge/*.json, data/scores.json, data/businesses.json.
Writes data/queue.json (committed, the build pipeline reads it) and out/queue.md (GitHub Issue body).

Gate (all must pass):
  G1 loads, not a parked/holding page, no lorem ipsum
  G2 at least 3 real pages, or a one-page site with at least 3 sections
  G3 at least 300 words of the business's own text
  G4 at least 4 real photos (>=300x200, not from stock-photo hosts) and the model sees project work
  G5 contact details present (phone, email, WhatsApp or form)
  G6 the model judges it a real interior business site with its own content
Reach (0-100, lower = less reached = higher priority):
  45% Google reviews (log scale, 300+ = full) + 25% our SEO subscore (/15)
  + 10% Lighthouse SEO + 20% social channels found (Instagram, Facebook, LinkedIn, YouTube)
"""
import json, math, os, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
J = lambda *p: json.load(open(os.path.join(ROOT, *p), encoding='utf-8'))
targets = J('out', 'targets.json')
scores = {r['slug']: r for r in J('data', 'scores.json')}
if os.path.exists(os.path.join(ROOT, 'data', 'cloud_scores.json')):
    scores.update({r['slug']: r for r in J('data', 'cloud_scores.json')})
biz = {b['maps_url']: b for b in J('data', 'businesses.json')}

def num(x, d=0.0):
    try: return float(x)
    except (TypeError, ValueError): return d

def reach(s):
    b = biz.get(s.get('maps_url'), {})
    rv = num(s.get('review_count'))
    R = min(1.0, math.log1p(rv) / math.log1p(300))
    S = num(s.get('seo')) / 15
    lh = (s.get('lighthouse') or {}).get('seo')
    L = (num(lh) if lh is not None else 50) / 100
    channels = [k for k in ('instagram', 'facebook', 'linkedin', 'youtube') if b.get(k)]
    if not b:  # discovered business: use the social links found on its own website by the cloud audit
        channels = [k for k in ('instagram', 'facebook', 'linkedin', 'youtube') if k in (s.get('socials') or [])]
    return round(100 * (.45 * R + .25 * S + .10 * L + .20 * len(channels) / 4), 1), int(rv), channels

rows = []
for t in targets:
    slug = t['slug']
    try:
        g = J('out', 'gate', f'{slug}.json')
    except FileNotFoundError:
        continue
    try:
        jd = J('out', 'judge', f'{slug}.json')
    except FileNotFoundError:
        jd = {}
    s = g['summary']; sc = scores[slug]
    fails = []
    if g.get('bot_check'): fails.append(f"G1 behind a {g['bot_check']} bot check: cannot be harvested")
    elif not s['loaded']: fails.append('G1 did not load: ' + '; '.join(g['errors'][:1]))
    elif s['parked']: fails.append('G1 parked / holding page')
    elif s['lorem']: fails.append('G1 placeholder (lorem ipsum) text')
    if s['loaded']:
        if not (s['real_pages'] >= 3 or s['sections_home'] >= 3): fails.append(f"G2 only {s['real_pages']} real page(s), {s['sections_home']} section(s)")
        if s['words'] < 300: fails.append(f"G3 only {s['words']} words of own text")
        if s['own_photos'] < 4: fails.append(f"G4 only {s['own_photos']} real photo(s)")
        elif jd.get('has_project_work') is False: fails.append('G4 no project work visible')
        if not any(s['contact'].values()): fails.append('G5 no contact details')
        if 'error' in jd: fails.append('G6 model check failed (will retry next run)')
        elif jd and not (jd.get('real_business_site') and jd.get('interior_business') and jd.get('own_content')):
            fails.append(f"G6 model: {jd.get('content_kind', '?')}: {jd.get('reason', '')}")
    r, reviews, channels = reach(sc)
    rows.append({
        'slug': slug, 'name': sc['name'], 'website': g.get('final_url') or sc['website'], 'score': sc['total'],
        'ui': sc['ui'], 'ux': sc['ux'], 'reviewer': sc.get('reviewer', 'human'), 'reach': r, 'reviews': reviews, 'social': channels,
        'pages': s['pages'], 'words': s['words'], 'photos': s['own_photos'], 'stock_photos': s['stock_photos'],
        'contact': [k for k, v in s['contact'].items() if v], 'model': jd.get('model'), 'model_reason': jd.get('reason'),
        'passed': not fails, 'fails': fails, 'checked_at': g['checked_at'], 'borderline': bool(t.get('borderline')),
    })

# Merge with the existing queue: sites judged in this run replace their old entries, all others are kept
# (a refill run only judges new sites and must not drop the rest of the queue).
qp = os.path.join(ROOT, 'data', 'queue.json')
old = json.load(open(qp, encoding='utf-8')) if os.path.exists(qp) else {}
fresh = {r['slug'] for r in rows}
keep_q = [r for r in old.get('queue', []) if r.get('slug') not in fresh]
keep_r = [r for r in old.get('rejected', []) if r.get('slug') not in fresh]
passed = sorted(keep_q + [r for r in rows if r['passed']], key=lambda r: (r['reach'], r['score']))
failed = sorted(keep_r + [r for r in rows if not r['passed']], key=lambda r: r['score'])
for i, r in enumerate(passed, 1): r['rank'] = i
today = datetime.date.today().isoformat()
json.dump({'generated': today, 'rule': 'score < 70, content gate G1-G6, ranked by lowest Reach then lowest score',
           'queue': passed, 'rejected': failed},
          open(os.path.join(ROOT, 'data', 'queue.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)

L = [f'**{len(rows)} sites checked** (score under 70, not yet redesigned). **{len(passed)} passed** the content gate, {len(failed)} rejected.',
     '', 'Queue order: lowest **Reach** first (fewest reviews, weakest SEO, fewest social channels), then lowest score. '
     'Nothing gets built from this run; the build step takes rank 1 when you start it.', '',
     '| # | Business | Website | Score | Reach | Reviews | Social | Pages | Words | Photos |', '|---|---|---|---|---|---|---|---|---|---|']
for r in passed:
    flag = ' ⚠ borderline, model-scored' if r.get('borderline') else (' (model-scored)' if r.get('reviewer') == 'model' else '')
    L.append(f"| {r['rank']} | {r['name']}{flag} | {r['website']} | {r['score']} | {r['reach']} | {r['reviews']} | {len(r['social'])}/4 | {r['pages']} | {r['words']} | {r['photos']} |")
L += ['', '<details><summary>Rejected sites and why</summary>', '', '| Business | Score | Reason |', '|---|---|---|']
for r in failed:
    L.append(f"| {r['name']} ({r['website']}) | {r['score']} | {'; '.join(r['fails']).replace('|', '/')} |")
L += ['', '</details>', '', 'Gate rules: G1 loads and is not parked/placeholder · G2 at least 3 real pages or sections · '
      'G3 at least 300 words of own text · G4 at least 4 real (non-stock) photos showing their work · G5 contact details · '
      'G6 free model (Groq/OpenRouter) confirms a real interior business site with its own content.',
      'Model-scored sites (found by discovery, reviewer share judged by a free vision model) between 66 and 74 are marked borderline: calibration showed the model can score up to ~3.5 points high, so they are kept in rather than missed. '
      'Reach = 45% Google reviews (log, 300+ full) + 25% SEO subscore + 10% Lighthouse SEO + 20% social channels.']
open(os.path.join(ROOT, 'out', 'queue.md'), 'w', encoding='utf-8').write('\n'.join(L))
print(f'{len(passed)} passed, {len(failed)} rejected')
for r in passed[:10]: print(f"  #{r['rank']} {r['name']}  score {r['score']}  reach {r['reach']}")
