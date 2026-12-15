// Free-model client for the build stage. Chain for long design files: Gemini Flash -> Cloudflare Workers AI ->
// Groq -> Gemini Pro -> OpenRouter free models; short judgment calls start with Groq, then GitHub Models.
// GitHub Models needs no key and no card: in GitHub Actions the workflow's own token (permissions: models: read,
// passed as GITHUB_MODELS_TOKEN) calls it; its free tier takes about 8k input tokens per request, so it only
// answers short tasks (design spec, review, photo roles) and is skipped for long ones (the full-site content map). Waits on rate limits, falls through on errors, and counts every request in
// out/build/llm-usage.json so each Issue reports exactly which models did the work.
import fs from 'node:fs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const OR = process.env.OPENROUTER_API_KEY, GQ = process.env.GROQ_API_KEY, GM = process.env.GEMINI_API_KEY;
// Cloudflare Workers AI (free plan: 10,000 Neurons a day, reset 00:00 UTC; ~400k input tokens on Llama 4 Scout).
// Token: CLOUDFLARE_AI_TOKEN (Workers AI Read + Edit), separate from the Pages deploy token.
const CF = process.env.CLOUDFLARE_AI_TOKEN, CF_ACCT = process.env.CLOUDFLARE_ACCOUNT_ID;
const GH = process.env.GITHUB_MODELS_TOKEN;
const GH_URL = 'https://models.github.ai/inference/chat/completions';
// Preferred GitHub Models (first ones in its catalog win); the catalog decides which accept images.
const GH_PREFER = ['openai/gpt-4.1', 'openai/gpt-4o', 'meta/llama-4-maverick-17b-128e-instruct-fp8', 'deepseek/deepseek-v3-0324', 'openai/gpt-4.1-mini'];
const GH_MAX_CHARS = 24000; // ~8k tokens: the free tier's input limit per request
const CF_URL = CF_ACCT && `https://api.cloudflare.com/client/v4/accounts/${CF_ACCT}/ai/v1/chat/completions`;
// Free-plan models with long context (2026-12): paid-only and withdrawn ones are left out (they answer 403/410).
const CF_MODELS = [{ id: '@cf/meta/llama-4-scout-17b-16e-instruct', vision: true }, { id: '@cf/google/gemma-4-26b-a4b-it', vision: true }, { id: '@cf/openai/gpt-oss-120b', vision: false }];
const GM_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
// Exhaustion is persisted to out/build/llm-state.json: every pipeline step is a fresh process, so without
// this a model found exhausted (413 too-big, 404 withdrawn, daily cap) was re-tried — and re-paid — by every
// later step and every resumed run. The artifact glob (out/build/*.json) carries it into resumed runs.
// Daily caps reset at 00:00 UTC, so yesterday's exhausted set is discarded on load; tooBig (task size) carries over.
const STATE = 'out/build/llm-state.json';
const todayUTC = () => new Date().toISOString().slice(0, 10);
const savedState = (() => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; } })();
const exhausted = new Set(savedState.day === todayUTC() ? (savedState.exhausted || []) : []); // daily cap used up: OpenRouter/Groq per provider, Gemini per model
const tooBig = new Set(savedState.tooBig || []); // task|model pairs that answered 413 (request too large)
const saveState = () => { try { fs.mkdirSync('out/build', { recursive: true }); fs.writeFileSync(STATE, JSON.stringify({ day: todayUTC(), exhausted: [...exhausted], tooBig: [...tooBig] }, null, 1)); } catch { /* state is a cache, never a blocker */ } };
const markExhausted = v => { if (!exhausted.has(v)) { exhausted.add(v); saveState(); } };
const OR_PREFER = ['nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free', 'baidu/ernie-5.5-flash-preview:free', 'inclusionai/ling-3.2-flash:free'];
const GROQ = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];
const USAGE = 'out/build/llm-usage.json';
const usage = fs.existsSync(USAGE) ? JSON.parse(fs.readFileSync(USAGE, 'utf8')) : { requests: 0, by_model: {}, failures: 0 };
const save = () => { fs.mkdirSync('out/build', { recursive: true }); fs.writeFileSync(USAGE, JSON.stringify(usage, null, 1)); };

let chain = null;
const VISION = new Set(); // OpenRouter free models that accept images (Gemini always does; Groq text models do not)
async function getChain() {
  if (chain) return chain;
  let free = [];
  try {
    const d = await (await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(20000) })).json();
    free = d.data.filter(m => m.id.endsWith(':free') && (m.context_length || 0) >= 64000).map(m => m.id);
    for (const m of d.data) if (m.id.endsWith(':free') && (m.architecture?.input_modalities || []).includes('image')) VISION.add(m.id);
  } catch { /* offline list */ }
  // Gemini: discover the newest Pro and Flash models this key can use.
  let gPro = [], gFlash = [];
  if (GM) {
    try {
      const d = await (await fetch('https://generativelanguage.googleapis.com/v1beta/openai/models', { headers: { Authorization: `Bearer ${GM}` }, signal: AbortSignal.timeout(20000) })).json();
      const ids = (d.data || []).map(m => m.id.replace(/^models\//, '')).filter(id => /^gemini-[\d.]+-(pro|flash)(-preview(-[\w-]+)?)?$/.test(id) && !/lite|image|tts|audio|live|thinking-exp|customtools|computer-use/.test(id));
      const ver = id => parseFloat(id.match(/^gemini-([\d.]+)/)[1]) + (/preview/.test(id) ? -0.01 : 0);
      ids.sort((a, b) => ver(b) - ver(a));
      gPro = ids.filter(id => /-pro/.test(id)).slice(0, 2);
      gFlash = ids.filter(id => /-flash/.test(id)).slice(0, 2);
    } catch { gPro = []; gFlash = []; }
  }
  // GitHub Models: its catalog says which models exist and which take images.
  let gh = [];
  if (GH) {
    try {
      const d = await (await fetch('https://models.github.ai/catalog/models', { headers: { Authorization: `Bearer ${GH}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) })).json();
      const byId = new Map((Array.isArray(d) ? d : []).map(m => [String(m.id).toLowerCase(), m]));
      gh = GH_PREFER.filter(id => byId.has(id)).map(id => ({ provider: 'github', model: id, url: GH_URL, key: GH, vision: (byId.get(id).supported_input_modalities || []).includes('image'), maxChars: GH_MAX_CHARS }));
    } catch { gh = GH_PREFER.slice(0, 2).map(id => ({ provider: 'github', model: id, url: GH_URL, key: GH, vision: /gpt-4/.test(id), maxChars: GH_MAX_CHARS })); }
  }
  const gm = model => ({ provider: 'gemini', model, url: GM_URL, key: GM, vision: true });
  const orList = [...OR_PREFER.filter(id => free.includes(id) || !free.length), ...free.filter(id => !OR_PREFER.includes(id))].slice(0, 6);
  chain = [
    // Flash first: its free tier allows far more requests per day than Pro (Pro's free quota runs out after a few calls).
    ...gFlash.map(gm),
    ...gPro.map(gm),
    ...(CF && CF_URL ? CF_MODELS.map(m => ({ provider: 'cloudflare', model: m.id, url: CF_URL, key: CF, vision: m.vision })) : []),
    ...(OR ? orList.map(model => ({ provider: 'openrouter', model, url: 'https://openrouter.ai/api/v1/chat/completions', key: OR, vision: VISION.has(model) })) : []),
    ...(OR ? [...VISION].filter(m => !orList.includes(m)).slice(0, 3).map(model => ({ provider: 'openrouter', model, url: 'https://openrouter.ai/api/v1/chat/completions', key: OR, vision: true })) : []),
    ...(GQ ? GROQ.map(model => ({ provider: 'groq', model, url: 'https://api.groq.com/openai/v1/chat/completions', key: GQ })) : []),
    ...gh,
  ];
  if (!chain.length) throw new Error('No model keys (GEMINI_API_KEY / OPENROUTER_API_KEY / GROQ_API_KEY / CLOUDFLARE_AI_TOKEN / GITHUB_MODELS_TOKEN)');
  console.log('Model chain:', chain.map(p => `${p.provider}:${p.model}`).join(' -> '));
  return chain;
}

/** Ask the chain. Returns { text, model }. Throws only if every model fails. */
/** images: optional data: or https URLs; then only models that can see images are asked. */
/** exclude: model ids not to ask (a second opinion from a different model, pipeline/review-ai.mjs). */
export async function ask({ system, user, maxTokens = 8000, json = false, label = 'task', prefer = 'openrouter', images = [], exclude = [] }) {
  const errs = [];
  const all = await getChain();
  // Short judgment calls go to Groq first (fast, generous daily limit); long files to OpenRouter (large context).
  const flash = all.filter(p => p.provider === 'gemini' && /flash/.test(p.model)), pro = all.filter(p => p.provider === 'gemini' && !/flash/.test(p.model));
  const groq = all.filter(p => p.provider === 'groq'), or = all.filter(p => p.provider === 'openrouter'), cf = all.filter(p => p.provider === 'cloudflare'), gh = all.filter(p => p.provider === 'github');
  // groq: short judgment calls; fast: long tasks that must not crawl (a 550B free model takes 3-4 min per answer).
  // Cloudflare comes before Groq on long tasks: Groq refuses big requests (413), Cloudflare's models take 128-256k tokens.
  let order = prefer === 'groq' ? [...groq, ...gh, ...flash, ...cf, ...or, ...pro] : prefer === 'fast' ? [...flash, ...cf, ...groq, ...gh, ...pro, ...or] : [...flash, ...gh, ...cf, ...pro, ...or, ...groq];
  if (images.length) order = order.filter(p => p.vision);
  // Text only: Cloudflare's gpt-oss-120b before its vision models (Llama 4 Scout, Gemma), which are weaker at long
  // structured answers. 8 Dec 2026, run 63: Gemini was down all run and every content map came from Llama 4 Scout,
  // which pointed past their pages' last blocks and put blog post titles in the menu; two businesses failed on it.
  else { const text = order.filter(p => p.provider === 'cloudflare' && !p.vision); order = order.flatMap(p => p.provider === 'cloudflare' ? (p === order.find(q => q.provider === 'cloudflare') ? [...text, ...order.filter(q => q.provider === 'cloudflare' && q.vision)] : []) : [p]); }
  if (exclude.length) order = order.filter(p => !exclude.includes(p.model));
  // Models with a small input limit (GitHub Models' free tier) only get requests that fit.
  const size = (system || '').length + (user || '').length + images.length * 3000;
  order = order.filter(p => !p.maxChars || size <= p.maxChars);
  if (!order.length) throw new Error(`No vision-capable model available for ${label}`);
  const content = images.length ? [{ type: 'text', text: user }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))] : user;
  for (const p of order) {
    if (exhausted.has(p.provider === 'gemini' ? p.model : p.provider) || exhausted.has(`${p.provider}:${p.model}`) || tooBig.has(`${label.replace(/\s*\d+$/, '')}|${p.model}`)) continue;
    for (let attempt = 0; attempt < 3; attempt++) {
      const body = { model: p.model, temperature: 0.4, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content }] };
      if (json && p.provider === 'groq') body.response_format = { type: 'json_object' };
      if (p.provider === 'groq' && p.model.includes('gpt-oss')) body.reasoning_effort = 'medium';
      let r, j;
      try {
        r = await fetch(p.url, { method: 'POST', headers: { Authorization: `Bearer ${p.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(300000) });
        j = await r.json().catch(() => ({}));
      } catch (e) { errs.push(`${p.model}: ${e.message}`); console.log(`  [${label}] ${p.model}: ${e.message.slice(0, 80)}`); break; }
      if (r.status === 429) {
        usage.rate_limited = (usage.rate_limited || 0) + 1; save();
        const msg = j.error?.message || (Array.isArray(j) ? j[0]?.error?.message : '') || '';
        const hint = Number((msg.match(/retry in ([\d.]+)s/i) || [])[1]);
        const wait = Math.min(Number(r.headers.get('retry-after')) || (hint ? Math.ceil(hint) + 2 : 40), 90);
        const daily = /per[- _]?day|daily|free-models-per-day|PerDay|neurons?|free allocation/i.test(msg);
        if (daily) markExhausted(p.provider === 'gemini' ? p.model : p.provider);
        console.log(`  [${label}] ${p.model} rate-limited${daily ? ' (daily cap)' : ''}, ${daily ? 'skipping' : `waiting ${wait}s`}`);
        if (daily) break;
        // Per-minute limit: one short wait if the model asks for under 10 s, otherwise straight to the next model
        // (waiting 40 s three times per model made one step take 13 minutes).
        if (attempt === 0 && wait <= 10) { await sleep(wait * 1000); continue; }
        errs.push(`${p.model}: rate-limited`); break;
      }
      usage.requests++; usage.by_model[p.model] = (usage.by_model[p.model] || 0) + 1; save();
      // 404: the model was withdrawn (gemini-2.5-pro, 2026-12); 413: this task is too big for it. Either way it is
      // not asked again for this task (404: for the rest of this step).
      if (r.status === 404) markExhausted(p.provider === 'gemini' ? p.model : `${p.provider}:${p.model}`);
      if (p.provider === 'cloudflare' && !r.ok) {
        const msg = JSON.stringify(j).slice(0, 400);
        // Daily Neuron allowance used up (whatever the status): no Cloudflare model is asked again in this step.
        if (/neuron|free allocation|4006/i.test(msg)) markExhausted('cloudflare');
        // 403 (5035: needs the paid plan) or 410 (5028: withdrawn): this model only.
        if (r.status === 403 || r.status === 410) markExhausted(`cloudflare:${p.model}`);
      }
      if (r.status === 413) { tooBig.add(`${label.replace(/\s*\d+$/, '')}|${p.model}`); saveState(); }
      if (!r.ok) { errs.push(`${p.model}: ${r.status} ${(j.error?.message || (Array.isArray(j) ? j[0]?.error?.message : '') || '').slice(0, 160)}`); console.log(`  [${label}] ${p.model}: HTTP ${r.status}, next model`); break; }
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
  const m = text.match(/```[a-zA-Z]*\r?\n([\s\S]*?)```/);
  // No closing fence (reply cut off or model forgot it): still drop an opening ```lang line and a stray trailing fence.
  const body = m ? m[1] : text.replace(/^\s*```[a-zA-Z]*\r?\n/, '').replace(/\r?\n```\s*$/, '');
  return body.trim() + '\n';
}

/** First JSON object in a reply. */
export function jsonOf(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no JSON in reply');
  return JSON.parse(m[0]);
}
