// Content-gate judgment. For each crawled site, asks a free model whether it is a real
// interior-design business website with its own content. The model sees only the crawl summary
// (titles, own text, image names), never secrets. Writes out/judge/<slug>.json.
// Provider chain: Groq gpt-oss-120b -> Groq qwen3.8-27b -> OpenRouter free models. Paced to stay
// well inside the free limits (Groq: 8k tokens/min on some models; OpenRouter free: 20 req/min).
import fs from 'node:fs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Same usage accounting as build/llm.mjs, so gate quota burn is visible (out/llm-usage.json, not committed).
const USAGE = 'out/llm-usage.json';
const usage = (() => { try { return JSON.parse(fs.readFileSync(USAGE, 'utf8')); } catch { return { requests: 0, by_model: {}, failures: 0, rate_limited: 0 }; } })();
const saveUsage = () => { fs.mkdirSync('out', { recursive: true }); fs.writeFileSync(USAGE, JSON.stringify(usage, null, 1)); };
const CHAIN = [
  { name: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: process.env.GROQ_API_KEY, model: 'openai/gpt-oss-120b', extra: { reasoning_effort: 'low' } },
  { name: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: process.env.GROQ_API_KEY, model: 'qwen/qwen3.8-27b', extra: {} },
  { name: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions', key: process.env.OPENROUTER_API_KEY, model: 'google/gemma-4-31b-it:free', extra: {} },
  { name: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions', key: process.env.OPENROUTER_API_KEY, model: 'nvidia/nemotron-3-ultra-550b-a55b:free', extra: {} },
].filter(p => p.key);

const SYSTEM = `You check whether a crawled website is worth redesigning for a web agency.
Answer ONLY with a JSON object, no prose:
{"real_business_site": true|false, "interior_business": true|false, "own_content": true|false, "content_kind": "studio site"|"template/placeholder"|"directory or listing"|"single blog post"|"auto-generated profile"|"parked or holding page"|"not interior"|"other", "has_project_work": true|false, "reason": "<one short sentence>"}
Definitions:
- real_business_site: a website a single business runs for itself, with multiple pages or sections about it.
- interior_business: interior design, architecture-interiors, modular kitchens/wardrobes, false ceilings, turnkey interiors.
- own_content: the text is specific to this business (names, places, services, projects), not template/lorem/generic filler.
- has_project_work: text or image names show their completed projects, portfolio or gallery.
Base every answer only on the evidence given. If evidence is too thin to tell, answer false.`;

async function ask(p, user) {
  const body = { model: p.model, temperature: 0, max_tokens: 900, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }], ...p.extra };
  if (p.name === 'groq') body.response_format = { type: 'json_object' };
  const r = await fetch(p.url, { method: 'POST', headers: { Authorization: `Bearer ${p.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 429) { usage.rate_limited++; saveUsage(); const wait = Number(r.headers.get('retry-after')) || 30; return { retryAfter: Math.min(wait, 120) }; }
  if (!r.ok) { usage.failures++; saveUsage(); throw new Error(`${r.status} ${j.error?.message || ''}`.slice(0, 200)); }
  usage.requests++; usage.by_model[p.model] = (usage.by_model[p.model] || 0) + 1; saveUsage();
  const txt = j.choices?.[0]?.message?.content || '';
  const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('no JSON in reply');
  return { verdict: JSON.parse(m[0]) };
}

fs.mkdirSync('out/judge', { recursive: true });
const files = fs.readdirSync('out/gate').filter(f => f.endsWith('.json'));
for (const [i, f] of files.entries()) {
  const g = JSON.parse(fs.readFileSync(`out/gate/${f}`, 'utf8'));
  const s = g.summary;
  if (!s.loaded || s.words < 40) { fs.writeFileSync(`out/judge/${f}`, JSON.stringify({ skipped: 'nothing to judge (did not load or almost no text)' })); continue; }
  const user = [
    `Business name (from Google Maps): ${g.name}`,
    `Website: ${g.final_url || g.website}  | generator: ${g.generator || 'unknown'}`,
    `Pages crawled: ${s.pages}; words of unique text: ${s.words}; photos >=300px: ${s.photos} (stock-host: ${s.stock_photos})`,
    `Page titles: ${g.sample.titles.join(' | ')}`,
    `Page URLs: ${g.sample.page_urls.join(' ')}`,
    `Photo file names/alt text: ${g.sample.image_names.join(' ; ')}`,
    `Own text (truncated):\n${g.sample.text.slice(0, 2600)}`,
  ].join('\n');
  let done = null, used = null, errs = [];
  for (const p of CHAIN) {
    for (let attempt = 0; attempt < 3 && !done; attempt++) {
      try {
        const r = await ask(p, user);
        if (r.retryAfter) { console.log(`  ${p.model} rate-limited, waiting ${r.retryAfter}s`); await sleep(r.retryAfter * 1000); continue; }
        done = r.verdict; used = p.model;
      } catch (e) { errs.push(`${p.model}: ${e.message}`); break; }
    }
    if (done) break;
  }
  fs.writeFileSync(`out/judge/${f}`, JSON.stringify(done ? { model: used, ...done } : { error: errs }, null, 1));
  console.log(`[${i + 1}/${files.length}] ${g.slug}: ${done ? `${done.content_kind} real=${done.real_business_site} own=${done.own_content} work=${done.has_project_work} (${used})` : 'FAILED ' + errs.join('; ')}`);
  await sleep(9000); // ~6-7 calls a minute keeps Groq's 8k tokens/min and OpenRouter's 20 req/min safe
}
