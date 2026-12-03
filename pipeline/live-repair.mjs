// After the daily check of a live site (.github/workflows/check-live.yml): act on out/build/verify-live.json.
//   passes          close its open "live-check" Issue, if any (it was repaired)
//   fails, first    open an Issue with what failed and start an automatic rebuild (Restyle a live site, change
//                   "rebuild": current kit and content code, every check, preview check, deploy, production check)
//   fails again     the rebuild did not fix it (the Issue is still open): no new rebuild, the Issue is marked
//                   needs-person so nothing loops
//   no kept harvest a rebuild is not possible: the Issue says so (needs-person)
// Env: GH_TOKEN, PROJECT, LIVE_URL. Usage: node pipeline/live-repair.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const { PROJECT: P, LIVE_URL: URL_ } = process.env;
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8' }).trim();
const v = (() => { try { return JSON.parse(fs.readFileSync('out/build/verify-live.json', 'utf8')); } catch { return null; } })();
const haveHarvest = fs.existsSync('out/build/site/site.json');
const title = `Live check: ${P}`;
try { gh('label', 'create', 'live-check', '--color', 'D93F0B', '--description', 'Daily check of a live site'); } catch { /* exists */ }
try { gh('label', 'create', 'needs-person', '--color', 'B60205', '--description', 'Automatic repair did not fix it'); } catch { /* exists */ }
const open = JSON.parse(gh('issue', 'list', '--label', 'live-check', '--state', 'open', '--search', `"${title}" in:title`, '--json', 'number,title,labels'))
  .filter(i => i.title === title);
const run = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;

if (v?.passed) {
  for (const i of open) gh('issue', 'close', String(i.number), '--comment', `${URL_} passes every check again (${run}).`);
  console.log(`${P}: passes${open.length ? `; closed #${open.map(i => i.number).join(', #')}` : ''}`);
  process.exit(0);
}

const failed = v ? v.results.filter(r => !r.pass).map(r => `- **${r.check}**${r.details ? `: ${String(r.details).slice(0, 300)}` : ''}`) : ['- the check did not run'];
const body = `${URL_} failed the daily check.\n\n${failed.join('\n')}\n\nRun: ${run}`;
if (open.length) {
  // Still open from an earlier day: the automatic rebuild ran and did not fix it. Stop and ask a person.
  gh('issue', 'comment', String(open[0].number), '--body', `Still failing after the automatic rebuild: needs a person.\n\n${body}`);
  gh('issue', 'edit', String(open[0].number), '--add-label', 'needs-person');
  console.log(`${P}: still failing; #${open[0].number} marked needs-person`);
} else if (!haveHarvest) {
  gh('issue', 'create', '--title', title, '--label', 'live-check', '--label', 'needs-person', '--body', `${body}\n\nNo kept harvest for ${P} (release "harvests"), so it cannot be rebuilt automatically.`);
  console.log(`${P}: failing, no kept harvest: Issue opened (needs-person)`);
} else {
  gh('workflow', 'run', 'restyle-site.yml', '-f', `project=${P}`, '-f', 'change=rebuild', '-f', 'deploy=yes');
  gh('issue', 'create', '--title', title, '--label', 'live-check', '--body', `${body}\n\nStarted an automatic rebuild (Restyle a live site, change "rebuild"). It deploys only when every check passes, on the preview and on production. Tomorrow's check closes this Issue if it worked.`);
  console.log(`${P}: failing: rebuild started, Issue opened`);
}
