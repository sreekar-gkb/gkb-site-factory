"""Pick the sites the content gate should look at.

Rule: audited sites that scored under 70, minus anything already redesigned.
Writes out/targets.json. Optional argv[1] = max number of sites (for test runs).
"""
import json, os, sys
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
scores = json.load(open(os.path.join(ROOT, 'data', 'scores.json'), encoding='utf-8'))
done = json.load(open(os.path.join(ROOT, 'data', 'redesigned.json'), encoding='utf-8'))
done_domains = {d['domain'].lower().removeprefix('www.') for d in done}

def domain(u):
    return urlparse(u or '').netloc.lower().removeprefix('www.')

targets = [
    {'slug': r['slug'], 'name': r['name'], 'website': r['website'], 'total': r['total']}
    for r in scores
    if r['status'] == 'audited' and isinstance(r.get('total'), (int, float)) and r['total'] < 70
    and domain(r['website']) not in done_domains
]
# Sites found by discovery and scored by the cloud audit (data/cloud_scores.json) join the same pool.
cp = os.path.join(ROOT, 'data', 'cloud_scores.json')
for r in (json.load(open(cp, encoding='utf-8')) if os.path.exists(cp) else []):
    # Borderline rule: the free vision model can score UI a little high (calibration: up to +3.5),
    # so model-scored sites up to 74 also enter the gate and are flagged "borderline" in the queue.
    limit = 74 if r.get('reviewer') == 'model' else 70
    if r['status'] == 'audited' and r['total'] < limit and domain(r['website']) not in done_domains:
        targets.append({'slug': r['slug'], 'name': r['name'], 'website': r['website'], 'total': r['total'],
                        'borderline': r['total'] >= 66 and r.get('reviewer') == 'model'})
targets.sort(key=lambda t: t['total'])
# "new" (used by the automatic refill): only sites the gate has never judged, i.e. not already in the queue
# or its rejected list. Saves hours of re-crawling sites whose verdict is known.
if len(sys.argv) > 1 and sys.argv[1].strip() == 'new':
    q = json.load(open(os.path.join(ROOT, 'data', 'queue.json'), encoding='utf-8')) if os.path.exists(os.path.join(ROOT, 'data', 'queue.json')) else {}
    judged = {r.get('slug') for r in q.get('queue', []) + q.get('rejected', [])}
    targets = [t for t in targets if t['slug'] not in judged]
elif len(sys.argv) > 1 and sys.argv[1].strip() not in ('', '0', 'all'):
    targets = targets[: int(sys.argv[1])]
os.makedirs(os.path.join(ROOT, 'out'), exist_ok=True)
json.dump(targets, open(os.path.join(ROOT, 'out', 'targets.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print(f'{len(targets)} sites to check (score < 70, not yet redesigned; skipped {len(done_domains)} redesigned)')
