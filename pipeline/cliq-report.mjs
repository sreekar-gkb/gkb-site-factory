// Tells the Zoho Cliq channel how a run ended (pipeline/notify-cliq.mjs sends it; nothing is sent without its secrets).
//   node pipeline/cliq-report.mjs daily     after Daily site: out/build/status.json + target.json
//   node pipeline/cliq-report.mjs restyle   after Restyle a live site: out/restyle/<project>/status.json per project
// Env: ISSUE_URL (the run's report Issue, optional), RUN_URL. The live check messages from pipeline/live-repair.mjs.
import fs from 'node:fs';
import { sendCliq } from './notify-cliq.mjs';

const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const mode = process.argv[2];
const links = [process.env.ISSUE_URL && `Report: ${process.env.ISSUE_URL}`, process.env.RUN_URL && `Run: ${process.env.RUN_URL}`].filter(Boolean);
const short = s => String(s || '').replace(/\s+/g, ' ').slice(0, 300);
const lines = [];

if (mode === 'daily') {
  const s = read('out/build/status.json') || {}, T = read('out/build/target.json') || s.target;
  if (!T) lines.push('⚠️ *Daily site run* stopped before a business was picked.', s.why && `Why: ${short(s.why)}`);
  else if (s.outcome === 'live') lines.push(`✅ *Site of the day: ${T.name}* is live`, s.live,
    `Their site: ${T.website}${T.score != null ? ` (audit score ${T.score}/100)` : ''}`, 'The email draft is in the report: approve and send it yourself.');
  else lines.push(`❌ *Site of the day: ${T.name}*: ${s.outcome || 'stopped'}`, s.why && `Stopped at: ${short(s.why)}`,
    /Deploy to Cloudflare Pages failed/.test(s.why || '') && 'A retry from the deploy step starts now.');
  if (s.attempts?.length > 1) lines.push(`Tried today: ${s.attempts.map(a => `${a.name} (${a.outcome})`).join(', ')}`);
} else if (mode === 'restyle') {
  const dirs = fs.existsSync('out/restyle') ? fs.readdirSync('out/restyle').filter(d => fs.existsSync(`out/restyle/${d}/status.json`)) : [];
  if (!dirs.length) lines.push(`⚠️ *Restyle ${process.env.PROJECT || ''}* (${process.env.CHANGE || ''}) stopped early.`);
  for (const d of dirs) {
    const s = read(`out/restyle/${d}/status.json`) || {}, name = read(`out/restyle/${d}/target.json`)?.name || d;
    lines.push(s.outcome === 'live' ? `✅ *Restyle: ${name}* is live again\n${s.live}`
      : `${/^checked/.test(s.outcome || '') ? 'ℹ️' : '❌'} *Restyle: ${name}*: ${s.outcome || 'stopped'}${s.why ? `\nStopped at: ${short(s.why)}` : ''}`);
  }
  lines.unshift(`Restyle (${process.env.CHANGE || 'change'})`);
} else { console.log('Usage: node pipeline/cliq-report.mjs daily|restyle'); process.exit(0); }

await sendCliq([...lines, ...links].filter(Boolean).join('\n'));
