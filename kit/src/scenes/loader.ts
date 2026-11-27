// Mounts 3D layers only where they add something and cost nothing at load:
// - only on devices with a fine pointer (mouse/trackpad) and no reduced-motion / data-saver preference
// - WebGL is probed only when the element is on screen, after the page has loaded and gone idle
// - the real <img> stays underneath, and the canvas fades in only once its texture has loaded.
// Each scene module exports mount(canvas, options) => { dispose, ready }.
type Scene = { mount: (c: HTMLCanvasElement, o: any) => { dispose: () => void; ready: Promise<void> } };
const scenes: Record<string, () => Promise<Scene>> = {
  'hero-depth': () => import('./hero-depth'),
};

function webgl() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
const idle = (fn: () => void) => ('requestIdleCallback' in window ? (window as any).requestIdleCallback(fn, { timeout: 2500 }) : setTimeout(fn, 1200));

function setup() {
  const disposers: (() => void)[] = [];
  const ios: IntersectionObserver[] = [];
  const allowed = matchMedia('(pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator as any).connection?.saveData;
  if (!allowed) return;
  const start = () => document.querySelectorAll<HTMLElement>('[data-scene]').forEach(el => {
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      if (!webgl()) return;
      const load = scenes[el.dataset.scene || ''];
      if (!load) return;
      const css = getComputedStyle(document.documentElement);
      try {
        const { mount } = await load();
        const m = mount(el.querySelector('canvas')!, { photo: el.dataset.photo, accent: css.getPropertyValue('--accent').trim() });
        disposers.push(m.dispose);
        await m.ready;
        el.dataset.ready = 'true';
      } catch (err) { console.warn('3D layer skipped:', err); }
    });
    io.observe(el); ios.push(io);
  });
  if (document.readyState === 'complete') idle(start); else addEventListener('load', () => idle(start), { once: true });
  document.addEventListener('astro:before-swap', () => { ios.forEach(i => i.disconnect()); disposers.forEach(d => d()); }, { once: true });
}
document.addEventListener('astro:page-load', setup);

export {}; // module scope (keeps setup() private to this file)
