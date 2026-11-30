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

/** Navigation in the same order as the business's original site; a page appears only if it has content.
 *  Labels follow the business's own wording (site.labels). `children` become a dropdown. */
const L = (k: string, d: string) => site.labels[k] ?? d;
export type NavLink = { href: string; label: string; children?: { href: string; label: string }[] };
const aboutKids = [
  ...(site.team ? [{ href: '/team', label: L('team', 'Our Team') }] : []),
  ...(site.news ? [{ href: '/news', label: L('news', 'News & Events') }] : []),
];
export const navLinks: NavLink[] = [
  { href: '/', label: L('home', 'Home') },
  ...(site.aboutPage ? [{ href: '/about', label: L('about', 'About'), ...(aboutKids.length ? { children: [{ href: '/about', label: L('profile', 'Our Profile') }, ...aboutKids] } : {}) }] : []),
  ...(site.products ? [{ href: '/products', label: L('products', 'Products') }] : []),
  { href: '/services', label: L('services', 'Services') },
  ...(site.process ? [{ href: '/process', label: L('process', 'Our Process') }] : []),
  ...(site.careers ? [{ href: '/careers', label: L('careers', 'Careers') }] : []),
  ...(site.gallery ? [{ href: '/gallery', label: L('gallery', 'Gallery') }] : []),
  ...(site.clients ? [{ href: '/clients', label: L('clients', site.clients.heading.length <= 18 ? site.clients.heading : 'Clients') }] : []),
  ...(site.blog ? [{ href: '/blog', label: L('blog', 'Blog') }] : []),
  { href: '/contact', label: L('contact', 'Contact') },
];
// Two pages never share a label: the later one falls back to its plain name.
{ const seen = new Set<string>(); const plain: Record<string, string> = { '/products': 'Products', '/services': 'Services', '/process': 'Our Process', '/careers': 'Careers', '/gallery': 'Gallery', '/clients': 'Clients', '/blog': 'Blog', '/contact': 'Contact', '/about': 'About' };
  for (const l of navLinks) { if (seen.has(l.label.toLowerCase()) && plain[l.href]) l.label = plain[l.href]; seen.add(l.label.toLowerCase()); } }
export const label = L;
/** Link for a service title: its own page when the site has service pages. */
export const serviceHref = (title: string) => site.servicePages?.find(p => p.title === title) ? `/services/${site.servicePages!.find(p => p.title === title)!.slug}` : '/services';

export const name = site.business.name;
export const plainName = name.replace(/[™®]/g, '').trim();
export const phone = site.business.phones[0] ?? '';
export const tel = phone ? 'tel:' + phone.replace(/[^\d+]/g, '') : '';
export const wa = site.business.whatsapp ? `https://wa.me/${site.business.whatsapp.replace(/\D/g, '')}` : '';
export const email = site.business.emails[0] ?? '';
