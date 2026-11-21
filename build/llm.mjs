// Free-model client for the build stage. Tries OpenRouter free models first (large context), then
// Groq. Waits on rate limits, falls through on errors, and counts every request in
// out/build/llm-usage.json so each Issue reports exactly which models did the work.
import fs from 'node:fs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const OR = process.env.OPENROUTER_API_KEY, GQ = process.env.GROQ_API_KEY;
const OR_PREFER = ['nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free', 'baidu/ernie-5.5-flash-preview:free', 'inclusionai/ling-3.2-flash:free'];
const GROQ = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];
const USAGE = 'out/build/llm-usage.json';
const usage = fs.existsSync(USAGE) ? JSON.parse(fs.readFileSync(USAGE, 'utf8')) : { requests: 0, by_model: {}, failures: 0 };
const save = () => { fs.mkdirSync('out/build', { recursive: true }); fs.writeFileSync(USAGE, JSON.stringify(usage, null, 1)); };

let chain = null;
async function getChain() {
  if (chain) return chain;
  let free = [];
  try {
    const d = await (await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(20000) })).json();
    free = d.data.filter(m => m.id.endsWith(':free') && (m.context_length || 0) >= 64000).map(m => m.id);
  } catch { /* offline list */ }
  const orList = [...OR_PREFER.filter(id => free.includes(id) || !free.length), ...free.filter(id => !OR_PREFER.includes(id))].slice(0, 6);
  chain = [
    ...(OR ? orList.map(model => ({ provider: 'openrouter', model, url: 'https://openrouter.ai/api/v1/chat/completions', key: OR })) : []),
    ...(GQ ? GROQ.map(model => ({ provider: 'groq', model, url: 'https://api.groq.com/openai/v1/chat/completions', key: GQ })) : []),
  ];
  if (!chain.length) throw new Error('No model keys (OPENROUTER_API_KEY / GROQ_API_KEY)');
  return chain;
}

/** Ask the chain. Returns { text, model }. Throws only if every model fails. */
export async function ask({ system, user, maxTokens = 8000, json = false, label = 'task', prefer = 'openrouter' }) {
  const errs = [];
  const all = await getChain();
  // Short judgment calls go to Groq first (fast, generous daily limit); long files to OpenRouter (large context).
  const order = prefer === 'groq' ? [...all.filter(p => p.provider === 'groq'), ...all.filter(p => p.provider !== 'groq')] : all;
  for (const p of order) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const body = { model: p.model, temperature: 0.4, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
      if (json && p.provider === 'groq') body.response_format = { type: 'json_object' };
      if (p.provider === 'groq' && p.model.includes('gpt-oss')) body.reasoning_effort = 'medium';
      let r, j;
      try {
        r = await fetch(p.url, { method: 'POST', headers: { Authorization: `Bearer ${p.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(300000) });
        j = await r.json().catch(() => ({}));
      } catch (e) { errs.push(`${p.model}: ${e.message}`); break; }
      if (r.status === 429) {
        usage.rate_limited = (usage.rate_limited || 0) + 1; save();
        const wait = Math.min(Number(r.headers.get('retry-after')) || 40, 90);
        const daily = /per[- ]day|daily|free-models-per-day/i.test(j.error?.message || '');
        console.log(`  [${label}] ${p.model} rate-limited${daily ? ' (daily cap)' : ''}, ${daily ? 'skipping' : `waiting ${wait}s`}`);
        if (daily) break;
        await sleep(wait * 1000); continue;
      }
      usage.requests++; usage.by_model[p.model] = (usage.by_model[p.model] || 0) + 1; save();
      if (!r.ok) { errs.push(`${p.model}: ${r.status} ${(j.error?.message || '').slice(0, 160)}`); break; }
      const text = j.choices?.[0]?.message?.content || '';
      if (!text.trim()) { errs.push(`${p.model}: empty reply`); break; }
      console.log(`  [${label}] answered by ${p.model}`);
      return { text, model: p.model };
    }
  }
  usage.failures++; save();
  throw new Error(`All models failed for ${label}: ${errs.join(' | ')}`);
}

/** First fenced code block, or the whole reply if there is none. */
export function code(text) {
  const m = text.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  return (m ? m[1] : text).trim() + '\n';
}

/** First JSON object in a reply. */
export function jsonOf(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no JSON in reply');
  return JSON.parse(m[0]);
}
