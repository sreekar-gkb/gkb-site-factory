// Step 6b of the daily pipeline: a free vision model compares the concept with the business's current site,
// page by page (the side-by-side images from pipeline/compare.mjs), the way the client reviews them:
// is anything of theirs missing, is anything broken or empty, is the concept clearly better?
// "hold" stops the deploy; the Issue shows why. With no vision model available the site is not blocked,
// and the Issue says it was not reviewed.
// Usage: node pipeline/review-ai.mjs     writes out/build/review.json
import fs from 'node:fs';
import sharp from 'sharp';
import { ask, jsonOf } from '../build/llm.mjs';

const DIR = 'out/build/compare';
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => /\.png$/.test(f) && !f.startsWith('_')) : [];
const pick = ['home-desktop', 'home-phone', 'about-desktop', 'services-desktop', 'gallery-desktop', 'contact-phone'].map(n => `${n}.png`).filter(f => files.includes(f));
const images = [], names = [];
for (const f of pick) {
  // Tall full-page pairs are cut into a few slices so the model sees them at a readable size.
  const meta = await sharp(`${DIR}/${f}`).metadata();
  const slice = Math.round(meta.width * 0.9), parts = Math.min(3, Math.ceil(meta.height / slice));
  for (let k = 0; k < parts && images.length < 12; k++) {
    const top = k * slice, h = Math.min(slice, meta.height - top);
    const buf = await sharp(`${DIR}/${f}`).extract({ left: 0, top, width: meta.width, height: h }).resize({ width: 1100 }).jpeg({ quality: 70 }).toBuffer();
    images.push('data:image/jpeg;base64,' + buf.toString('base64')); names.push(`${f.replace('.png', '')} part ${k + 1}/${parts}`);
  }
}

let review;
try {
  const { text, model } = await ask({
    label: 'design review', images, maxTokens: 2500, json: true,
    system: 'You are a strict senior web designer reviewing a redesign before it is shown to a client. Each image shows the business\'s CURRENT site on the LEFT ("BEFORE") and our CONCEPT on the RIGHT ("AFTER"). Answer with JSON only.',
    user: `Images, in order: ${names.join('; ')}.
For each page, judge the AFTER against the BEFORE:
- Missing: any section, photo set, text block or feature of theirs that the AFTER lacks.
- Broken: empty image boxes, overlapping or cut-off text, unreadable contrast, giant blank areas, layout errors, placeholder text.
- Quality: is the AFTER clearly more premium, attractive and easy to use than the BEFORE?
Return {"pages": [{"page": "home-desktop", "verdict": "better|similar|worse", "missing": ["..."], "broken": ["..."]}],
 "verdict": "publish" (AFTER is clearly better and nothing is broken or missing) or "hold",
 "summary": "two sentences for the client"}`,
  });
  review = { ...jsonOf(text), model, images: names.length };
  const broken = (review.pages || []).flatMap(p => p.broken || []);
  if ((review.pages || []).some(p => p.verdict === 'worse') || broken.length) review.verdict = 'hold';
} catch (e) {
  review = { verdict: 'not reviewed', reason: e.message.slice(0, 200) };
}
fs.writeFileSync('out/build/review.json', JSON.stringify(review, null, 1));
console.log(`Design review: ${review.verdict}${review.model ? ` (${review.model})` : ''}${review.summary ? ' - ' + review.summary : ''}`);
for (const p of review.pages || []) if ((p.missing || []).length || (p.broken || []).length) console.log(`  ${p.page}: ${p.verdict}; missing: ${(p.missing || []).join('; ') || '-'}; broken: ${(p.broken || []).join('; ') || '-'}`);
