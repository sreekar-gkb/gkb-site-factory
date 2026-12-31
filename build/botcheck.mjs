// Does this website put a bot check in front of every page? Some free hosts (InfinityFree's aes.js "__test"
// cookie page, Sucuri's JavaScript firewall) answer an automated visitor with a tiny page that sets a cookie
// by script and reloads. The factory does not get past such checks: the host put them there to keep bots
// out, so the business is skipped instead (Om Creative, 31 Dec 2026: the gate read its pages, the harvest
// got the check page and no photos, and two build attempts were spent on it).
// Only definite challenge pages count: a small page whose script sets a cookie and reloads, with a known
// signature. A normal page that merely loads a firewall script is not one.
// botCheck(url) resolves to the name of the check ('InfinityFree', 'Sucuri', 'JavaScript cookie check') or ''.
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const SIGNS = [
  ['InfinityFree', t => /slowAES\.decrypt/.test(t) && /__test=/.test(t)],
  ['Sucuri', t => /sucuri_cloudproxy_js|Sucuri WebSite Firewall/i.test(t)],
  ['JavaScript cookie check', t => /requires? javascript/i.test(t) && /document\.cookie\s*=/.test(t) && /location\.(href|replace|reload)/.test(t)],
];

export function challengeIn(html) {
  if (!html || html.length > 20000) return '';
  for (const [name, test] of SIGNS) if (test(html)) return name;
  return '';
}

export async function botCheck(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(20000) });
    return challengeIn(await r.text());
  } catch { return ''; } // not reachable by plain fetch: the browser check decides
}
