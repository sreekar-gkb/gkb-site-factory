// After the daily check of a live site (.github/workflows/check-live.yml): act on out/build/verify-live.json.
//   passes          close its open "live-check" Issue, if any (it was repaired)
//   fails, day 1    open an Issue and start a repair: Restyle a live site, change "rebuild", with the failed checks
//                   (FIX_CHECKS: repaired first by pipeline/repair.mjs, e.g. a slow live first screen gets a lighter
//                   hero), then every check, the Cloudflare preview check, deploy and the production check
//   fails, day 2    the rebuild did not fix it: a full redesign (change "redesign"), same checks (label repair-2)
//   fails, day 3    the Issue is marked needs-person; nothing more is started, so nothing loops
//   no kept harvest a rebuild is not possible: the Issue says so (needs-person)
// Each failing site, and each site that passes again with its Issue still open, is messaged in the Zoho Cliq channel
// (pipeline/notify-cliq.mjs; nothing is sent without CLIQ_WEBHOOK_TOKEN and CLIQ_CHANNEL). Routine passes are not.
// Env: GH_TOKEN, PROJECT, LIVE_URL, REPAIR (no = report only), CLIQ_*. Usage: node pipeline/live-repair.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { sendCliq } from './notify-cliq.mjs';

const { PROJECT: P, LIVE_URL: URL_ } = process.env;
const repairOn = process.env.REPAIR !== 'no';
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8' }).trim();
const v = (() => { try { return JSON.parse(fs.readFileSync('out/build/verify-live.json', 'utf8')); } catch { return null; } })();
const haveHarvest = fs.existsSync('out/build/site/site.json');
const title = `Live check: ${P}`;
const label = (name, color, description) => { try { gh('label', 'create', name, '--color', color, '--description', description); } catch { /* exists */ } };
if (repairOn) {
  label('live-check', 'D93F0B', 'Daily check of a live site');
  label('needs-person', 'B60205', 'Automatic repair did not fix it');
  label('repair-2', 'F9D0C4', 'Live check: redesign started');
}
const open = JSON.parse(gh('issue', 'list', '--label', 'live-check', '--state', 'open', '--search', `"${title}" in:title`, '--json', 'number,title,labels'))
  .filter(i => i.title === title);
const run = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;

if (v?.passed) {
  if (repairOn) for (const i of open) gh('issue', 'close', String(i.number), '--comment', `${URL_} passes every check again (${run}).`);
  console.log(`${P}: passes${open.length && repairOn ? `; closed #${open.map(i => i.number).join(', #')}` : ''}`);
  if (open.length) await sendCliq(`✅ *Live check: ${P}* passes every check again\n${URL_}\nRun: ${run}`);
  process.exit(0);
}

const results = v ? v.results.filter(r => !r.pass) : [];
const failed = v ? results.map(r => `- **${r.check}**${r.details ? `: ${String(r.details).slice(0, 300)}` : ''}`) : ['- the check did not run'];
const body = `${URL_} failed the daily check.\n\n${failed.join('\n')}\n\nRun: ${run}`;
// What failed, for the repair step (pipeline/restyle.mjs FIX_CHECKS: "check::details|check::details").
const fixChecks = results.map(r => `${r.check}::${String(r.details || '').replace(/[|\n]/g, ' ').slice(0, 300)}`).join('|').slice(0, 3000);
// One Cliq message per failing site: what failed and what happens next.
const cliq = next => sendCliq([`❌ *Live check: ${P}* failed`, URL_,
  ...(v ? results.slice(0, 6).map(r => `- ${r.check}${r.details ? `: ${String(r.details).replace(/\s+/g, ' ').slice(0, 120)}` : ''}`) : ['- the check did not run']),
  `Next: ${next}`, `Run: ${run}`].join('\n'));
const repair = change => gh('workflow', 'run', 'restyle-site.yml', '-f', `project=${P}`, '-f', `change=${change}`, '-f', 'deploy=yes', '-f', `fixes=${fixChecks}`);

if (!repairOn) {
  console.log(`${P}: failing (report only, no repair):\n${failed.join('\n')}`);
  await cliq('nothing (report-only run)');
} else if (open.length) {
  const i = open[0], has = n => i.labels.some(l => l.name === n);
  if (has('needs-person')) {
    gh('issue', 'comment', String(i.number), '--body', `Still failing.\n\n${body}`);
    console.log(`${P}: still failing (needs-person, #${i.number})`);
    await cliq(`needs a person (Issue #${i.number})`);
  } else if (!has('repair-2') && haveHarvest) {
    // Day 2: the rebuild did not fix it. A full redesign (new design, every check) before asking a person.
    repair('redesign');
    gh('issue', 'comment', String(i.number), '--body', `Still failing after the automatic rebuild: started a full redesign (Restyle a live site, change "redesign"). It deploys only when every check passes.\n\n${body}`);
    gh('issue', 'edit', String(i.number), '--add-label', 'repair-2');
    console.log(`${P}: still failing: redesign started (#${i.number})`);
    await cliq(`the rebuild did not fix it: a full redesign has started (Issue #${i.number})`);
  } else {
    gh('issue', 'comment', String(i.number), '--body', `Still failing after the automatic rebuild and redesign: needs a person.\n\n${body}`);
    gh('issue', 'edit', String(i.number), '--add-label', 'needs-person');
    console.log(`${P}: still failing; #${i.number} marked needs-person`);
    await cliq(`rebuild and redesign did not fix it: needs a person (Issue #${i.number})`);
  }
} else if (!haveHarvest) {
  gh('issue', 'create', '--title', title, '--label', 'live-check', '--label', 'needs-person', '--body', `${body}\n\nNo kept harvest for ${P} (release "harvests"), so it cannot be rebuilt automatically.`);
  console.log(`${P}: failing, no kept harvest: Issue opened (needs-person)`);
  await cliq('no kept harvest, so it cannot be rebuilt automatically: needs a person');
} else {
  repair('rebuild');
  gh('issue', 'create', '--title', title, '--label', 'live-check', '--body', `${body}\n\nStarted an automatic repair (Restyle a live site, change "rebuild", with these failed checks repaired first). It deploys only when every check passes, on the preview and on production. Tomorrow's check closes this Issue if it worked; if not, a full redesign follows, then a person.`);
  console.log(`${P}: failing: repair started, Issue opened`);
  await cliq('an automatic rebuild has started; it deploys only when every check passes');
}
