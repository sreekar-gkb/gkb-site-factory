"""OpenStreetMap supplement: interior / architecture businesses in Hyderabad tagged in OSM.

One Overpass API request per run, and only if the last one was over 7 days ago (OSM data changes slowly;
this keeps us well inside the Overpass usage policy). Writes out/osm/results.json.
Data (c) OpenStreetMap contributors, ODbL.
"""
import json, os, sys, time, urllib.request, urllib.parse, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STAMP = os.path.join(ROOT, 'data', 'osm_last_run.txt')
os.makedirs(os.path.join(ROOT, 'out', 'osm'), exist_ok=True)
out_path = os.path.join(ROOT, 'out', 'osm', 'results.json')

if os.path.exists(STAMP):
    last = datetime.datetime.fromisoformat(open(STAMP).read().strip())
    if (datetime.datetime.now(datetime.timezone.utc) - last).days < 7:
        print(f'OSM: skipped (last query {last:%Y-%m-%d}, runs at most weekly)')
        json.dump([], open(out_path, 'w')); sys.exit(0)

BBOX = '17.20,78.20,17.62,78.70'  # Greater Hyderabad
Q = f"""[out:json][timeout:90];
(
  nwr["shop"="interior_decoration"]({BBOX});
  nwr["shop"="kitchen"]({BBOX});
  nwr["craft"="interior_work"]({BBOX});
  nwr["office"="architect"]({BBOX});
  nwr["name"~"interior|modular kitchen|wardrobe",i]({BBOX});
);
out center tags;"""
data, errs = None, []
for endpoint in ('https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'):
    req = urllib.request.Request(endpoint, data=urllib.parse.urlencode({'data': Q}).encode(),
                                 headers={'User-Agent': 'gkb-site-factory/1.0 (low-volume weekly research query)',
                                          'Accept': 'application/json, */*',
                                          'Content-Type': 'application/x-www-form-urlencoded'})
    try:
        data = json.load(urllib.request.urlopen(req, timeout=120)); break
    except Exception as e:
        errs.append(f'{endpoint}: {e}'); time.sleep(10)
if data is None:
    print(f'OSM: request failed ({"; ".join(errs)}); will try again next run')
    json.dump([], open(out_path, 'w')); sys.exit(0)

rows = []
for el in data.get('elements', []):
    t = el.get('tags', {})
    if not t.get('name'):
        continue
    rows.append({
        'name': t['name'],
        'website': t.get('website') or t.get('contact:website') or t.get('url') or '',
        'phone': t.get('phone') or t.get('contact:phone') or t.get('mobile') or '',
        'email': t.get('email') or t.get('contact:email') or '',
        'address': ', '.join(v for k, v in t.items() if k.startswith('addr:')),
        'category': t.get('shop') or t.get('craft') or t.get('office') or '',
        'osm_id': f"{el['type']}/{el['id']}",
        'lat': el.get('lat') or el.get('center', {}).get('lat'),
        'lng': el.get('lon') or el.get('center', {}).get('lon'),
        'found_by': 'OpenStreetMap (Overpass)',
        'found_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    })
json.dump(rows, open(out_path, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
open(STAMP, 'w').write(datetime.datetime.now(datetime.timezone.utc).isoformat())
print(f'OSM: {len(rows)} named places ({sum(1 for r in rows if r["website"])} with a website)')
