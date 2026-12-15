// The deploy gate on the design review (pipeline/review-ai.mjs), extracted so it can be tested
// without model calls. What may stop a deploy:
//   - With ONE model: that model calling a page "worse" (unchanged — a single opinion is all there is).
//   - With TWO models: only what BOTH agree on — both calling the same page "worse", or both reporting
//     something BROKEN on the same page.
// "Missing" never blocks when two models reviewed: pipeline/verify.mjs has already proved, in code,
// that every text block, photo and page of theirs is present on the built site, while the reviewer
// compares slices of two differently-ordered pages and reads a section that sits lower on our page
// (or below the slice) as missing. Run 153 (14 Dec 2026): a site that passed all 25 checks was held
// because both models called sections "missing" that verify had passed — and because the FIRST
// model's "worse" alone vetoed it even where the second model agreed with neither page.
// Missing items stay in the review notes for a person to read; they just cannot veto on their own.
export function reviewGate(a, b) {
  const worseA = (a?.pages || []).filter(p => p.verdict === 'worse').map(p => p.page);
  if (!b) return { verdict: worseA.length ? 'hold' : 'publish', worse: worseA, worseBoth: [], brokenBoth: [], agreed: [] };
  const worseB = new Set((b.pages || []).filter(p => p.verdict === 'worse').map(p => p.page));
  const worseBoth = worseA.filter(p => worseB.has(p));
  const broken = r => new Map((r?.pages || []).map(p => [p.page, p.broken || []]));
  const ia = broken(a), ib = broken(b);
  const brokenBoth = [...ia].filter(([pg, l]) => l.length && (ib.get(pg) || []).length).map(([pg, l]) => pg);
  const agreed = brokenBoth.map(pg => `${pg}: ${ia.get(pg).join('; ')} | second model: ${ib.get(pg).join('; ')}`);
  return { verdict: worseBoth.length || brokenBoth.length ? 'hold' : 'publish', worse: worseA, worseBoth, brokenBoth, agreed };
}
