// One run at a time for the Daily site and Restyle workflows (both write the registry), first come first served.
// GitHub's own concurrency queue keeps only ONE waiting run and cancels it when another arrives (a retry schedule
// silently dropped a queued resume), so the workflows wait here instead: this job polls until no run of either
// workflow that was created before this one is still going. Every run gets its turn; none is cancelled.
// Env: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID; MAX_WAIT_MIN (default 330). Usage: node pipeline/wait-turn.mjs
const WORKFLOWS = ['daily-site.yml', 'restyle-site.yml'];
const { GH_TOKEN, GITHUB_REPOSITORY: REPO, GITHUB_RUN_ID: ME } = process.env;
const MAX_WAIT_MIN = Number(process.env.MAX_WAIT_MIN || 330), POLL_S = Number(process.env.POLL_S || 60);
// A run older than this cannot still be working (wait limit + job limit): ignore it rather than wait on a ghost.
const STALE_H = 9;

const api = async p => {
  const r = await fetch(`https://api.github.com/repos/${REPO}/${p}`, { headers: { Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error(`GitHub API ${r.status} on ${p}`);
  return r.json();
};
const me = await api(`actions/runs/${ME}`);
const mine = [Date.parse(me.created_at), me.id];
const before = r => { const c = Date.parse(r.created_at); return c < mine[0] || (c === mine[0] && r.id < mine[1]); };

const t0 = Date.now();
for (let shown = ''; ;) {
  let ahead = [];
  try {
    for (const w of WORKFLOWS) {
      // Paginate until every run created before ours has been seen (runs are newest-first): a burst of short
      // newer runs must not push a still-running earlier run past the first page and break the FIFO order.
      for (let page = 1; page <= 10; page++) {
        const { workflow_runs = [] } = await api(`actions/workflows/${w}/runs?per_page=100&page=${page}`);
        if (!workflow_runs.length) break;
        ahead.push(...workflow_runs.filter(r => r.id !== me.id && r.status !== 'completed' && before(r) && Date.now() - Date.parse(r.created_at) < STALE_H * 3600e3));
        if (Date.parse(workflow_runs[workflow_runs.length - 1].created_at) < mine[0]) break;
      }
    }
  } catch (e) { console.log(`${e.message}: checking again`); ahead = null; }
  if (ahead && !ahead.length) { console.log(`Our turn (waited ${Math.round((Date.now() - t0) / 60000)} min)`); break; }
  if (ahead) {
    const list = ahead.map(r => `${r.name} #${r.run_number} (${r.event}, ${r.status})`).join(', ');
    if (list !== shown) { console.log(`Waiting for: ${list}`); shown = list; }
  }
  if (Date.now() - t0 > MAX_WAIT_MIN * 60000) { console.log(`::error::Still waiting after ${MAX_WAIT_MIN} min: giving up (a failed Daily site run is resumed by the next scheduled run)`); process.exit(1); }
  await new Promise(r => setTimeout(r, POLL_S * 1000));
}
