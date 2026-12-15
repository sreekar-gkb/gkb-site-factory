// The factory's clock. GitHub drops scheduled workflow runs under load (7 Dec 2026: 2 of 12 scheduled Daily site runs
// started, the 8 Dec 06:00 IST run never did, the live check started 9 hours late), so the schedule lives here, in a
// Cloudflare Worker Cron Trigger, and starts each workflow through GitHub's API (workflow_dispatch). The workflows then
// behave exactly as their own schedule made them (daily-site.yml input "trigger").
// Needs one secret, GITHUB_TOKEN: a fine-grained token for this repository only, with Actions: Read and write.
// No public address (workers_dev = false): nothing can start a run from outside.
const REPO = 'sreekar-gkb/gkb-site-factory';

// Cron (UTC) -> workflows to start. Same times as the workflows' old GitHub schedules.
// KEEP IN STEP with the crons in wrangler.toml ([triggers]) — a cron with no entry here throws.
const JOBS = {
  '30 0 * * *': [['daily-site.yml', { trigger: 'daily' }]],          // 06:00 IST: the day's run
  '30 2-22/2 * * *': [['daily-site.yml', { trigger: 'retry' }]],     // every 2 hours: resume or finish the day
  '0 3 * * *': [['check-live.yml', {}]],                              // 08:30 IST: every live site checked
};

async function dispatch(env, workflow, inputs) {
  const url = `https://api.github.com/repos/${REPO}/actions/workflows/${workflow}/dispatches`;
  // One retry after a minute: GitHub's API can be briefly unavailable too.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'gkb-site-factory-scheduler' },
      body: JSON.stringify({ ref: 'main', inputs }),
    });
    if (r.status === 204) { console.log(`started ${workflow} ${JSON.stringify(inputs)}`); return; }
    const why = `${workflow}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`;
    if (attempt === 2 || r.status === 401 || r.status === 403 || r.status === 404 || r.status === 422) throw new Error(why);
    console.log(`${why}: trying again in a minute`);
    await new Promise(res => setTimeout(res, 60000));
  }
}

// A dispatch failure used to be visible only in Cloudflare logs: if GitHub's API or the workflow inputs
// drift (e.g. "trigger" renamed), the factory stops silently. Post to ALERT_WEBHOOK_URL when configured
// (any endpoint accepting JSON {text, workflow, cron, error}); without it, the throw still fails the
// invocation so Cloudflare's own error alerting sees it.
async function alert(env, workflow, cron, error) {
  console.error(`dispatch failed for ${workflow} (cron ${cron}): ${error.message}`);
  if (!env.ALERT_WEBHOOK_URL) return;
  try {
    await fetch(env.ALERT_WEBHOOK_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `gkb-site-factory scheduler: could not start ${workflow} (cron ${cron}): ${error.message}`, workflow, cron, error: String(error.message).slice(0, 500) }),
    });
  } catch (e) { console.error(`alert webhook itself failed: ${e.message}`); }
}

export default {
  async scheduled(event, env) {
    const jobs = JOBS[event.cron];
    if (!jobs) throw new Error(`no job for cron "${event.cron}"`);
    for (const [workflow, inputs] of jobs) {
      try { await dispatch(env, workflow, inputs); }
      catch (e) { await alert(env, workflow, event.cron, e); throw e; }
    }
  },
};
