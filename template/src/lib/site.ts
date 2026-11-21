// Typed access to the business's own content, harvested from its current website by the factory.
// Every page, text block and image in site.json is rendered somewhere; the factory's verifier checks it.
import data from '@/content/site.json';

export type Block =
  | { t: 'h'; level: number; text: string }
  | { t: 'p'; text: string }
  | { t: 'list'; items: string[] }
  | { t: 'quote'; text: string }
  | { t: 'img'; ids: string[] };

export interface Img { id: string; src: string; w: number; h: number; alt: string }
export interface Page { path: string; title: string; label: string; blocks: Block[] }
export interface Business {
  name: string; tagline: string; description: string; website: string;
  phones: string[]; emails: string[]; whatsapp: string; address: string; hours: string;
  socials: Record<string, string>;
}
export interface Site { business: Business; logo: string | null; pages: Page[]; footer: Block[]; images: Img[] }

export const site = data as unknown as Site;
const byId = new Map(site.images.map(i => [i.id, i]));

export const img = (id: string): Img | undefined => byId.get(id);
export const imgs = (ids: string[]): Img[] => ids.map(id => byId.get(id)).filter((i): i is Img => !!i);
export const home = site.pages.find(p => p.path === '/') ?? site.pages[0];
export const pageByPath = (path: string) => site.pages.find(p => p.path === path);
export const navItems = site.pages.map(p => ({ href: p.path, label: p.label }));

/** Images on a page, in order (the hero picks from these; the page body still renders all of them). */
export const pageImages = (p: Page): Img[] => imgs(p.blocks.flatMap(b => (b.t === 'img' ? b.ids : [])));

export const tel = (phone: string) => 'tel:' + phone.replace(/[^\d+]/g, '');

/** Splits a page's blocks into sections at every h1/h2, so the design can lay out each section. */
export function sections(blocks: Block[]): { heading?: string; blocks: Block[] }[] {
  const out: { heading?: string; blocks: Block[] }[] = [];
  let cur: { heading?: string; blocks: Block[] } = { blocks: [] };
  for (const b of blocks) {
    if (b.t === 'h' && b.level <= 2) {
      if (cur.heading !== undefined || cur.blocks.length) out.push(cur);
      cur = { heading: b.text, blocks: [] };
    } else cur.blocks.push(b);
  }
  if (cur.heading !== undefined || cur.blocks.length) out.push(cur);
  return out;
}
