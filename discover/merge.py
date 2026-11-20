"""Merge new Maps + OSM finds into data/discovered.json, never duplicating a business we already have.

Already-known = the original 372 (data/businesses.json) + everything in data/discovered.json.
A find is a duplicate if ANY of these match a known business:
  1. Google place_id
  2. own website domain (builder / listing / social domains are shared, so they are not used as keys)
  3. phone number (last 10 digits)
  4. normalised name (letters and digits only)
Only interior / design / kitchen / renovation businesses are kept (same rule as the original study).
Writes out/discovery.md (Issue body).
"""
import json, os, re, datetime
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *p: os.path.join(ROOT, *p)
load = lambda p, d: json.load(open(p, encoding='utf-8')) if os.path.exists(p) else d

RELEVANT = re.compile(r'interior|design|kitchen|furniture|renovat|remodel|architect|carpent|decorat|contractor|wardrobe|modular|false ceiling', re.I)
BUILDERS = re.compile(r'(business\.site|grexa\.site|wixsite\.com|weebly\.com|blogspot\.|wordpress\.com|sites\.google\.com|godaddysites\.com|'
                      r'webnode\.|jimdosite\.|yolasite\.com|lovable\.app|pages\.dev|onrender\.com|vercel\.app|netlify\.app|linktr\.ee|'
                      r'instagram\.com|facebook\.com|justdial\.com|indiamart\.com|houzz\.|sulekha\.com|nobroker\.in|square\.site|mystrikingly\.com|ueni\.com|'
                      r'ueniweb\.com|odoo\.com|000webhostapp\.com|business\.google\.com|youtube\.com|youtu\.be|wa\.me|whatsapp\.com)', re.I)
CHAINS = re.compile(r'livspace|homelane|designcafe|decorpot|bonito\.in|interiorcompany|dlifeinteriors|homzinterio|haecker|ebco\.in|wurfel|'
                    r'kuche7|tuskerkitchens|dreammodular|aertsen|easykitchens|hettich|asianpaints', re.I)

def domain(u):
    u = (u or '').strip()
    if not u: return ''
    if not re.match(r'^https?://', u): u = 'http://' + u
    return urlparse(u).netloc.lower().removeprefix('www.')

def kind(u):
    if not u: return 'none'
    if CHAINS.search(u): return 'chain/brand platform'
    if BUILDERS.search(u): return 'builder/listing'
    return 'own-domain'

phone10 = lambda p: re.sub(r'\D', '', p or '')[-10:]
nname = lambda n: re.sub(r'[^a-z0-9]', '', (n or '').lower())

original = load(P('data', 'businesses.json'), [])
discovered = load(P('data', 'discovered.json'), [])
known = {'pid': set(), 'dom': set(), 'tel': set(), 'name': set()}
def remember(r):
    if r.get('place_id'): known['pid'].add(r['place_id'])
    d = r.get('website_domain') or domain(r.get('website'))
    if d and kind(r.get('website')) == 'own-domain': known['dom'].add(d)
    t = phone10(r.get('phone'))
    if len(t) == 10: known['tel'].add(t)
    if nname(r.get('name')): known['name'].add(nname(r['name']))
for r in original + discovered: remember(r)

def dup_reason(r):
    if r.get('place_id') and r['place_id'] in known['pid']: return 'place_id'
    d = domain(r.get('website'))
    if d and kind(r.get('website')) == 'own-domain' and d in known['dom']: return 'domain'
    t = phone10(r.get('phone'))
    if len(t) == 10 and t in known['tel']: return 'phone'
    if nname(r.get('name')) in known['name']: return 'name'
    return None

maps = load(P('out', 'maps', 'results.json'), [])
osm = load(P('out', 'osm', 'results.json'), [])
new, dups, irrelevant = [], {'place_id': 0, 'domain': 0, 'phone': 0, 'name': 0}, 0
for r in maps + osm:
    cat_text = ' '.join(r.get('lines', [])[:4]) + ' ' + r.get('category', '') + ' ' + r.get('name', '')
    if not RELEVANT.search(cat_text):
        irrelevant += 1; continue
    why = dup_reason(r)
    if why:
        dups[why] += 1; continue
    w = r.get('website', '')
    rec = {
        'name': r['name'], 'website': w, 'website_domain': domain(w), 'website_kind': kind(w),
        'phone': r.get('phone', ''), 'rating': r.get('rating', ''), 'review_count': r.get('review_count', ''),
        'place_id': r.get('place_id', ''), 'osm_id': r.get('osm_id', ''),
        'maps_url': r.get('maps_place_url', ''), 'details': r.get('lines') or r.get('address', ''),
        'found_by': r['found_by'], 'found_at': r['found_at'], 'audit_status': 'pending' if kind(w) == 'own-domain' else 'not a target',
    }
    new.append(rec); remember(rec)

discovered += new
json.dump(discovered, open(P('data', 'discovered.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)

queries = load(P('data', 'discovery_queries.json'), [])
ran = [q for q in queries if q.get('done_at') and q['done_at'][:10] == datetime.date.today().isoformat()]
blocked = load(P('out', 'maps', 'blocked.json'), None)
own = [r for r in new if r['website_kind'] == 'own-domain']
L = []
if blocked:
    L += [f"> **Google Maps blocked this run** (CAPTCHA / unusual-traffic page on \"{blocked['query']}\"). The run stopped without retrying. "
          'If this repeats, switch Maps discovery to the Places API (needs a Google Cloud key).', '']
L += [f"**{len(new)} new businesses** found ({len(own)} with their own website, queued for audit). "
      f"Skipped {sum(dups.values())} already known (place_id {dups['place_id']}, domain {dups['domain']}, phone {dups['phone']}, name {dups['name']}) "
      f"and {irrelevant} not interior-related.", '',
      f"Searches this run: {', '.join(repr(q['q']) for q in ran) or 'none'} · OSM results: {len(osm)} · "
      f"Searches left in the plan: {sum(1 for q in queries if not q.get('done_at'))}/{len(queries)}", '',
      f"Total known businesses: {len(original) + len(discovered)} ({len(original)} original + {len(discovered)} discovered)", '']
if new:
    L += ['| Business | Website | Rating | Reviews | Found by |', '|---|---|---|---|---|']
    for r in new:
        L.append(f"| {r['name'].replace('|', '/')} | {r['website'] or '-'} | {r['rating'] or '-'} | {r['review_count'] or '-'} | {r['found_by']} |")
open(P('out', 'discovery.md'), 'w', encoding='utf-8').write('\n'.join(L))
print(f'{len(new)} new ({len(own)} own-domain); duplicates {dups}; irrelevant {irrelevant}')
