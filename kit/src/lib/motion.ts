// All scroll motion for every site, driven by data attributes in the markup:
//   data-reveal            fade + rise into view (data-reveal="stagger" animates direct children one by one)
//   data-parallax="0.15"   moves at a different speed while scrolling (positive = slower)
//   data-count             counts up the leading number in its text
//   data-draw="x" | "y"    a line that draws itself across (x) or down (y) as its parent scrolls through view
// The preset (calm | editorial | lively | drift | crisp | cinematic) comes from <html data-motion>; its parameters from
// <html data-reveal-style> (rise | fade | scale | slide: how blocks arrive, global.css) and data-pace (even | brisk:
// a quarter faster). Everything is skipped for
// people who ask their device to reduce motion. Re-runs after every page transition.
// Speed: GSAP (about 70 KB) is only downloaded on pages that use parallax, counters or drawn lines; smooth
// scrolling (Lenis) runs on requestAnimationFrame. Content already on screen at load is shown at once (no fade).
import type Lenis from 'lenis'; // type only: the class is dynamic-imported in start(), after the reduced-motion check
type GSAP = typeof import('gsap').gsap;

const PRESETS = {
  calm: { dur: 0.6, y: 20, stagger: 0.06, parallax: 0.7 },
  editorial: { dur: 0.55, y: 32, stagger: 0.08, parallax: 1 },
  lively: { dur: 0.45, y: 44, stagger: 0.05, parallax: 1.4 },
  drift: { dur: 0.95, y: 30, stagger: 0.11, parallax: 1.7 },
  crisp: { dur: 0.32, y: 12, stagger: 0.035, parallax: 0.4 },
  cinematic: { dur: 0.8, y: 60, stagger: 0.12, parallax: 1.25 },
} as const;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let lenis: Lenis | null = null;
let ctx: { revert(): void } | null = null;
let raf = 0;
let rafOn = false;
const loop = (t: number) => { if (rafOn) { lenis?.raf(t); raf = requestAnimationFrame(loop); } };
// Pause the smooth-scroll loop while the tab is hidden (it would otherwise run forever in the background).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { rafOn = false; cancelAnimationFrame(raf); }
  else if (lenis && !rafOn) { rafOn = true; raf = requestAnimationFrame(loop); }
});
let run = 0; // bumps on every page change, so a late GSAP download never animates a page that is gone
let ST: { update(): void; getAll(): { kill(): void }[] } | null = null;

let io: IntersectionObserver | null = null;

function start() {
  const root = document.documentElement;
  if (reduced()) { root.classList.remove('js-motion'); return; }
  const base = PRESETS[(root.dataset.motion as keyof typeof PRESETS) || 'calm'] ?? PRESETS.calm;
  const pace = root.dataset.pace === 'brisk' ? 0.75 : 1;
  const p = { ...base, dur: base.dur * pace, stagger: base.stagger * pace };
  root.style.setProperty('--rv-y', `${p.y}px`); root.style.setProperty('--rv-d', `${p.dur}s`); root.style.setProperty('--rv-s', `${p.stagger * 1000}ms`);
  const me = ++run;
  // Anything already on screen is shown as it is: a fade on first paint only makes the page look slow.
  const fold = innerHeight * 0.9;
  document.querySelectorAll<HTMLElement>('[data-reveal]').forEach(el => { if (el.getBoundingClientRect().top < fold) el.classList.add('is-in', 'rv-done'); });
  root.classList.add('js-motion');

  // Lenis downloads only now (after the reduced-motion return above): reduced-motion visitors never pay for it.
  import('lenis').then(({ default: Lenis }) => {
    if (me !== run) return;
    lenis = new Lenis({ lerp: 0.14, smoothWheel: true }); // follows the wheel closely: content arrives when the user expects it
    lenis.on('scroll', () => ST?.update());
    rafOn = true;
    raf = requestAnimationFrame(loop);
  }).catch(() => {});

  // Reveals: one IntersectionObserver + CSS transitions (global.css), not one GSAP ScrollTrigger per element:
  // a long page has 50+ of them and each trigger measures layout, which blocked phones at load.
  const settle = (p.dur + 12 * p.stagger) * 1000 + 150;
  io = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    const el = e.target; el.classList.add('is-in'); io?.unobserve(el);
    setTimeout(() => el.classList.add('rv-done'), settle);
  }),
    { rootMargin: '0px 0px 8% 0px' }); // starts just before the block reaches the screen, so nothing waits in view
  // data-reveal="words": wrap each word (text-only headings) so the words can rise one by one.
  document.querySelectorAll<HTMLElement>('[data-reveal="words"]').forEach(el => {
    if (el.dataset.split || el.children.length) return;
    const words = (el.textContent || '').trim().split(/\s+/);
    el.textContent = '';
    words.forEach((w, i) => { const o = document.createElement('span'); o.className = 'w'; const n = document.createElement('span'); n.style.setProperty('--i', String(i)); n.textContent = w; o.append(n); el.append(o, document.createTextNode(i < words.length - 1 ? ' ' : '')); });
    el.dataset.split = 'true';
  });
  document.querySelectorAll<HTMLElement>('[data-reveal]:not(.rv-done)').forEach(el => {
    if (el.dataset.reveal === 'stagger') [...el.children].forEach((c, i) => (c as HTMLElement).style.setProperty('--i', String(Math.min(i, 12))));
    io!.observe(el);
  });

  // GSAP waits until the page has loaded and the browser is idle, so it never competes with the hero photo.
  if (document.querySelector('[data-parallax], [data-draw], [data-count]')) {
    const go = () => Promise.all([import('gsap'), import('gsap/ScrollTrigger')]).then(([{ gsap }, { ScrollTrigger }]) => {
      if (me !== run) return;
      gsap.registerPlugin(ScrollTrigger); ST = ScrollTrigger;
      ctx = scrollMotion(gsap, p.parallax);
    });
    const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(() => go(), { timeout: 1500 }) : setTimeout(go, 200));
    if (document.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true });
  }
}

function scrollMotion(gsap: GSAP, parallax: number) {
  return gsap.context(() => {
    gsap.utils.toArray<HTMLElement>('[data-parallax]').forEach(el => {
      const speed = parseFloat(el.dataset.parallax || '0.15') * parallax;
      gsap.fromTo(el, { yPercent: -speed * 50 }, {
        yPercent: speed * 50, ease: 'none',
        scrollTrigger: { trigger: el.parentElement || el, start: 'top bottom', end: 'bottom top', scrub: true },
      });
    });
    gsap.utils.toArray<HTMLElement>('[data-draw]').forEach(el => {
      const x = el.dataset.draw !== 'y';
      gsap.fromTo(el, { [x ? 'scaleX' : 'scaleY']: 0 }, {
        [x ? 'scaleX' : 'scaleY']: 1, ease: 'none', transformOrigin: x ? 'left center' : 'center top',
        scrollTrigger: { trigger: el.parentElement || el, start: 'top 75%', end: 'bottom 55%', scrub: 0.6 },
      });
    });
    gsap.utils.toArray<HTMLElement>('[data-count]').forEach(el => {
      const m = (el.textContent || '').match(/^(\D*)(\d+)(.*)$/s);
      if (!m) return;
      const obj = { v: 0 }, end = parseInt(m[2], 10);
      // The real figure stays on the element while it counts: screen readers announce it (not 0, 1, 2...), and
      // verify.mjs reads it (a check that ran mid-count saw "39-60 days" for "45-60 days").
      el.dataset.value = el.textContent || ''; el.setAttribute('aria-label', el.dataset.value);
      gsap.to(obj, {
        v: end, duration: 1.4, ease: 'power2.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true },
        onUpdate: () => { el.textContent = `${m[1]}${Math.round(obj.v)}${m[3]}`; },
      });
    });
  });
}

function stop() {
  run++;
  io?.disconnect(); io = null;
  ctx?.revert(); ctx = null;
  rafOn = false;
  cancelAnimationFrame(raf);
  lenis?.destroy(); lenis = null;
  ST?.getAll().forEach(t => t.kill());
}

document.addEventListener('astro:page-load', start);
document.addEventListener('astro:before-swap', stop);
