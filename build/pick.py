"""Choose the site to build: the given slug, or the worst-scoring queue entry that is not yet
redesigned and has not failed twice under the current code. Writes out/build/target.json.
With --left: print how many businesses are still eligible (the daily workflow's refill check)."""
import hashlib, json, os, re, sys
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *p: os.path.join(ROOT, *p)
load = lambda p, d: json.load(open(p, encoding='utf-8')) if os.path.exists(p) else d
dom = lambda u: urlparse(u or '').netloc.lower().removeprefix('www.')
queue = load(P('data', 'queue.json'), {}).get('queue', [])
done = {dom(r.get('domain') and 'http://' + r['domain'] or r.get('website', '')) for r in load(P('data', 'redesigned.json'), [])}
attempts = load(P('data', 'build_attempts.json'), {})

def code_fingerprint():
    # The same value pipeline/lib/code-fp.mjs computes: every file under kit/src, pipeline/, build/,
    # sorted by repo-relative path, sha256 of "path\0bytes\0" entries. Keep the two in step.
    files = []
    for d in ('kit/src', 'pipeline', 'build'):
        for root, _dirs, names in os.walk(P(d)):
            for n in names:
                files.append(os.path.relpath(os.path.join(root, n), ROOT).replace(os.sep, '/'))
    h = hashlib.sha256()
    for rel in sorted(files):
        h.update(rel.encode()); h.update(b'\0'); h.update(open(P(rel), 'rb').read()); h.update(b'\0')
    return h.hexdigest()[:16]

FP = code_fingerprint()
MAX_TOTAL = 6  # as in pipeline/lib/code-fp.mjs
def eligible(slug):
    # Strikes only count under the code they were earned under (lib/code-fp.mjs): a fix landing
    # gives a twice-failed business a fresh chance instead of leaving it excluded for good —
    # but at most MAX_TOTAL failed attempts in all, however often the code changes.
    a = attempts.get(slug, {})
    if a.get('unreachable'):
        return False
    strikes = a.get('failed', 0) if a.get('code') == FP else 0
    total = a.get('total', a.get('failed', 0))
    return strikes < 2 and total < MAX_TOTAL

if len(sys.argv) > 1 and sys.argv[1] == '--left':
    print(sum(1 for r in queue if dom(r['website']) not in done and eligible(r['slug'])))
    sys.exit(0)

want = (sys.argv[1] if len(sys.argv) > 1 else '').strip()
# Businesses that already failed earlier in this same run (daily.mjs sets this) are not picked again today.
exclude = set(filter(None, os.environ.get('PICK_EXCLUDE', '').split(',')))
pick = None
# Worst site first: the lowest audit score (slowest, least premium, most broken) among sites that passed the
# content gate; ties go to the lower online reach. Sites already built are skipped (data/redesigned.json).
queue = sorted(queue, key=lambda r: (r.get('score', 100), r.get('reach', 100)))
for r in queue:
    if want and r['slug'] != want: continue
    # Once built and deployed, a business's site is final: never built again (that would replace its design), even
    # when asked for by name. A live site is changed only through "Restyle a live site".
    if want and dom(r['website']) in done:
        print(f"{r['name']} is already live: its design is final, not built again (use Restyle a live site to rebuild it)"); sys.exit(1)
    if not want and r['slug'] in exclude: continue
    if not want and (dom(r['website']) in done or not eligible(r['slug'])): continue
    pick = r; break
if not pick:
    print('Nothing to build' + (f' (slug {want} not in queue)' if want else ' (queue empty, all built or failed twice)')); sys.exit(1)
project = (re.sub(r'[^a-z0-9]+', '-', pick['name'].lower()).strip('-')[:40].strip('-') + '-concept')
os.makedirs(P('out', 'build'), exist_ok=True)
t = {'slug': pick['slug'], 'name': pick['name'].strip(), 'website': pick['website'], 'score': pick['score'], 'reach': pick['reach'],
     'rank': pick.get('rank'), 'project': project, 'gate': {'pages': pick.get('pages'), 'words': pick.get('words'), 'photos': pick.get('photos')}}
json.dump(t, open(P('out', 'build', 'target.json'), 'w', encoding='utf-8'), indent=1)
print(f"Building #{t['rank']} {t['name']} ({t['website']}) as {project}")
print(f"::notice::Building {t['name']} -> {project}")
