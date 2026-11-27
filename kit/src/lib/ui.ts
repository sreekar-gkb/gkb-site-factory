// Interface behaviours shared by every page. Re-runs after every page transition.
//   [data-menu-toggle]      opens/closes the mobile menu ([data-menu])
//   [data-nav-bar]          data-scrolled="true" after 40 px
//   [data-lightbox]         photo links open the shared <dialog id="lightbox">, stepping within data-group
//   [data-tilt]             gentle 3D tilt toward the pointer (mouse only)
//   [data-depth]            hero photo layer ([data-depth-layer]) leans toward the pointer; rAF runs only while it moves
//   [data-carousel]         review carousel: arrows, dots, autoplay (paused on hover/focus/touch)
//   [data-tabs]             accessible tabs (arrow keys); without JavaScript every panel shows
//   [data-filter]           gallery filter chips
//   [data-preview]          list whose items (data-img) swap a shared preview photo on hover/focus (mouse only)
//   form[data-demo-form]    demo enquiry: shows a note, sends and stores nothing
//   GKB watermark + chat    hide while the footer credit band is on screen (an open chat stays)
function setup() {
  const ac = new AbortController();
  const on = (t: EventTarget, e: string, f: EventListener, o: AddEventListenerOptions = {}) => t.addEventListener(e, f, { ...o, signal: ac.signal });
  const fine = matchMedia('(pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Mobile menu
  document.querySelectorAll<HTMLButtonElement>('[data-menu-toggle]').forEach(btn => on(btn, 'click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open));
    document.querySelector('[data-menu]')?.toggleAttribute('data-open', open);
    document.body.style.overflow = open ? 'hidden' : '';
  }));

  // Nav state
  const bar = document.querySelector<HTMLElement>('[data-nav-bar]');
  const onScroll = () => bar?.setAttribute('data-scrolled', String(scrollY > 40));
  onScroll(); on(window, 'scroll', onScroll, { passive: true });

  // Lightbox
  const dlg = document.getElementById('lightbox') as HTMLDialogElement | null;
  let list: HTMLAnchorElement[] = [], idx = 0;
  const show = (i: number) => {
    if (!dlg || !list.length) return;
    idx = (i + list.length) % list.length;
    const a = list[idx], im = dlg.querySelector('img')!, alt = a.querySelector('img')?.alt || '';
    im.src = a.href; im.alt = alt;
    dlg.querySelector('[data-lb-caption]')!.textContent = alt;
    dlg.querySelector('[data-count-label]')!.textContent = `${idx + 1} / ${list.length}`;
    if (!dlg.open) dlg.showModal();
  };
  document.querySelectorAll<HTMLAnchorElement>('[data-lightbox]').forEach(a => on(a, 'click', e => {
    e.preventDefault();
    const g = a.dataset.group;
    list = [...document.querySelectorAll<HTMLAnchorElement>(g ? `[data-lightbox][data-group="${g}"]` : '[data-lightbox]')].filter(x => x.offsetParent !== null);
    show(list.indexOf(a));
  }));
  if (dlg) {
    on(dlg.querySelector('[data-prev]')!, 'click', () => show(idx - 1));
    on(dlg.querySelector('[data-next]')!, 'click', () => show(idx + 1));
    on(dlg.querySelector('[data-close]')!, 'click', () => dlg.close());
    on(dlg, 'click', e => { if (e.target === dlg) dlg.close(); });
    on(dlg, 'keydown', e => { const k = (e as KeyboardEvent).key; if (k === 'ArrowLeft') show(idx - 1); if (k === 'ArrowRight') show(idx + 1); });
  }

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

  document.addEventListener('astro:before-swap', () => { ac.abort(); document.body.style.overflow = ''; }, { once: true });
}
document.addEventListener('astro:page-load', setup);

export {}; // module scope (keeps setup() private to this file)
