// Step 6b of the daily pipeline: a free vision model compares the concept with the business's current site,
// page by page (the side-by-side images from pipeline/compare.mjs), the way the client reviews them:
// is anything of theirs missing, is anything broken or empty, is the concept clearly better?
// "hold" stops the deploy; the Issue shows why. With no vision model available the site is not blocked,
// and the Issue says it was not reviewed.
// Usage: node pipeline/review-ai.mjs     writes out/build/review.json
import fs from 'node:fs';
import sharp from 'sharp';
import { ask, jsonOf } from '../build/llm.mjs';
import { reviewGate } from './lib/review-verdict.mjs';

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
    images.push('data:image/jpeg;base64,' + buf.toString('base64'));
    // Says how much of the page the slice shows: "part 1/3" of a page cut after three slices read as the whole page, and
    // both reviewers called the top 12% of a phone page "terminates abruptly" and its lower sections "missing" (run 153).
    const from = Math.round(top / meta.height * 100), to = Math.round((top + h) / meta.height * 100);
    names.push(`${f.replace('.png', '')} (${from}-${to}% of the page${k === parts - 1 && to < 100 ? '; the rest of the page is not shown' : ''})`);
  }
}

// Two independent free vision models review the same images. With both available, only what both agree on stops the
// deploy: the same page called "worse", or something broken on the same page (lib/review-verdict.mjs; one free model
// alone is too inconsistent to block on — it let Tanmaya's stretched photos, white logo box and grey-on-grey cards
// through — and "missing" never blocks, as verify.mjs has already proved content completeness in code).
// With only one model available, only its "worse" stops it.
const askReview = exclude => ask({
    label: 'design review', images, maxTokens: 8000, json: true, exclude,
    system: 'You are a strict senior web designer reviewing a redesign before it is shown to a client. Each image shows the business\'s CURRENT site on the LEFT ("BEFORE") and our CONCEPT on the RIGHT ("AFTER"). Answer with JSON only.',
    user: `Images, in order: ${names.join('; ')}.
For each page, judge the AFTER against the BEFORE:
- Missing (advisory only — completeness is verified separately in code, and our page orders sections differently, so list it but do not call a page "worse" for this alone): any section, photo set, text block or feature of theirs that the AFTER lacks.
- Broken: empty image boxes or cards with no photo, photos stretched, pixelated or cropped so the subject is cut off, a logo
  sitting in a white or mismatched box, overlapping or cut-off text, unreadable contrast (grey text on grey cards, text over
  busy photos), giant blank areas, layout errors, placeholder text, a map with no pin, the same photo repeated.
Each image is a slice of a tall page; its name says which part (e.g. 0-12% of the page). The page continues below the last slice shown: never report a section as missing, or a page as ending, when it could be further down. Missing text and photos are checked separately; report missing only for what the shown part of the BEFORE has and the same part of the AFTER clearly lacks.
Ignore on purpose: the coloured strip at the top saying it is an unofficial concept, the "Talk to our expert" badge, the "Ask us" chat button and the phone call bar: they are required on every concept site. The BEFORE side may show a carousel as one slide: that is not missing content.
- Quality: is the AFTER clearly more premium, attractive and easy to use than the BEFORE?
Return {"pages": [{"page": "home-desktop", "verdict": "better|similar|worse", "missing": ["..."], "broken": ["..."]}],
 "verdict": "publish" (AFTER is clearly better and nothing is broken; missing items alone do not hold) or "hold",
 "summary": "two sentences for the client"}`,
  });
// A reply with no readable JSON goes to the next model instead of ending the review: a thinking model (Gemini 3.8 Flash)
// spent most of 2500 tokens thinking and its JSON was cut off, so a dry run on 14 Dec 2026 (Vicky Infra, run 152) went
// out "not reviewed". Up to four models are asked.
async function reviewOnce(exclude) {
  const skip = [...exclude], errs = [];
  for (let k = 0; k < 4; k++) {
    const r = await askReview(skip);
    try { return { ...jsonOf(r.text), model: r.model }; } catch (e) { errs.push(`${r.model}: ${e.message}`); console.log(`  [design review] ${r.model}: ${e.message}, next model`); skip.push(r.model); }
  }
  throw new Error(`no readable review: ${errs.join(' | ')}`);
}
let review;
try {
  review = { ...(await reviewOnce([])), images: names.length };
  const b = await reviewOnce([review.model]).catch(e => { console.log(`Second review model unavailable (${e.message.slice(0, 120)})`); return null; });
  // The gate itself (lib/review-verdict.mjs): with two models, only what both agree on blocks, and
  // "missing" never does — verify.mjs already proved content completeness in code (run 153).
  const gate = reviewGate(review, b);
  const worseB = (b?.pages || []).filter(p => p.verdict === 'worse').map(p => p.page);
  review.second = b ? { model: b.model, pages: b.pages } : null;
  review.agreed = gate.agreed;
  review.verdict = gate.verdict;
  review.summary = review.verdict === 'hold'
    ? `${gate.worse.length ? `Worse than their site: ${gate.worse.join(', ')}${worseB.length ? ` (second model: ${worseB.join(', ') || 'none'})` : ''}. ` : ''}${gate.agreed.length ? `Both reviewers found broken pages: ${gate.brokenBoth.join(', ')}.` : ''}`
    : review.summary;
  review.notes = (review.pages || []).flatMap(p => [...(p.missing || []).map(m => `${p.page} missing: ${m}`), ...(p.broken || []).map(x => `${p.page}: ${x}`)]);
} catch (e) {
  review = { verdict: 'not reviewed', reason: e.message.slice(0, 200) };
}
fs.writeFileSync('out/build/review.json', JSON.stringify(review, null, 1));
console.log(`Design review: ${review.verdict}${review.model ? ` (${review.model})` : ''}${review.summary ? ' - ' + review.summary : ''}`);
for (const p of review.pages || []) if ((p.missing || []).length || (p.broken || []).length) console.log(`  ${p.page}: ${p.verdict}; missing: ${(p.missing || []).join('; ') || '-'}; broken: ${(p.broken || []).join('; ') || '-'}`);
