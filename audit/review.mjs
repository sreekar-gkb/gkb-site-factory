// Reviewer share of the 100-point rubric (ui 15, ux 5, mob 1.5, cta 2, content 2.5), judged by a
// free vision model from the screenshots, using the same brief and calibration table the original
// reviewers used (audit/REVIEW_BRIEF.md). Usage: node audit/review.mjs <slug> [<slug> ...]
// Writes out/audit/<slug>/review.json. Model-judged scores are labelled as such everywhere.
import fs from 'node:fs';
import sharp from 'sharp';

const KEY = process.env.OPENROUTER_API_KEY;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Same usage accounting as build/llm.mjs, so audit quota burn is visible (out/llm-usage.json, not committed).
const USAGE = 'out/llm-usage.json';
const usage = (() => { try { return JSON.parse(fs.readFileSync(USAGE, 'utf8')); } catch { return { requests: 0, by_model: {}, failures: 0, rate_limited: 0 }; } })();
const saveUsage = () => { fs.mkdirSync('out', { recursive: true }); fs.writeFileSync(USAGE, JSON.stringify(usage, null, 1)); };
const PREFER = ['nvidia/nemotron-3.5-super-vl:free', 'google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free'];
const RANGES = { ui: 15, ux: 5, mob: 1.5, cta: 2, content: 2.5 };

const brief = fs.readFileSync('audit/REVIEW_BRIEF.md', 'utf8');
const rubric = brief.slice(brief.indexOf('## The five fields'), brief.indexOf('## Output'));

async function models() {
  const d = await (await fetch('https://openrouter.ai/api/v1/models')).json();
  const vis = d.data.filter(m => m.id.endsWith(':free') && (m.architecture?.input_modalities || []).includes('image')).map(m => m.id);
  return [...PREFER.filter(id => vis.includes(id)), ...vis.filter(id => !PREFER.includes(id))];
}

async function img(path, width, maxH) {
  if (!fs.existsSync(path)) return null;
  const meta = await sharp(path).metadata();
  const h = Math.min(meta.height, Math.round(maxH * meta.width / width));
  const buf = await sharp(path).extract({ left: 0, top: 0, width: meta.width, height: h }).resize({ width }).jpeg({ quality: 70 }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

async function review(slug, list) {
  const dir = `out/audit/${slug}`;
  const A = JSON.parse(fs.readFileSync(`${dir}/audit.json`, 'utf8'));
  const d = A.runs.desktop.dom || {};
  const images = [
    ['Desktop first screen (1440x900)', await img(`${dir}/desktop-fold.png`, 1024, 900)],
    ['Phone first screen (412x915)', await img(`${dir}/mobile-fold.png`, 412, 915)],
    ['Desktop long page (top ~3600 px)', await img(`${dir}/desktop-full.png`, 720, 3600)],
  ].filter(([, u]) => u);
  if (!images.length) return { error: 'no screenshots' };
  const text = `${rubric}
Score ONE website: ${A.url}
Context (measured, do not re-score): title "${d.title || ''}"; H1 ${JSON.stringify(d.h1 || [])}; CTA phrases found ${JSON.stringify(d.ctaTexts || [])}; stack ${JSON.stringify(d.stack || [])}.
The screenshots follow in this order: ${images.map(([l]) => l).join('; ')}.
How the 164 Hyderabad studio sites were scored by human reviewers (match this distribution; do not inflate):
- ui: median 7. 75% of sites got 4-9. Only 4 of 164 got 12 or more, and only 1 got 13. A score of 11+ means clearly top-10% premium work with no visible weaknesses.
- Typical WordPress/Wix template with stock-looking layout, sliders, generic headings: ui 5-7 even when tidy.
- Start from the weaknesses you can SEE, then score.
Answer ONLY with JSON (list weaknesses first): {"weaknesses": ["..."], "ui": n, "ux": n, "mob": n, "cta": n, "content": n, "mismatch": bool, "not_interior": bool, "broken": bool, "notes": "one or two factual sentences about what is visible"}`;
  const content = [{ type: 'text', text }, ...images.map(([, url]) => ({ type: 'image_url', image_url: { url } }))];
  const errs = [];
  for (const model of list) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, temperature: 0, max_tokens: 1500, messages: [{ role: 'user', content }] }),
        signal: AbortSignal.timeout(180000),
      }).catch(e => ({ ok: false, status: 0, json: async () => ({ error: { message: e.message } }) }));
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) { usage.rate_limited++; saveUsage(); const w = Math.min(Number(r.headers?.get?.('retry-after')) || 45, 120); console.log(`  ${model} rate-limited, waiting ${w}s`); await sleep(w * 1000); continue; }
      if (!r.ok) { usage.failures++; saveUsage(); errs.push(`${model}: ${r.status} ${(j.error?.message || '').slice(0, 120)}`); break; }
      usage.requests++; usage.by_model[model] = (usage.by_model[model] || 0) + 1; saveUsage();
      const m = (j.choices?.[0]?.message?.content || '').match(/\{[\s\S]*\}/);
      try {
        const v = JSON.parse(m[0]);
        for (const [k, max] of Object.entries(RANGES)) { if (typeof v[k] !== 'number') throw new Error(`missing ${k}`); v[k] = Math.max(0, Math.min(max, Math.round(v[k] * 4) / 4)); }
        return { ...v, model, judged_by: 'model', judged_at: new Date().toISOString() };
      } catch (e) { errs.push(`${model}: bad JSON (${e.message})`); break; }
    }
  }
  return { error: errs };
}

const list = await models();
console.log('Vision models (in order):', list.join(', ') || 'none');
for (const slug of process.argv.slice(2)) {
  const out = list.length ? await review(slug, list) : { error: 'no free vision model available' };
  fs.writeFileSync(`out/audit/${slug}/review.json`, JSON.stringify(out, null, 1));
  console.log(`${slug}: ${out.error ? 'FAILED ' + JSON.stringify(out.error) : `ui ${out.ui} ux ${out.ux} mob ${out.mob} cta ${out.cta} content ${out.content} (${out.model})`}`);
  await sleep(8000);
}
