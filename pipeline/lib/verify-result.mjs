// Should a failed verify run be run again as it is, before going to repair?
// Only when another run could pass: the check stopped without writing a result (a crash), or every failed check is
// a timed one that a busy runner can trip (LCP, smooth scrolling, Lighthouse). Any other failed check (a missing
// photo, a layout, a link, axe) fails the same way every time, so a second run only costs time: before 8 Dec 2026
// every failed verify was run twice, and every one of those second runs failed the same checks (B&B: 6 x 12 min).
// verify.mjs removes its result file when it starts, so a file here is always this run's.
import fs from 'node:fs';

const TIMED = /^(home: LCP under|smooth scrolling|Lighthouse mobile)/;

export function worthRerun(file = process.env.VERIFY_OUT || 'out/build/verify.json') {
  let v;
  try { v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { rerun: true, why: 'the check stopped without a result' }; }
  const failed = (v.results || []).filter(r => !r.pass).map(r => r.check);
  if (!failed.length) return { rerun: true, why: 'no failed check recorded' };
  if (failed.every(c => TIMED.test(c))) return { rerun: true, why: `only timed checks failed (${failed.join('; ')})` };
  const fixed = failed.filter(c => !TIMED.test(c));
  return { rerun: false, why: `${fixed.length} check(s) that a second run would fail the same way: ${fixed.slice(0, 4).join('; ')}${fixed.length > 4 ? '; ...' : ''}` };
}
