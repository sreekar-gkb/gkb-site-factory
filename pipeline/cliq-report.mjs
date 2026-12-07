// Tells the Zoho Cliq channel how a run ended, in one or two lines: the site and its link (pipeline/notify-cliq.mjs
// sends it; nothing is sent without its secrets). Details stay in the run's GitHub Issue.
//   node pipeline/cliq-report.mjs daily     after Daily site: out/build/status.json + target.json
//   node pipeline/cliq-report.mjs restyle   after Restyle a live site: out/restyle/<project>/status.json per project
//   node pipeline/cliq-report.mjs all       every live site and its link (registry/kit-sites.json)
// The live check messages from pipeline/live-repair.mjs.
import fs from 'node:fs';
import { sendCliq } from './notify-cliq.mjs';

const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const short = s => String(s || '').replace(/\s+/g, ' ').slice(0, 200);
const mode = process.argv[2];
const lines = [];

if (mode === 'daily') {
  const s = read('out/build/status.json') || {}, T = read('out/build/target.json') || s.target;
  if (s.outcome === 'live') lines.push(`✅ *Site of the day: ${T?.name || 'site'}*`, s.live);
  else lines.push(`❌ *Site of the day: ${T?.name || 'no site picked'}*: not live${s.why ? ` (${short(s.why)})` : ''}`);
} else if (mode === 'restyle') {
  const dirs = fs.existsSync('out/restyle') ? fs.readdirSync('out/restyle').filter(d => fs.existsSync(`out/restyle/${d}/status.json`)) : [];
  if (!dirs.length) lines.push(`❌ *Restyle: ${process.env.PROJECT || 'site'}*: stopped early`);
  for (const d of dirs) {
    const s = read(`out/restyle/${d}/status.json`) || {}, name = read(`out/restyle/${d}/target.json`)?.name || d;
    if (s.outcome === 'live') lines.push(`✅ *Restyle: ${name}*`, s.live);
    else if (!/^checked/.test(s.outcome || '')) lines.push(`❌ *Restyle: ${name}*: not live${s.why ? ` (${short(s.why)})` : ''}`);
  }
} else if (mode === 'all') {
  const live = (read('registry/kit-sites.json') || []).filter(x => x.url);
  lines.push(`*All live sites (${live.length})*`, ...live.map((x, i) => `${i + 1}. ${x.name}: ${x.url}`));
} else { console.log('Usage: node pipeline/cliq-report.mjs daily|restyle|all'); process.exit(0); }

if (lines.length) await sendCliq(lines.filter(Boolean).join('\n'));
