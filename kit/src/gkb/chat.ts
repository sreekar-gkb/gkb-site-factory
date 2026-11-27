// Mandatory GKB demo chat assistant (client side). Matches the visitor's question against the intents in
// /gkb-chat.json (built from the business's own content). Nothing is sent anywhere or stored: the only
// request is fetching that static file the first time the chat opens.
import type { ChatData, Intent } from './chat-data';

let data: ChatData | null = null;
const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, ' ').trim().split(/\s+/).join(' ')} `;
// The intent with the most keyword hits wins; short keys must match whole words; longer keys can match the
// start of a word ("ceiling" matches "ceilings", "partition" matches "partitions").
function answer(q: string): Intent {
  const text = words(q);
  let best: Intent | null = null, score = 0;
  for (const it of data!.intents) {
    const s = it.keys.reduce((n, k) => n + (k.length <= 3 ? (text.includes(` ${k} `) ? 1 : 0) : (text.includes(` ${k}`) ? 1 + k.length / 100 : 0)), 0);
    if (s > score) { best = it; score = s; }
  }
  return best ?? data!.fallback;
}

function setup() {
  const root = document.querySelector<HTMLElement>('[data-gkb="chatbot"]');
  if (!root || root.dataset.ready) return;
  root.dataset.ready = 'true';
  const toggle = root.querySelector<HTMLButtonElement>('[data-gkb="chat-toggle"]')!;
  const panel = root.querySelector<HTMLElement>('.gkb-chat__panel')!;
  const list = root.querySelector<HTMLElement>('.gkb-chat__list')!;
  const chips = root.querySelector<HTMLElement>('.gkb-chat__chips')!;
  const form = root.querySelector<HTMLFormElement>('form')!;
  const input = root.querySelector<HTMLInputElement>('[data-gkb="chat-input"]')!;

  const say = (from: 'bot' | 'you', it: Intent | string) => {
    const p = document.createElement('div');
    p.className = `gkb-chat__msg gkb-chat__msg--${from}`;
    const t = document.createElement('p'); t.textContent = typeof it === 'string' ? it : it.reply; p.append(t);
    if (typeof it !== 'string' && it.links?.length) {
      for (const l of it.links) { const a = document.createElement('a'); a.href = l.href; a.textContent = `${l.text} →`; p.append(a); }
    }
    list.append(p); list.scrollTop = list.scrollHeight;
    if (typeof it !== 'string') {
      chips.replaceChildren(...it.chips.map(c => { const b = document.createElement('button'); b.type = 'button'; b.textContent = c; b.onclick = () => ask(c); return b; }));
    }
  };
  const ask = (q: string) => { if (!q.trim() || !data) return; say('you', q.trim()); say('bot', answer(q)); input.value = ''; };

  const open = async (v: boolean) => {
    root.dataset.open = String(v); toggle.setAttribute('aria-expanded', String(v)); panel.hidden = !v;
    toggle.setAttribute('aria-label', v ? 'Close chat' : 'Open chat assistant');
    if (!v) return toggle.focus();
    if (!data) {
      try { data = await (await fetch('/gkb-chat.json')).json(); say('bot', data!.start); }
      catch { say('bot', 'The assistant could not load. Please use the contact page.'); }
    }
    input.focus();
  };
  toggle.addEventListener('click', () => open(root.dataset.open !== 'true'));
  root.querySelector('[data-chat-close]')!.addEventListener('click', () => open(false));
  root.addEventListener('keydown', e => { if (e.key === 'Escape' && root.dataset.open === 'true') open(false); });
  form.addEventListener('submit', e => { e.preventDefault(); ask(input.value); });
  // Links inside answers navigate with the page transition and leave the chat open (transition:persist).
}
document.addEventListener('astro:page-load', setup);
export {};
