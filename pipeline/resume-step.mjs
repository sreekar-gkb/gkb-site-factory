// Scheduled runs resume the last failed Daily site run instead of starting over (daily-site.yml).
// Reads that run's status.json and prints the step to resume from (content, spec, build, deploy), or nothing
// when it is not worth resuming: its business already went live or has failed twice, or it stopped before
// there was anything to reuse (pick, harvest: a fresh run handles those). The reason goes to stderr.
// Usage: node pipeline/resume-step.mjs <status.json>
import fs from 'node:fs';
import { attemptState } from './lib/code-fp.mjs';

const read = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const no = why => { console.error(`Not resuming: ${why}`); process.exit(0); };

const s = read(process.argv[2]);
if (!s?.target?.slug) no('the run picked no business');
if (s.outcome === 'live' || String(s.outcome).startsWith('built')) no(`it ended "${s.outcome}"`);
const dom = (() => { try { return new URL(s.target.website).hostname.replace(/^www\./, ''); } catch { return ''; } })();
if (read('data/redesigned.json', []).some(r => (dom && r.domain === dom) || (s.target.project && r.project === s.target.project))) no(`${s.target.name} is already live`);
const a = read('data/build_attempts.json', {})[s.target.slug] || {};
if (a.unreachable) no(`${s.target.name}'s site does not open (${a.unreachable})`);
// Strikes under older code do not count (lib/code-fp.mjs): a resume after a fix landed is the point.
const st = attemptState(a);
if (!st.eligible) no(`${s.target.name} is given up under the current code (${st.strikes} strikes this code, ${st.total} attempts in all)`);

// The step that stopped it: the last failed step (a harvest that failed once and then worked, pipeline/daily.mjs, is
// not where it stopped), or the step it ran out of time before.
const failed = (s.steps || []).filter(x => !x.ok).at(-1)?.name || '';
const late = /out of time before "([^"]+)"/.exec(s.why || '')?.[1] || '';
const name = late || failed;
const why = s.why || '';
const from =
  /still looks like|design review says hold/.test(why) ? 'spec' // the design itself was the problem
  : /^Deploy/.test(name) ? 'deploy'
  : /^(Verify|Build the site|Looks different|Side-by-side|AI design review)/.test(name) || why === 'verification failed' ? 'build' // rebuilt with today's code
  : /^AI design spec/.test(name) ? 'spec'
  : /^(AI content map|Content from the earlier map)/.test(name) ? 'content'
  : '';
if (!from) no(`it stopped at "${name || why || 'an unknown step'}", before there was anything to reuse`);
console.error(`Resuming ${s.target.name} from "${from}" (it stopped at: ${why || name})`);
console.log(from);
