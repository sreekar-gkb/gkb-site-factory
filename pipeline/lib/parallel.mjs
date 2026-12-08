// Per-page checks in several browser tabs at once (pipeline/verify.mjs, pipeline/ui-checks.mjs). Pages do not depend on
// each other, so a 40-page site no longer takes 29 minutes one page after another (SN Space, 7 Dec 2026: 18 of those
// minutes were the components check alone). Results come back in page order, so failure messages read as before.
// VERIFY_WORKERS: how many tabs (default 4: a GitHub runner has 4 cores; 1 = one page after another, as before).
export const WORKERS = Math.max(1, Number(process.env.VERIFY_WORKERS) || 4);

/**
 * fn(item, index, tab) for every item, `n` at a time. open(worker) makes each worker's tab (a context and page);
 * close(tab) ends it. Returns fn's results in the items' order.
 */
export async function eachPage(items, open, fn, close = async () => {}, n = WORKERS) {
  const out = new Array(items.length);
  let next = 0;
  const work = async w => {
    const tab = await open(w);
    try { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i, tab); } }
    finally { await close(tab).catch(() => {}); }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, (_, w) => work(w)));
  return out;
}
