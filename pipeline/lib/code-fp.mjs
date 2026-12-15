// A fingerprint of the code that builds a site: every file under kit/src, pipeline/ and build/.
// A business that failed twice is taken out of the queue (build/pick.py) — but two failures under the
// code that caused them say nothing about the current code. bc49857 (14 Dec 2026) fixed the causes of
// 55 failed runs, yet every business that had burned its two attempts on those bugs stayed excluded
// for good: pick.py, resume-step.mjs and the queue refill all counted strikes with no regard to code.
// So attempts now record the fingerprint they failed under, and strikes only count under the SAME
// fingerprint. Records (data/, sites/, registry/) are not hashed, so a run saving its own records —
// or any later commit that only touches those — does not reset anyone's strikes.
// build/pick.py computes the same value (sorted "path\0bytes\0" fed into sha256, paths relative to
// the repo root with forward slashes); keep the two in step.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DIRS = ['kit/src', 'pipeline', 'build'];

export function codeFiles(root = '.') {
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile()) out.push(rel);
    }
  };
  for (const d of DIRS) walk(d);
  return out.sort();
}

export function codeFingerprint(root = '.') {
  const h = crypto.createHash('sha256');
  for (const rel of codeFiles(root)) {
    h.update(rel, 'utf8');
    h.update('\0');
    h.update(fs.readFileSync(path.join(root, rel)));
    h.update('\0');
  }
  return h.digest('hex').slice(0, 16);
}

/** Strikes that still count against this attempt under the current code (0 when the code has changed
 *  since, or was never recorded — old records predate the fingerprint and get one fresh chance). */
export function liveStrikes(attempt, fingerprint = codeFingerprint()) {
  if (!attempt) return 0;
  return attempt.code === fingerprint ? (attempt.failed || 0) : 0;
}

// …but forgiveness is bounded: a business gets at most MAX_TOTAL failed attempts ever, however often
// the code changes (records before this field count their `failed` as the total). Without the cap,
// every code commit — a comment fix included — would resurrect every dead business for another try.
export const MAX_TOTAL = 6;
export function attemptState(attempt, fingerprint = codeFingerprint()) {
  const strikes = liveStrikes(attempt, fingerprint);
  const total = attempt?.total ?? attempt?.failed ?? 0;
  return { strikes, total, eligible: !attempt || (!attempt.unreachable && strikes < 2 && total < MAX_TOTAL),
           givenUp: !!attempt && (Boolean(attempt.unreachable) || strikes >= 2 || total >= MAX_TOTAL) };
}
