// Interface behaviours shared by every page. Re-runs after every page transition.
//   [data-menu-toggle]      opens/closes the mobile menu ([data-menu])
//   [data-nav-bar]          data-scrolled="true" after 40 px
//   [data-lightbox]         photo links open PhotoSwipe (loaded on first click), stepping within data-group
//   [data-magnetic]         buttons drift toward the pointer · [data-glow] cards light up under the pointer
//   [data-rail]             draggable sideways rail (Embla, loaded only where used): [data-rail-viewport/-prev/-next/-progress]
//   [data-tilt]             gentle 3D tilt toward the pointer (mouse only)
//   [data-depth]            hero photo layer ([data-depth-layer]) leans toward the pointer; rAF runs only while it moves
//   [data-carousel]         review carousel: arrows, dots, autoplay (paused on hover/focus/touch)
//   [data-tabs]             accessible tabs (arrow keys); without JavaScript every panel shows
//   [data-filter]           gallery filter chips
//   [data-preview]          list whose items (data-img) swap a shared preview photo on hover/focus (mouse only)
//   form[data-demo-form]    demo enquiry: shows a note, sends and stores nothing
//   img[loading=lazy]       start downloading about two screens ahead (native lazy loading starts too late inside
//                           CSS columns and sideways rails, so photos landed after they were already on screen)
//   GKB watermark + chat    hide while the footer credit band is on screen (an open chat stays)
// The lightbox's styles load with the page (all CSS is inlined, astro.config.mjs): loaded on first click they were a
// file that no longer exists (Sakae, run 88, 9 Dec 2026: no photo opened).
import 'photoswipe/style.css';
let ahead: IntersectionObserver | null = null;
function loadAhead() {
  ahead?.disconnect();
  // Photos inside a sideways rail are clipped by it, so the rail is watched and all its photos load together.
  const eager = (el: Element) => (el.tagName === 'IMG' ? [el] : [...el.querySelectorAll('img[loading="lazy"]')]).forEach(i => { (i as HTMLImageElement).loading = 'eager'; });
  ahead = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; eager(e.target); ahead?.unobserve(e.target); }),
    { rootMargin: '200% 0px 200% 0px' });
  document.querySelectorAll('[data-rail], [data-carousel]').forEach(r => ahead!.observe(r));
  document.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach(i => { if (!i.closest('[data-rail], [data-carousel]')) ahead!.observe(i); });
}
function setup() {
  // Only after the page (and its hero photo) has loaded: earlier, these downloads competed with the hero.
  if (document.readyState === 'complete') loadAhead(); else addEventListener('load', loadAhead, { once: true });
  const ac = new AbortController();
  const on = (t: EventTarget, e: string, f: EventListener, o: AddEventListenerOptions = {}) => t.addEventListener(e, f, { ...o, signal: ac.signal });
  const fine = matchMedia('(pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Mobile menu: focus moves in on open and back to the button on close, Escape closes, and crossing to
  // desktop width closes it (the toggle is hidden there, so an open menu could never be dismissed).
  document.querySelectorAll<HTMLButtonElement>('[data-menu-toggle]').forEach(btn => {
    const menu = document.querySelector<HTMLElement>('[data-menu]');
    const isOpen = () => btn.getAttribute('aria-expanded') === 'true';
    const setOpen = (open: boolean, focus = true) => {
      btn.setAttribute('aria-expanded', String(open));
      // The menu starts below the bar (and the GKB strip above it), whatever their height on this device.
      const barBottom = document.querySelector('[data-nav-bar]')?.getBoundingClientRect().bottom ?? 120;
      menu?.style.setProperty('--mmenu-top', `${Math.round(Math.max(barBottom, 0) + 28)}px`);
      if (menu) menu.scrollTop = 0;
      menu?.toggleAttribute('data-open', open);
      document.body.style.overflow = open ? 'hidden' : '';
      if (open) menu?.querySelector<HTMLElement>('a[href], button')?.focus();
      else if (focus) btn.focus();
    };
    on(btn, 'click', () => setOpen(!isOpen()));
    on(document, 'keydown', e => { if ((e as KeyboardEvent).key === 'Escape' && isOpen()) setOpen(false); });
    let wasNarrow = innerWidth <= 1080;
    on(window, 'resize', () => { const narrow = innerWidth <= 1080; if (wasNarrow && !narrow && isOpen()) setOpen(false, false); wasNarrow = narrow; }, { passive: true });
    menu?.addEventListener('click', e => { if ((e.target as HTMLElement).closest('a')) setOpen(false, false); }, { signal: ac.signal });
  });

  // Nav state
  const bar = document.querySelector<HTMLElement>('[data-nav-bar]');
  const onScroll = () => bar?.setAttribute('data-scrolled', String(scrollY > 40));
  onScroll(); on(window, 'scroll', onScroll, { passive: true });
  // Menu too long for one row (their menu, their words): the bar switches to the menu button, as on phones, instead
  // of letting labels wrap or run into the logo and the call button.
  // Measured on the visible items only: a closed dropdown's panel (hidden, but laid out) must not count, or a menu
  // ending in "More" looked too long and Tanmaya showed the menu button on a 1440 px screen. First the bar tightens
  // its spacing (data-tight); only if that is not enough does it switch to the menu button (data-compact).
  const fit = () => {
    if (!bar) return;
    bar.removeAttribute('data-compact'); bar.removeAttribute('data-tight');
    const ul = bar.querySelector<HTMLElement>('nav[aria-label="Main"] > ul'), cta = bar.querySelector<HTMLElement>('.nav__cta'), brand = bar.querySelector<HTMLElement>('.nav__brand');
    if (!ul || !ul.offsetWidth || !ul.children.length) return;
    const over = () => {
      const items = [...ul.children].map(li => (li.firstElementChild as HTMLElement).getBoundingClientRect());
      const first = items[0], last = items[items.length - 1], gap = 16, c = cta?.offsetWidth ? cta.getBoundingClientRect() : null;
      const lh = parseFloat(getComputedStyle(ul.querySelector('a')!).fontSize) * 2.6; // one line plus its padding
      return last.right > innerWidth - 8 || (c && (c.right > innerWidth - 8 || last.right + gap > c.left))
        || (brand && first.left < brand.getBoundingClientRect().right + gap) || items.some(r => r.height > lh);
    };
    if (!over()) return;
    bar.setAttribute('data-tight', '');
    if (over()) bar.setAttribute('data-compact', '');
  };
  fit(); on(window, 'resize', fit, { passive: true }); document.fonts?.ready.then(fit);

  // Lightbox: PhotoSwipe (pinch-zoom, swipe, keyboard), loaded only when a photo is first opened. Steps within data-group.
  document.querySelectorAll<HTMLAnchorElement>('[data-lightbox]').forEach(a => on(a, 'click', async e => {
    e.preventDefault();
    const g = a.dataset.group;
    const list = [...document.querySelectorAll<HTMLAnchorElement>(g ? `[data-lightbox][data-group="${g}"]` : '[data-lightbox]')].filter(x => x.offsetParent !== null);
    const { default: PhotoSwipe } = await import('photoswipe');
    const pswp = new PhotoSwipe({
      dataSource: list.map(x => ({ src: x.href, width: Number(x.dataset.w) || 1600, height: Number(x.dataset.h) || 1200, alt: x.querySelector('img')?.alt || '' })),
      index: Math.max(0, list.indexOf(a)), bgOpacity: 0.94, showHideAnimationType: 'fade', wheelToZoom: true,
    });
    // PhotoSwipe ignores close() while its open fade runs, so an Escape pressed then was lost and the photo stayed
    // open (Perfect Spaces, run 150, 14 Dec 2026: "the photo lightbox does not close with Escape"). Kept for the end.
    // Our own listener, registered before init(): PhotoSwipe attaches its keyboard listener only after its
    // decode delay (50-250 ms), so an Escape in that window — easy on a fast local server, regress run 33,
    // Rainbow /page-22 — never reaches PhotoSwipe at all, including via its 'keydown' event. Ours catches it.
    let closeAfter = false;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !pswp.opener.isOpen) closeAfter = true; };
    document.addEventListener('keydown', onKey);
    pswp.on('openingAnimationEnd', () => { if (closeAfter) pswp.close(); });
    pswp.on('destroy', () => document.removeEventListener('keydown', onKey));
    pswp.init();
  }));

  // Magnetic buttons: drift a few pixels toward the pointer (mouse only).
  if (fine) document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach(el => {
    on(el, 'pointermove', e => { const r = el.getBoundingClientRect(); const x = (e as PointerEvent).clientX - r.left - r.width / 2, y = (e as PointerEvent).clientY - r.top - r.height / 2;
      el.style.transform = `translate(${(x * 0.18).toFixed(1)}px, ${(y * 0.3).toFixed(1)}px)`; });
    on(el, 'pointerleave', () => { el.style.transform = ''; });
  });

  // Cursor glow: cards with [data-glow] light up where the pointer is (CSS reads --mx/--my).
  if (fine) document.querySelectorAll<HTMLElement>('[data-glow]').forEach(el => on(el, 'pointermove', e => {
    const r = el.getBoundingClientRect(); el.style.setProperty('--mx', `${(e as PointerEvent).clientX - r.left}px`); el.style.setProperty('--my', `${(e as PointerEvent).clientY - r.top}px`);
  }));

  // Rails: draggable sideways rails (Embla), loaded only on pages that have one. Without JavaScript the rail
  // is a native horizontal scroller.
  const rails = document.querySelectorAll<HTMLElement>('[data-rail]');
  if (rails.length) import('embla-carousel').then(({ default: Embla }) => rails.forEach(r => {
    const vp = r.querySelector<HTMLElement>('[data-rail-viewport]'); if (!vp) return;
    const api = Embla(vp, { align: 'start', containScroll: 'trimSnaps', dragFree: true });
    r.dataset.ready = 'true';
    const bar = r.querySelector<HTMLElement>('[data-rail-progress]');
    const paint = () => bar?.style.setProperty('--p', String(Math.max(0.08, Math.min(1, api.scrollProgress()))));
    api.on('scroll', paint); api.on('reInit', paint); paint();
    r.querySelector('[data-rail-prev]')?.addEventListener('click', () => api.scrollPrev(), { signal: ac.signal });
    r.querySelector('[data-rail-next]')?.addEventListener('click', () => api.scrollNext(), { signal: ac.signal });
    ac.signal.addEventListener('abort', () => api.destroy());
  }));

  // Hero depth: eased toward the pointer; the animation-frame loop stops as soon as the layer settles.
  if (fine) document.querySelectorAll<HTMLElement>('[data-depth]').forEach(box => {
    const layer = box.querySelector<HTMLElement>('[data-depth-layer]'); if (!layer) return;
    let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
    const tick = () => {
      cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08;
      layer.style.transform = `perspective(1400px) translate3d(${(-cx * 22).toFixed(2)}px, ${(-cy * 14).toFixed(2)}px, 0) rotateY(${(cx * 2.6).toFixed(3)}deg) rotateX(${(-cy * 1.8).toFixed(3)}deg) scale(1.07)`;
      raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.0015 ? requestAnimationFrame(tick) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
    on(box, 'pointermove', e => { const r = box.getBoundingClientRect(); tx = ((e as PointerEvent).clientX - r.left) / r.width - 0.5; ty = ((e as PointerEvent).clientY - r.top) / r.height - 0.5; kick(); });
    on(box, 'pointerleave', () => { tx = 0; ty = 0; kick(); });
    ac.signal.addEventListener('abort', () => cancelAnimationFrame(raf));
  });

  // 3D tilt
  if (fine) document.querySelectorAll<HTMLElement>('[data-tilt]').forEach(el => {
    on(el, 'pointermove', e => {
      const r = el.getBoundingClientRect(), x = ((e as PointerEvent).clientX - r.left) / r.width - .5, y = ((e as PointerEvent).clientY - r.top) / r.height - .5;
      el.style.transform = `perspective(900px) rotateY(${x * 7}deg) rotateX(${-y * 7}deg) scale(1.02)`;
    });
    on(el, 'pointerleave', () => { el.style.transform = ''; });
    el.style.transition = 'transform .5s cubic-bezier(.2,.7,.2,1)';
  });

  // Carousel
  document.querySelectorAll<HTMLElement>('[data-carousel]').forEach(c => {
    const track = c.querySelector<HTMLElement>('[data-car-track]')!, items = [...track.children] as HTMLElement[];
    const dots = c.querySelector<HTMLElement>('[data-car-dots]')!;
    const perView = () => Math.max(1, Math.round(track.clientWidth / (items[0]?.clientWidth || 1)));
    const pages = () => Math.max(1, items.length - perView() + 1);
    const current = () => Math.round(track.scrollLeft / ((items[1]?.offsetLeft ?? 0) - (items[0]?.offsetLeft ?? 0) || 1));
    const go = (i: number) => { const n = pages(); const k = ((i % n) + n) % n; track.scrollTo({ left: items[k].offsetLeft - items[0].offsetLeft }); };
    const paint = () => {
      const n = pages(), cur = Math.min(current(), n - 1);
      if (dots.children.length !== n) dots.innerHTML = Array.from({ length: n }, (_, i) => `<button type="button" aria-label="Show review ${i + 1}"></button>`).join('');
      [...dots.children].forEach((d, i) => d.setAttribute('aria-current', String(i === cur)));
    };
    paint();
    on(track, 'scroll', () => requestAnimationFrame(paint), { passive: true });
    on(window, 'resize', paint);
    on(dots, 'click', e => { const b = (e.target as HTMLElement).closest('button'); if (b) go([...dots.children].indexOf(b)); });
    c.querySelector('[data-car-prev]') && on(c.querySelector('[data-car-prev]')!, 'click', () => go(current() - 1));
    c.querySelector('[data-car-next]') && on(c.querySelector('[data-car-next]')!, 'click', () => go(current() + 1));
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      let paused = false;
      ['pointerenter', 'focusin', 'touchstart'].forEach(ev => on(c, ev, () => { paused = true; }, { passive: true }));
      ['pointerleave', 'focusout'].forEach(ev => on(c, ev, () => { paused = false; }));
      const timer = setInterval(() => { if (!paused && !document.hidden) go(current() + 1); }, 6000);
      ac.signal.addEventListener('abort', () => clearInterval(timer));
    }
  });

  // Tabs
  document.querySelectorAll<HTMLElement>('[data-tabs]').forEach(box => {
    const tabs = [...box.querySelectorAll<HTMLButtonElement>('[role="tab"]')], panels = [...box.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
    box.dataset.enhanced = 'true';
    const select = (i: number, focus = false) => {
      tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
      panels.forEach((p, k) => { p.hidden = k !== i; });
      if (focus) tabs[i].focus();
    };
    tabs.forEach((t, i) => {
      on(t, 'click', () => select(i));
      on(t, 'keydown', e => {
        const k = (e as KeyboardEvent).key, n = tabs.length;
        if (['ArrowDown', 'ArrowRight'].includes(k)) { e.preventDefault(); select((i + 1) % n, true); }
        if (['ArrowUp', 'ArrowLeft'].includes(k)) { e.preventDefault(); select((i - 1 + n) % n, true); }
      });
    });
    select(0);
  });

  // Gallery filter
  document.querySelectorAll<HTMLElement>('[data-filter]').forEach(box => {
    const chips = [...box.querySelectorAll<HTMLButtonElement>('[data-filter-value]')];
    const items = [...document.querySelectorAll<HTMLElement>('[data-filter-item]')];
    chips.forEach(ch => on(ch, 'click', () => {
      const v = ch.dataset.filterValue;
      chips.forEach(c => c.setAttribute('aria-pressed', String(c === ch)));
      items.forEach(it => { it.hidden = !(v === 'all' || it.dataset.filterItem === v); });
    }));
  });

  // Service list photo preview
  document.querySelectorAll<HTMLElement>('[data-preview]').forEach(box => {
    const im = box.querySelector<HTMLImageElement>('[data-preview-img]'); if (!im) return;
    box.querySelectorAll<HTMLElement>('[data-img]').forEach(it => {
      const show = () => { if (im.dataset.cur === it.dataset.img) return; im.dataset.cur = it.dataset.img; im.style.opacity = '0';
        const n = new Image(); n.src = it.dataset.img!; n.decode().catch(() => {}).finally(() => { im.srcset = ''; im.src = n.src; im.style.opacity = '1'; }); };
      on(it, 'pointerenter', show); on(it, 'focusin', show);
    });
  });

  // Demo form
  document.querySelectorAll<HTMLFormElement>('form[data-demo-form]').forEach(f => on(f, 'submit', e => {
    e.preventDefault();
    f.querySelector('[data-demo-note]')?.removeAttribute('hidden');
    f.querySelector('button')?.setAttribute('disabled', '');
  }));

  // GKB watermark hides at the credit band
  const wm = document.querySelector<HTMLElement>('[data-gkb="watermark"]'), credit = document.querySelector('[data-gkb="credit"]');
  if (wm && credit) {
    const chat = document.querySelector<HTMLElement>('[data-gkb="chatbot"]');
    const io = new IntersectionObserver(([e]) => { wm.dataset.hidden = String(e.isIntersecting); if (chat) chat.dataset.hidden = String(e.isIntersecting); });
    io.observe(credit); ac.signal.addEventListener('abort', () => io.disconnect());
  }

  // Photos far from their frame's shape are shown whole (global.css .is-whole), on every screen size: phone and desktop
  // frames differ. Banners (hero, page banner, call to action) and client logos keep their crop.
  // The blurred copy behind it is the very file the photo shows (currentSrc, already downloaded, so no new request),
  // set once the photo has loaded. Before 14 Dec 2026 it was set at once from img.src: a lazy photo has no currentSrc
  // yet, so every gallery photo's full-size original loaded as a CSS background, lazy or not (The Zencraft Interiors,
  // run 147: /projects 5.1 MB, 58 originals, before scrolling on a phone).
  const wholeBg = (img: HTMLImageElement, par: HTMLElement) => {
    const set = () => { if (img.currentSrc) par.style.setProperty('--whole-bg', `url("${img.currentSrc}")`); };
    if (img.complete && img.currentSrc) set(); else img.addEventListener('load', set, { once: true, signal: ac.signal });
  };
  const judge = (img: HTMLImageElement) => {
    if (img.closest('[data-slot="hero"], [data-slot="pageHero"], [data-slot="cta"], [data-slot="logos"], .pswp, [data-gkb]')) return;
    const w = +(img.getAttribute('width') || 0) || img.naturalWidth, h = +(img.getAttribute('height') || 0) || img.naturalHeight;
    const b = img.getBoundingClientRect(); if (!w || !h || b.width < 80 || b.height < 80) return;
    const fr = b.width / b.height, nr = w / h, far = Math.max(fr, nr) / Math.min(fr, nr) > 1.6, par = img.parentElement!;
    if (far && (img.classList.contains('is-whole') || getComputedStyle(img).objectFit === 'cover')) {
      img.classList.add('is-whole'); par.classList.add('has-whole'); if (getComputedStyle(img).position === 'static') img.style.position = 'relative'; if (getComputedStyle(par).position === 'static') par.style.position = 'relative'; wholeBg(img, par);
    } else if (!far && img.classList.contains('is-whole')) { img.classList.remove('is-whole'); par.classList.remove('has-whole'); }
  };
  // Each photo is judged again whenever its frame changes size, not only at load and on a window resize: a photo
  // without a size yet (a closed tab or accordion, a rail before it starts, a section laid out late) was never judged,
  // and its frame cropped it hard (services, projects, about, highlights: 27 daily runs ended on "cropped too hard",
  // 7-14 Dec 2026). Showing it whole changes only how it fills its frame, never the frame's size: no loop.
  const wholePhotos = () => document.querySelectorAll<HTMLImageElement>('main img').forEach(judge);
  // Coalesce resize callbacks into one rAF pass (deduplicated): a gallery resizing mid-scroll otherwise
  // re-judges every photo (rect + computed style each) on every callback.
  const queued = new Set<HTMLImageElement>();
  let rafPending = false;
  const sized = new ResizeObserver(es => {
    es.forEach(e => queued.add(e.target as HTMLImageElement));
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; const batch = [...queued]; queued.clear(); batch.forEach(judge); });
  });
  document.querySelectorAll<HTMLImageElement>('main img').forEach(i => sized.observe(i));
  ac.signal.addEventListener('abort', () => sized.disconnect());
  wholePhotos(); on(window, 'resize', wholePhotos, { passive: true }); addEventListener('load', wholePhotos, { once: true });

  document.addEventListener('astro:before-swap', () => { ac.abort(); document.body.style.overflow = ''; }, { once: true });
}
document.addEventListener('astro:page-load', setup);

export {}; // module scope (keeps setup() private to this file)
