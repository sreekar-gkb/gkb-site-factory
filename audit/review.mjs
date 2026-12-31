// Reviewer share of the 100-point rubric (ui 15, ux 5, mob 1.5, cta 2, content 2.5), judged by a
// free vision model from the screenshots (the shared chain in build/llm.mjs), using the same brief and calibration table the original
// reviewers used (audit/REVIEW_BRIEF.md). Usage: node audit/review.mjs <slug> [<slug> ...]
// Writes out/audit/<slug>/review.json. Model-judged scores are labelled as such everywhere.
import fs from 'node:fs';
import sharp from 'sharp';

import { ask, jsonOf } from '../build/llm.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const RANGES = { ui: 15, ux: 5, mob: 1.5, cta: 2, content: 2.5 };

const brief = fs.readFileSync('audit/REVIEW_BRIEF.md', 'utf8');
const rubric = brief.slice(brief.indexOf('## The five fields'), brief.indexOf('## Output'));

async function img(path, width, maxH) {
  if (!fs.existsSync(path)) return null;
  const meta = await sharp(path).metadata();
  const h = Math.min(meta.height, Math.round(maxH * meta.width / width));
  const buf = await sharp(path).extract({ left: 0, top: 0, width: meta.width, height: h }).resize({ width }).jpeg({ quality: 70 }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

async function review(slug) {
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
  // The shared model chain (build/llm.mjs): Gemini Flash, GitHub Models, Cloudflare Workers AI, Gemini Pro, then
  // OpenRouter's free vision models. Until 31 Dec 2026 this asked OpenRouter alone: its free models were rate-limited
  // most of audit run 3, so reviewing 15 sites took 70 minutes and 3 of them were not reviewed at all. The chain skips
  // a rate-limited model at once instead of waiting, and a reply with bad or incomplete JSON goes to the next model.
  const tried = [], errs = [];
  for (let i = 0; i < 4; i++) {
    let reply;
    try { reply = await ask({ system: 'You score interior design studio websites from screenshots. Answer with JSON only.', user: text, images: images.map(([, u]) => u), json: true, maxTokens: 1500, label: `audit review ${slug}`, prefer: 'fast', exclude: tried }); }
    catch (e) { errs.push(e.message.slice(0, 400)); break; }
    tried.push(reply.model);
    try {
      const v = jsonOf(reply.text);
      for (const [k, max] of Object.entries(RANGES)) { if (typeof v[k] !== 'number') throw new Error(`missing ${k}`); v[k] = Math.max(0, Math.min(max, Math.round(v[k] * 4) / 4)); }
      return { ...v, model: reply.model, judged_by: 'model', judged_at: new Date().toISOString() };
    } catch (e) { errs.push(`${reply.model}: bad JSON (${e.message})`); }
  }
  return { error: errs };
}

for (const slug of process.argv.slice(2)) {
  let out;
  try { out = await review(slug); } catch (e) { out = { error: [e.message.slice(0, 400)] }; }
  fs.writeFileSync(`out/audit/${slug}/review.json`, JSON.stringify(out, null, 1));
  console.log(`${slug}: ${out.error ? 'FAILED ' + JSON.stringify(out.error) : `ui ${out.ui} ux ${out.ux} mob ${out.mob} cta ${out.cta} content ${out.content} (${out.model})`}`);
  await sleep(3000);
}
