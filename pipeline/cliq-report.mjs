// Posts a new site's link to the Zoho Cliq channel, and nothing else (15 Dec 2026: the channel holds success links
// only, each once). A run that did not deploy sends nothing; a restyle redeploys a link already posted, so it sends
// nothing either. pipeline/notify-cliq.mjs sends it; nothing is sent without its secrets. Failures and details stay
// in the run's GitHub Issue.
//   node pipeline/cliq-report.mjs daily     after Daily site: out/build/status.json + target.json
//   node pipeline/cliq-report.mjs restyle   after Restyle a live site: sends nothing (its link is already in the channel)
//   node pipeline/cliq-report.mjs all       every live site and its link (registry/kit-sites.json)
import fs from 'node:fs';
import { sendCliq } from './notify-cliq.mjs';

const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const short = s => String(s || '').replace(/\s+/g, ' ').slice(0, 200);
const mode = process.argv[2];
const lines = [];

if (mode === 'daily') {
  const s = read('out/build/status.json') || {}, T = read('out/build/target.json') || s.target;
  if (s.outcome === 'live' && s.live) lines.push(`✅ *Site of the day: ${T?.name || 'site'}*`, s.live);
  else console.log(`Cliq: not live${s.why ? ` (${short(s.why)})` : ''}, nothing sent`);
} else if (mode === 'restyle') {
  console.log('Cliq: a restyle keeps the same link, already posted: nothing sent');
} else if (mode === 'all') {
  const live = (read('registry/kit-sites.json') || []).filter(x => x.url);
  lines.push(`*All live sites (${live.length})*`, ...live.map((x, i) => `${i + 1}. ${x.name}: ${x.url}`));
} else { console.log('Usage: node pipeline/cliq-report.mjs daily|restyle|all'); process.exit(0); }

if (lines.length) await sendCliq(lines.filter(Boolean).join('\n'));
