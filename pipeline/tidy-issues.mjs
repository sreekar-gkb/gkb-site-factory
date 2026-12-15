// Keeps the repository's open Issues to the ones that need someone (run at the end of the Daily site, Restyle and
// Check live sites workflows). Every close gets a comment saying why.
//   "Site of the day ...: live"     stays open, labelled awaiting-approval: it holds the email draft for approval
//                                   (an older live report of the same business is closed as superseded)
//   "Site of the day ...: <other>"  closed when that business went live since, has a newer report, or was given up
//                                   (failed twice); the newest open failure stays until a retry settles it
//   "Restyle ...: <project>"        closed when it went live (or was only checked) or a newer restyle of the same
//                                   site exists; the newest failed one stays open until a later restyle settles it
//   "Live check: ..."               left alone (pipeline/live-repair.mjs opens and closes those)
// Env: GH_TOKEN. Usage: node pipeline/tidy-issues.mjs [--dry]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { attemptState } from './lib/code-fp.mjs';

const dry = process.argv.includes('--dry');
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8' }).trim();
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const live = read('data/redesigned.json', []), attempts = read('data/build_attempts.json', {}), queue = read('data/queue.json', {}).queue || [];
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const isLive = name => live.some(r => norm(r.name) === norm(name));
const givenUp = name => { const q = queue.find(r => norm(r.name) === norm(name)); return q && attemptState(attempts[q.slug]).givenUp; };

const issues = JSON.parse(gh('issue', 'list', '--state', 'open', '--limit', '200', '--json', 'number,title,body,labels'))
  .sort((a, b) => a.number - b.number);
const close = (i, why) => { console.log(`close #${i.number} ${i.title}: ${why}`); if (!dry) gh('issue', 'close', String(i.number), '--comment', why); };
try { if (!dry) gh('label', 'create', 'awaiting-approval', '--color', 'FBCA04', '--description', 'Live site: the email draft waits for approval'); } catch { /* exists */ }

// Site of the day reports.
const daily = issues.map(i => ({ ...i, m: /^Site of the day (\d{4}-\d\d-\d\d): (.+): ([^:]+)$/.exec(i.title) })).filter(i => i.m);
for (const i of daily) {
  const [, , name, outcome] = i.m;
  const newer = daily.filter(j => j.m[2] === name && j.number > i.number);
  if (outcome === 'live') {
    const newerLive = newer.find(j => j.m[3] === 'live');
    if (newerLive) close(i, `Superseded by #${newerLive.number} (a newer live report of ${name}).`);
    else if (!i.labels.some(l => l.name === 'awaiting-approval')) { console.log(`label #${i.number} awaiting-approval`); if (!dry) gh('issue', 'edit', String(i.number), '--add-label', 'awaiting-approval'); }
  } else if (isLive(name)) close(i, `${name} is live now (see its live report): this ${outcome} run is settled.`);
  else if (newer.length) close(i, `Superseded by #${newer.at(-1).number}, a newer run for ${name}.`);
  else if (givenUp(name)) close(i, `${name} was given up under the current code and taken out of the queue (data/build_attempts.json).`);
}

// Restyle reports: outcome from the first line of the body ("## Restyle <name>: <outcome>").
const restyles = issues.map(i => ({ ...i, m: /^Restyle (\d{4}-\d\d-\d\d): (\S+) \((.*)\)$/.exec(i.title), outcome: (/^## Restyle .*: (.+)$/m.exec(i.body || '') || [])[1] || '' })).filter(i => i.m);
for (const i of restyles) {
  const newer = restyles.filter(j => j.m[2] === i.m[2] && j.number > i.number);
  if (/^live|^checked/.test(i.outcome)) close(i, `Restyle finished: ${i.outcome}.`);
  else if (newer.length) close(i, `Superseded by #${newer.at(-1).number}, a newer restyle of ${i.m[2]}.`);
}
