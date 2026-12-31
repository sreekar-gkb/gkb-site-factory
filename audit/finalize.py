"""Score the cloud audits and record them.

new       -> data/cloud_scores.json (one row per site, same fields as data/scores.json plus
             reviewer: "model") and audit_status/total in data/discovered.json
calibrate -> compared with the original human-reviewed scores; reported only, nothing saved
Writes out/audit.md (Issue body).
"""
import json, os, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *p: os.path.join(ROOT, *p)
sys.path.insert(0, P('audit'))
from score_lib import score_site, lh_from_file  # noqa: E402

load = lambda p, d: json.load(open(p, encoding='utf-8')) if os.path.exists(p) else d
targets = load(P('out', 'audit_targets.json'), [])
originals = {r['slug']: r for r in load(P('data', 'scores.json'), [])}
disc = load(P('data', 'discovered.json'), [])
by_slug = {r.get('slug'): r for r in disc if r.get('slug')}
cloud = {r['slug']: r for r in load(P('data', 'cloud_scores.json'), [])}
CATS = ['ui', 'ux', 'mobile', 'performance', 'seo', 'lead', 'content', 'a11y', 'tech']

rows = []
for t in targets:
    slug, d_ = t['slug'], f"out/audit/{t['slug']}"
    src = by_slug.get(slug) or originals.get(slug) or {}
    base = {'slug': slug, 'name': t['name'], 'website': t['url'], 'area': src.get('area', ''), 'rating': src.get('rating', ''),
            'review_count': src.get('review_count', ''), 'maps_url': src.get('maps_url', ''), 'found_by': src.get('found_by', '')}
    A = load(P(d_, 'audit.json'), None)
    J = load(P(d_, 'review.json'), {})
    if not A:
        rows.append({**base, 'status': 'not audited', 'reason': 'Audit run did not complete.'}); continue
    d = A['runs']['desktop']
    words = (d.get('dom') or {}).get('wordCount') or 0
    if not d.get('status') or words < 30:
        err = (d.get('err') or '')
        if 'ERR_NAME_NOT_RESOLVED' in err:
            rows.append({**base, 'status': 'website not working', 'reason': 'Website not working: the domain does not resolve.'})
        elif 'SSL' in err or 'CERT' in err:
            rows.append({**base, 'status': 'website not working', 'reason': 'Website not working: the HTTPS connection fails.'})
        elif d.get('status') and d['status'] >= 400:
            rows.append({**base, 'status': 'website not working', 'reason': f"Website not working: home page returns HTTP {d['status']}."})
        else:
            rows.append({**base, 'status': 'not audited', 'reason': 'Not audited: ' + (err.splitlines()[0][:110] if err else 'page rendered no readable content.')})
        continue
    if 'error' in J or not J:
        rows.append({**base, 'status': 'awaiting review', 'reason': 'Measured; model review failed (retried next run): ' + json.dumps(J.get('error'))[:200]}); continue
    if J.get('broken') or J.get('mismatch'):
        rows.append({**base, 'status': 'website not working', 'reason': 'Website not working (model review): ' + J.get('notes', '')}); continue
    if J.get('not_interior'):
        rows.append({**base, 'status': 'not audited', 'reason': 'Not an interior design business (model review): ' + J.get('notes', '')}); continue
    o = score_site(A, lh_from_file(P(d_, 'lh.json')), J)
    o['method'] += f"; reviewer share (ui, ux 5, mob 1.5, cta 2, content 2.5) judged by free vision model {J['model']}, not a human"
    rows.append({**base, 'status': 'audited', **o, 'reviewer': 'model', 'reviewer_model': J['model'],
                 'socials': ((d.get('dom') or {}).get('socials') or [])})

today = datetime.date.today().isoformat()
L = []
cal = [r for r, t in zip(rows, targets) if t['mode'] == 'calibrate']
new = [r for r, t in zip(rows, targets) if t['mode'] == 'new']
if cal:
    L += ['### Calibration: cloud audit vs original scores', '',
          'Same sites audited again in the cloud (measured parts re-measured today; reviewer share judged by the free vision model instead of a human).', '',
          '| Site | Original | Cloud | Diff | UI orig→cloud | Measured-part diff |', '|---|---|---|---|---|---|']
    for r in cal:
        o = originals[r['slug']]
        if r['status'] != 'audited':
            L.append(f"| {r['name']} | {o['total']} | {r['status']} | - | - | {r.get('reason', '')[:80]} |"); continue
        meas = round(sum((r[k] if isinstance(r[k], (int, float)) else 0) - (o[k] if isinstance(o[k], (int, float)) else 0) for k in ['performance', 'seo', 'lead', 'a11y', 'tech']), 1)
        L.append(f"| {r['name']} | {o['total']} | {r['total']} | {round(r['total'] - o['total'], 1):+} | {o['ui']}→{r['ui']} | {meas:+} |")
    L.append('')
if new:
    for r in new:
        cloud[r['slug']] = {**r, 'audited_on': today}
        if r['slug'] in by_slug:
            # A failed model review goes back to "pending" (audited again, first, by the next run), at most 3 times:
            # after that the business is set aside as "not audited" instead of being re-measured every run forever.
            row = by_slug[r['slug']]
            if r['status'] == 'awaiting review':
                row['review_failed'] = row.get('review_failed', 0) + 1
                row['audit_status'] = 'pending' if row['review_failed'] < 3 else 'not audited'
            else:
                row['audit_status'] = r['status']
            by_slug[r['slug']]['total'] = r.get('total')
    json.dump(sorted(cloud.values(), key=lambda r: r['slug']), open(P('data', 'cloud_scores.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(disc, open(P('data', 'discovered.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    L += ['### New sites audited', '', '| Business | Website | Status | Score | Band | Reviewer model |', '|---|---|---|---|---|---|']
    for r in new:
        L.append(f"| {r['name']} | {r['website']} | {r['status']} | {r.get('total', '-')} | {r.get('band', r.get('reason', '')[:70])} | {r.get('reviewer_model', '-')} |")
    L += ['', 'Sites scoring under 70 enter the content gate on its next run.']
L += ['', 'Scores use the original 100-point rubric (formulas copied from the original scorer and verified identical on all 164 original sites). '
      'The reviewer share (UI 15, UX 5, mobile 1.5, CTA 2, content 2.5 = 26 points) is judged by a free vision model and labelled as such.']
open(P('out', 'audit.md'), 'w', encoding='utf-8').write('\n'.join(L))
print('\n'.join(L[:30]))
