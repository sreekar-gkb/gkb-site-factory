"""Choose sites for the cloud audit. Writes out/audit_targets.json = [{slug, url, name, mode}].

mode "new"        : next N discovered businesses with their own website and audit_status "pending"
mode "calibrate"  : already-scored original sites (by slug), audited again to compare the cloud
                    scores with the originals; results are reported only, never saved over them
Usage: python audit/pick.py new 5      |  python audit/pick.py calibrate slug1,slug2,slug3
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *p: os.path.join(ROOT, *p)
mode, arg = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else '')
os.makedirs(P('out'), exist_ok=True)
out = []
if mode == 'calibrate':
    scores = {r['slug']: r for r in json.load(open(P('data', 'scores.json'), encoding='utf-8'))}
    for s in [x.strip() for x in arg.split(',') if x.strip()]:
        if s in scores and scores[s]['status'] == 'audited':
            out.append({'slug': s, 'url': scores[s]['website'], 'name': scores[s]['name'], 'mode': 'calibrate'})
        else:
            print(f'skip {s}: not an audited original site')
else:
    n = int(arg or 5)
    disc = json.load(open(P('data', 'discovered.json'), encoding='utf-8')) if os.path.exists(P('data', 'discovered.json')) else []
    for i, r in enumerate(disc):
        if r.get('audit_status') != 'pending':
            continue
        if not r.get('slug'):
            r['slug'] = f"d{i + 1:03d}-" + re.sub(r'[^a-z0-9]+', '-', r['name'].lower()).strip('-')[:32]
        out.append({'slug': r['slug'], 'url': r['website'], 'name': r['name'], 'mode': 'new'})
        if len(out) >= n:
            break
    json.dump(disc, open(P('data', 'discovered.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
json.dump(out, open(P('out', 'audit_targets.json'), 'w', encoding='utf-8'), indent=1)
print(f'{len(out)} site(s) to audit ({mode})')
for t in out:
    print(f"{t['slug']}\t{t['url']}")
