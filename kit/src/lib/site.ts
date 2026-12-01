// Loads and validates the two input files once. Every page and component imports from here.
import rawSite from '../content/site.json';
import rawSpec from '../design/spec.json';
import { SiteSchema, SpecSchema, type Site, type Spec } from './schema';

function load<T>(name: string, schema: { safeParse: (v: unknown) => any }, raw: unknown): T {
  const r = schema.safeParse(raw);
  if (!r.success) throw new Error(`${name} is invalid:\n` + r.error.issues.map((i: any) => `  ${i.path.join('.')}: ${i.message}`).join('\n'));
  return r.data as T;
}

export const site = load<Site>('src/content/site.json', SiteSchema, rawSite);
export const spec = load<Spec>('src/design/spec.json', SpecSchema, rawSpec);

const byId = new Map(site.images.map(i => [i.id, i]));
export const img = (id: string) => {
  const i = byId.get(id);
  if (!i) throw new Error(`src/content/site.json uses photo ${id}, which is not in images[]`);
  return i;
};
/** A photo for a page's banner: from spec.pageImages, else the hero photo. */
export const pageImage = (page: string) => spec.pageImages[page] ?? site.hero.image;

/** Page names in the business's own words (site.labels), e.g. label('gallery', 'Gallery'). */
const L = (k: string, d: string) => site.labels[k] ?? d;
export const label = L;

// ---------- pages ----------
// One concept page per page of their site (site.pages, written by pipeline/lib/map.mjs), at the same path.
// Older content files have no page list: then one page per section the content has, at the kit's own paths.
export type PageKind = Site['pages'][number]['kind'];
export type PageEntry = { path: string; from: string; label: string; kind: PageKind; ref?: string; more?: string };
function defaultPages(): PageEntry[] {
  const P = (kind: PageKind, path: string, label: string, ref?: string): PageEntry => ({ kind, path, label, from: path, ref });
  return [
    P('home', '/', L('home', 'Home')),
    ...(site.aboutPage ? [P('about', '/about', L('about', 'About'))] : []),
    ...(site.team ? [P('team', '/team', L('team', 'Our Team'))] : []),
    ...(site.news ? [P('news', '/news', L('news', 'News & Events'))] : []),
    ...(site.products ? [P('products', '/products', L('products', 'Products'))] : []),
    P('services', '/services', L('services', 'Services')),
    ...(site.servicePages ?? []).map(sp => P('service', `/services/${sp.slug}`, sp.title, sp.slug)),
    ...(site.process ? [P('process', '/process', L('process', 'Our Process'))] : []),
    ...(site.careers ? [P('careers', '/careers', L('careers', 'Careers'))] : []),
    ...(site.gallery ? [P('gallery', '/gallery', L('gallery', 'Gallery'))] : []),
    ...(site.clients ? [P('clients', '/clients', L('clients', site.clients.heading.length <= 18 ? site.clients.heading : 'Clients'))] : []),
    ...(site.blog ? [P('blog', '/blog', L('blog', 'Blog'))] : []),
    ...(site.extraPages ?? []).map(x => P('page', `/${x.id}`, x.title, x.id)),
    P('contact', '/contact', L('contact', 'Contact')),
  ];
}
export const pages: PageEntry[] = site.pages.length ? site.pages : defaultPages();
// Every page needs the content its template shows; a readable error beats a blank page.
{
  const has: Record<PageKind, (ref?: string) => unknown> = {
    home: () => true, contact: () => true, services: () => true, about: () => site.aboutPage, process: () => site.process, clients: () => site.clients,
    team: () => site.team, news: () => site.news, careers: () => site.careers, products: () => site.products, blog: () => site.blog,
    gallery: r => site.gallery && (!r || r.split(',').every(n => site.gallery!.groups[+n])),
    service: r => site.servicePages?.some(s => s.slug === r), page: r => site.extraPages?.some(x => x.id === r), faq: r => site.extraPages?.some(x => x.id === r && x.faq.length),
  };
  const seen = new Set<string>();
  for (const p of pages) {
    if (!has[p.kind](p.ref)) throw new Error(`src/content/site.json pages: ${p.path} is a "${p.kind}" page${p.ref ? ` (${p.ref})` : ''}, but site.json has no content for it`);
    if (p.more && !site.extraPages?.some(x => x.id === p.more)) throw new Error(`src/content/site.json pages: ${p.path} shows extra page "${p.more}", which is not in extraPages`);
    if (seen.has(p.path)) throw new Error(`src/content/site.json pages: ${p.path} is listed twice`);
    seen.add(p.path);
  }
}
/** Path of the concept page of a kind (and ref), or undefined when their site has no such page.
 *  For galleries without a ref: the main gallery page (the one without a ref), else their first gallery page. */
export const route = (kind: PageKind, ref?: string) =>
  (ref != null ? pages.find(p => p.kind === kind && p.ref === ref) : pages.find(p => p.kind === kind && !p.ref) ?? pages.find(p => p.kind === kind))?.path;
/** Whether a section has its own page (else its content is shown on the home page, see pages/index.astro). */
export const hasPage = (kind: PageKind) => pages.some(p => p.kind === kind);

/** Navigation: their own menu (site.menu, mirrored), else their pages in the order of their site, with service pages
 *  and gallery group pages as dropdowns under their parent page. Only links to pages that exist here. */
export type NavLink = { href: string; label: string; children?: { href: string; label: string }[] };
const built = new Set(pages.map(p => p.path));
export const navLinks: NavLink[] = (() => {
  if (site.menu.length) {
    const out: NavLink[] = [];
    for (const m of site.menu) {
      const kids = m.children.filter(c => built.has(c.path)).map(c => ({ href: c.path, label: c.label }));
      const href = m.path && built.has(m.path) ? m.path : kids[0]?.href;
      if (href) out.push({ href, label: m.label, ...(kids.length ? { children: kids } : {}) });
    }
    // Pages their menu does not list stay reachable from the footer and page links; the menu stays as theirs.
    if (out.some(l => l.href === '/')) return out;
    return [{ href: '/', label: L('home', 'Home') }, ...out];
  }
  const svcParent = pages.find(p => p.kind === 'services'), galParent = pages.find(p => p.kind === 'gallery' && !p.ref);
  const childOf = (p: PageEntry) => (p.kind === 'service' && svcParent) ? svcParent : (p.kind === 'gallery' && p.ref && galParent) ? galParent : null;
  const top: NavLink[] = [];
  for (const p of pages) {
    const parent = childOf(p);
    if (!parent) { top.push({ href: p.path, label: p.label }); continue; }
    const t = top.find(l => l.href === parent.path) ?? (top.push({ href: parent.path, label: parent.label }), top[top.length - 1]);
    t.children ??= [{ href: parent.path, label: parent.label }];
    t.children.push({ href: p.path, label: p.label });
  }
  // A parent page listed after its children keeps one entry.
  return top.filter((l, i) => top.findIndex(x => x.href === l.href) === i);
})();
// Two pages never share a label: the later one gets its page title instead.
{ const seen = new Set<string>(); for (const l of navLinks) { if (seen.has(l.label.toLowerCase())) { const p = pages.find(x => x.path === l.href); if (p && p.label !== l.label) l.label = p.label; } seen.add(l.label.toLowerCase()); } }

export const name = site.business.name;
export const plainName = name.replace(/[™®]/g, '').trim();
export const phone = site.business.phones[0] ?? '';
export const tel = phone ? 'tel:' + phone.replace(/[^\d+]/g, '') : '';
export const wa = site.business.whatsapp ? `https://wa.me/${site.business.whatsapp.replace(/\D/g, '')}` : '';
export const email = site.business.emails[0] ?? '';

/** Links used across sections. A page their site does not have is never linked: the contact link falls back to
 *  their phone or email, the others are left out (undefined). */
export const links = {
  contact: route('contact') ?? (tel || (email ? `mailto:${email}` : '/')),
  services: route('services'),
  about: route('about'),
  process: route('process'),
  gallery: route('gallery'),
  clients: route('clients'),
};
/** Link for a service title: its own page, else their services page, else their gallery, else contact. */
export const serviceHref = (title: string) => {
  const sp = site.servicePages?.find(p => p.title === title);
  return (sp && route('service', sp.slug)) ?? links.services ?? links.gallery ?? links.contact;
};
