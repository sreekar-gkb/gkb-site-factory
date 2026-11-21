"""Record a build and write the Issue body.

Usage: python build/record.py <passed|failed> [live_url] [repo]
passed: appends to data/redesigned.json, registry/fingerprints.json and registry/DESIGN_REGISTRY.md,
        saves before/after screenshots + verification report under reports/<project>/
failed: counts the attempt in data/build_attempts.json (a site is skipped after 2 failures)
Always writes out/build/issue.md.
"""
import json, os, sys, shutil, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *p: os.path.join(ROOT, *p)
load = lambda p, d: json.load(open(p, encoding='utf-8')) if os.path.exists(p) else d
status = sys.argv[1]
url = sys.argv[2] if len(sys.argv) > 2 else ''
repo = sys.argv[3] if len(sys.argv) > 3 else ''
T = load(P('out', 'build', 'target.json'), {})
log = load(P('out', 'build', 'make-log.json'), {})
checks = load(P('out', 'build', 'verify.json'), [])
usage = load(P('out', 'build', 'llm-usage.json'), {})
harvest = load(P('out', 'build', 'harvest-report.json'), {})
brief = log.get('brief', {})
today = datetime.date.today().isoformat()
proj = T.get('project', 'unknown')
rep = P('reports', proj)
os.makedirs(rep, exist_ok=True)
for f in ('before.jpg', 'after.jpg', 'after-phone.jpg'):
    if os.path.exists(P('out', 'build', f)):
        shutil.copy(P('out', 'build', f), os.path.join(rep, f))

rows = '\n'.join(f"| {'✅' if c['pass'] else '❌'} | {c['check']} | {str(c['details'])[:300].replace('|', '/')} |" for c in checks)
hs = harvest.get('summary', {})
him = harvest.get('images', {})
L = []
if status == 'passed':
    L += [f"## {T.get('name')}: live", '', f"**Live site:** {url}", f"**Code:** https://github.com/{repo} (private)", f"**Original site:** {T.get('website')}", '']
else:
    san = harvest.get('sanity', {})
    if san and not san.get('ok', True):
        L += [f"## {T.get('name')}: NOT published (harvest incomplete)", '',
              'The harvester could not collect the full site, so the build stopped before any design work: ' + '; '.join(san.get('problems', [])) + '.', '']
    elif log.get('stopped', '').startswith('free model limits'):
        L += [f"## {T.get('name')}: NOT published (paused)", '', 'The build stopped because the free model limits for today were used up. Nothing was deployed; it can be re-run tomorrow. ' + log['stopped'][:300], '']
    elif log.get('stopped'):
        L += [f"## {T.get('name')}: NOT published (stopped)", '', 'The build stopped before the site was finished, so nothing was deployed: ' + log['stopped'][:600], '']
    else:
        L += [f"## {T.get('name')}: NOT published", '', 'The site was built but did not pass every check after the fix rounds, so nothing was deployed.', '']
L += [f"Queue rank #{T.get('rank')} · audit score {T.get('score')} · reach {T.get('reach')}", '',
      '| Before (their current site) | After (concept) |', '|---|---|',
      f"| ![before](../blob/main/reports/{proj}/before.jpg?raw=true) | ![after](../blob/main/reports/{proj}/after.jpg?raw=true) |", '',
      f"Phone: ![phone](../blob/main/reports/{proj}/after-phone.jpg?raw=true)", '',
      '### Content carried over', '',
      f"- Pages: {hs.get('pages')} · text blocks: {hs.get('text_blocks')} · words: {hs.get('words')} · logo: {'yes' if hs.get('logo') else 'no'}",
      f"- Images: {him.get('found')} found on the old site, {him.get('saved')} unique saved, {him.get('merged_duplicates')} visual duplicates merged, "
      f"{him.get('too_small')} icons under 100px skipped, {len(him.get('failed', []))} could not be downloaded from the old site",
      ] + ([f"- Note: {harvest['truncated']}"] if harvest.get('truncated') else []) + [
      '', '### Design', '',
      f"- Palette: {brief.get('palette_name')} {json.dumps(brief.get('palette', {}))}",
      f"- Typefaces: {brief.get('typefaces', {}).get('display')} + {brief.get('typefaces', {}).get('body')}",
      f"- Hero: {brief.get('hero')}", f"- 3D: {brief.get('three_d')}", f"- Interaction: {brief.get('interaction')}",
      f"- Layout: {brief.get('layout')} · Motion: {brief.get('motion')} · Navigation: {brief.get('navigation')} · Close: {brief.get('close')}",
      '- Uniqueness: ' + '; '.join('vs %s: %s/9 different' % (u['vs'], u['different']) for u in brief.get('uniqueness', [])),
      '', '### Verification', '', '| | Check | Details |', '|---|---|---|', rows or '| ❌ | build | did not reach runtime checks (see run log) |', '',
      f"Fix rounds used: {len(log.get('rounds', [])) - 1 if log.get('rounds') else 0} · fixes: {len(log.get('fixes', []))}",
      f"Models: {json.dumps(usage.get('by_model', {}))} · total requests {usage.get('requests', 0)}", '',
      'Every page carries the "Unofficial redesign concept by GKB Labs" strip and noindex. The enquiry form and chatbot store nothing.']
open(P('out', 'build', 'issue.md'), 'w', encoding='utf-8').write('\n'.join(L))
open(os.path.join(rep, 'verify.md'), 'w', encoding='utf-8').write('\n'.join(L))

attempts = load(P('data', 'build_attempts.json'), {})
a = attempts.setdefault(T.get('slug', proj), {'failed': 0, 'passed': 0})
a['last'] = today
if status == 'passed':
    a['passed'] += 1
    red = load(P('data', 'redesigned.json'), [])
    from urllib.parse import urlparse
    red.append({'name': T['name'], 'domain': urlparse(T['website']).netloc.lower().removeprefix('www.'), 'slug_hint': T['slug'],
                'repo': repo, 'url': url, 'built_on': today})
    json.dump(red, open(P('data', 'redesigned.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    fp = load(P('registry', 'fingerprints.json'), [])
    pal = brief.get('palette', {})
    fp.append({'site': T['name'], 'url': url,
               'palette': f"{brief.get('palette_name')}: " + ', '.join(f'{k} {v}' for k, v in pal.items()),
               'palette_hex': {'bg': pal.get('bg'), 'accent': pal.get('accent')},
               'typefaces': f"{brief.get('typefaces', {}).get('display')} + {brief.get('typefaces', {}).get('body')}",
               **{k: brief.get(k) for k in ('hero', 'three_d', 'interaction', 'layout', 'motion', 'navigation', 'close')}})
    json.dump(fp, open(P('registry', 'fingerprints.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    md = open(P('registry', 'DESIGN_REGISTRY.md'), encoding='utf-8').read()
    cell = lambda s: str(s or '').replace('|', '/').replace('\n', ' ')
    row = f"| {len(fp)} | {cell(T['name'])} | {cell(fp[-1]['palette'])} | {cell(fp[-1]['typefaces'])} | " + ' | '.join(cell(brief.get(k)) for k in ('hero', 'three_d', 'interaction', 'layout', 'motion', 'navigation', 'close')) + ' |'
    marker = '\n## Directions already used'
    md = md.replace(marker, row + '\n' + marker, 1) if marker in md else md + '\n' + row + '\n'
    open(P('registry', 'DESIGN_REGISTRY.md'), 'w', encoding='utf-8').write(md)
else:
    a['failed'] += 1
json.dump(attempts, open(P('data', 'build_attempts.json'), 'w', encoding='utf-8'), indent=1)
print(f"recorded: {status} {url}")
