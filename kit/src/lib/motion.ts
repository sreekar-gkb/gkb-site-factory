// All scroll motion for every site, driven by data attributes in the markup:
//   data-reveal            fade + rise into view (data-reveal="stagger" animates direct children one by one)
//   data-parallax="0.15"   moves at a different speed while scrolling (positive = slower)
//   data-count             counts up the leading number in its text
//   data-draw="x" | "y"    a line that draws itself across (x) or down (y) as its parent scrolls through view
// The preset (calm | editorial | lively) comes from <html data-motion>. Everything is skipped for
// people who ask their device to reduce motion. Re-runs after every page transition.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

const PRESETS = {
  calm: { dur: 0.9, y: 24, stagger: 0.08, parallax: 0.7 },
  editorial: { dur: 0.7, y: 40, stagger: 0.12, parallax: 1 },
  lively: { dur: 0.55, y: 60, stagger: 0.07, parallax: 1.4 },
} as const;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let lenis: Lenis | null = null;
let ctx: gsap.Context | null = null;
let tick: ((t: number) => void) | null = null;

let io: IntersectionObserver | null = null;

function start() {
  const root = document.documentElement;
  if (reduced()) { root.classList.remove('js-motion'); return; }
  const p = PRESETS[(root.dataset.motion as keyof typeof PRESETS) || 'calm'] ?? PRESETS.calm;
  root.style.setProperty('--rv-y', `${p.y}px`); root.style.setProperty('--rv-d', `${p.dur}s`); root.style.setProperty('--rv-s', `${p.stagger * 1000}ms`);
  root.classList.add('js-motion');

  lenis = new Lenis({ duration: 1.1, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  tick = (t: number) => lenis?.raf(t * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);

  // Reveals: one IntersectionObserver + CSS transitions (global.css), not one GSAP ScrollTrigger per element:
  // a long page has 50+ of them and each trigger measures layout, which blocked phones at load.
  const settle = (p.dur + 12 * p.stagger) * 1000 + 150;
  io = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    const el = e.target; el.classList.add('is-in'); io?.unobserve(el);
    setTimeout(() => el.classList.add('rv-done'), settle);
  }),
    { rootMargin: '0px 0px -12% 0px' });
  // data-reveal="words": wrap each word (text-only headings) so the words can rise one by one.
  document.querySelectorAll<HTMLElement>('[data-reveal="words"]').forEach(el => {
    if (el.dataset.split || el.children.length) return;
    const words = (el.textContent || '').trim().split(/\s+/);
    el.textContent = '';
    words.forEach((w, i) => { const o = document.createElement('span'); o.className = 'w'; const n = document.createElement('span'); n.style.setProperty('--i', String(i)); n.textContent = w; o.append(n); el.append(o, document.createTextNode(i < words.length - 1 ? ' ' : '')); });
    el.dataset.split = 'true';
  });
  document.querySelectorAll<HTMLElement>('[data-reveal]').forEach(el => {
    if (el.dataset.reveal === 'stagger') [...el.children].forEach((c, i) => (c as HTMLElement).style.setProperty('--i', String(Math.min(i, 12))));
    io!.observe(el);
  });

  ctx = gsap.context(() => {
    gsap.utils.toArray<HTMLElement>('[data-parallax]').forEach(el => {
      const speed = parseFloat(el.dataset.parallax || '0.15') * p.parallax;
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
      gsap.to(obj, {
        v: end, duration: 1.4, ease: 'power2.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true },
        onUpdate: () => { el.textContent = `${m[1]}${Math.round(obj.v)}${m[3]}`; },
      });
    });
  });
}

function stop() {
  io?.disconnect(); io = null;
  ctx?.revert(); ctx = null;
  if (tick) gsap.ticker.remove(tick);
  lenis?.destroy(); lenis = null; tick = null;
  ScrollTrigger.getAll().forEach(t => t.kill());
}

document.addEventListener('astro:page-load', start);
document.addEventListener('astro:before-swap', stop);
