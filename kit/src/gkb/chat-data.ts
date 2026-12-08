// Answers for the GKB demo chat assistant, built at build time ONLY from the business's own published
// content (src/content/site.json). It never invents prices, timelines or availability. Served as
// /gkb-chat.json and fetched the first time someone opens the chat (src/gkb/chat.ts).
import { site, serviceHref, label, plainName, route } from '../lib/site';
import { GKB } from './index';

export interface Link { text: string; href: string }
export interface Intent { keys: string[]; reply: string; links?: Link[]; chips: string[] }
export interface ChatData { start: Intent; fallback: Intent; intents: Intent[] }

const b = site.business;
const name = plainName;
const contactLine = [
  b.phones.length ? `call ${b.phones.slice(0, 2).join(' or ')}` : '',
  b.whatsapp ? `WhatsApp ${b.whatsapp}` : '',
  b.emails.length ? `email ${b.emails[0]}` : '',
].filter(Boolean).join(', ');
const firstSentence = (s: string, n = 260) => { const m = s.match(/^.{40,}?[.!?](\s|$)/); const t = (m ? m[0] : s).trim(); return t.length > n ? t.slice(0, t.lastIndexOf(' ', n)) + '…' : t; };
// A link only to a page their site has (src/lib/site.ts route), at its own path.
type Kind = Parameters<typeof route>[0];
const page = (kind: Kind, text: string): Link[] => { const href = route(kind); return href ? [{ text, href }] : []; };
// Words that identify a service in a question ("ceiling", "blinds", "kitchen"); generic words are dropped.
const STOP = new Set(['and', 'the', 'for', 'with', 'works', 'work', 'services', 'service', 'design', 'designs', 'interior', 'interiors', 'false', 'systems', 'system', 'ward']);
// A service named only with generic words ("Designs", "Interior Works") keeps those words: without keys it could never
// be asked about (SN Space, run 48: its one service "Designs" had none, and the chat check failed).
const keysOf = (t: string) => {
  const all = t.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3);
  const own = all.filter(w => !STOP.has(w));
  return own.length ? own : all;
};

const CHIPS = ['What do you do?', 'See projects', 'Where are you?', 'Phone number'];
const contact: Link[] = page('contact', label('contact', 'Contact'));

const intents: Intent[] = [
  { keys: ['call me', 'callback', 'call back', 'book', 'appointment', 'consult', 'site visit', 'meet', 'contact me', 'quote me'],
    reply: `This is a concept website, so it can't book visits or pass on your details. To speak to ${name}, ${contactLine || 'use the contact page'}.`,
    links: contact, chips: ['What do you do?', 'Where are you?'] },
  { keys: ['price', 'cost', 'budget', 'quote', 'quotation', 'estimate', 'how much', 'rate', 'charges', 'lakh', 'per sq'],
    reply: `${name} does not publish prices on its website; every project is quoted individually. For a quote, ${contactLine || 'use the contact page'}.`,
    links: contact, chips: ['What do you do?', 'Book a visit'] },
  { keys: ['where', 'address', 'location', 'office', 'directions', 'located', 'map'],
    reply: b.address ? `${name} is at ${b.address}.` : `The website does not list an address.${contactLine ? ' You can ' + contactLine + '.' : ''}`,
    links: contact, chips: ['Phone number', 'Opening hours'] },
  { keys: ['phone', 'number', 'mobile', 'email', 'mail', 'contact', 'reach', 'whatsapp'],
    reply: contactLine ? `You can ${contactLine}.` : 'The contact details are at the bottom of every page.',
    links: contact, chips: ['Where are you?', 'What do you do?'] },
  { keys: ['hours', 'open', 'timing', 'timings', 'closed', 'sunday', 'working days'],
    reply: b.hours ? `Opening hours: ${b.hours}.` : `The website does not list opening hours.${b.phones[0] ? ' Call ' + b.phones[0] + ' to check.' : ''}`,
    chips: ['Where are you?', 'Phone number'] },
  { keys: ['what do you do', 'services', 'service', 'offer', 'speciali', 'provide', 'do you do'],
    reply: `${name} offers ${site.services.items.length} services: ${site.services.items.map(s => s.title).join(', ')}.`,
    links: page('services', `All ${label('services', 'services').toLowerCase()}`), chips: ['See projects', 'How do you work?'] },
  // One intent per service, answered from that service's own page when it has one.
  ...site.services.items.map(s => {
    const p = site.servicePages?.find(x => x.title === s.title);
    const tab = site.serviceDetails?.tabs.find(x => x.title === s.title);
    const text = p?.paragraphs[0] ?? tab?.paragraphs[0] ?? s.text;
    return { keys: keysOf(s.title), reply: text ? `${s.title}: ${firstSentence(text)}` : `Yes, ${name} offers ${s.title}.`,
      links: [{ text: p ? `${s.title}${p.images.length ? ` (${p.images.length} photos)` : ''}` : label('services', 'Services'), href: serviceHref(s.title) }],
      chips: ['See projects', 'Book a visit'] };
  }).filter(i => i.keys.length),
  { keys: ['project', 'portfolio', 'previous', 'example', 'gallery', 'photos', 'pictures', 'done before'],
    reply: site.gallery ? `The ${label('gallery', 'gallery').toLowerCase()} has ${site.gallery.groups.reduce((n, g) => n + g.images.length, 0)} photos of ${name}'s own work: ${site.gallery.groups.map(g => g.title).slice(0, 8).join(', ')}.`
      : `The photos on this site are ${name}'s own work.`,
    links: page('gallery', label('gallery', 'Gallery')), chips: ['What do you do?', 'Book a visit'] },
  ...(site.process ? [{ keys: ['process', 'how do you work', 'steps', 'procedure', 'stages', 'timeline'],
    reply: `${site.process.heading}: ${site.process.steps.map((s, i) => `${i + 1}. ${s.title}`).join(', ')}.`,
    links: page('process', label('process', 'Our Process')), chips: ['Book a visit', 'See projects'] }] : []),
  ...(site.clients ? [{ keys: ['client', 'clients', 'customers', 'worked with', 'companies', 'who have you'],
    reply: site.clients.names.length ? `${name} lists ${site.clients.names.length} clients, including ${site.clients.names.slice(0, 8).join(', ')}.`
      : `${name} shows ${site.clients.logos.length} client logos on its website.`,
    links: page('clients', label('clients', 'Clients')), chips: ['See projects', 'What do you do?'] }] : []),
  ...(site.team ? [{ keys: ['team', 'founder', 'owner', 'architect', 'engineer', 'people', 'staff'],
    reply: site.team.members.map(m => `${m.name}${m.role ? ` (${m.role})` : ''}`).join(', ') + '.',
    links: page('team', label('team', 'Our Team')), chips: ['How long in business?', 'What do you do?'] }] : []),
  { keys: ['who are you', 'about', 'experience', 'years', 'company', 'since', 'how long', 'history'],
    reply: firstSentence(site.aboutPage?.intro[0] ?? site.intro?.paragraphs[0] ?? b.description, 320),
    links: page('about', label('about', 'About')), chips: ['What do you do?', 'See projects'] },
  { keys: ['instagram', 'facebook', 'linkedin', 'youtube', 'social', 'follow'],
    reply: Object.keys(b.socials).length ? `Find ${name} on ${Object.keys(b.socials).map(k => k[0].toUpperCase() + k.slice(1)).join(', ')}. The links are at the bottom of every page.` : 'The website does not list social media accounts.',
    chips: ['See projects'] },
  { keys: ['gkb', 'built this', 'made this', 'this site', 'this website', 'concept', 'who made', 'redesign'],
    reply: `This is an unofficial website concept built by ${GKB.name}, not the official ${name} website. Talk to our expert on ${GKB.phone}.`,
    links: [{ text: `Call ${GKB.name}`, href: `tel:${GKB.tel}` }], chips: ['What do you do?'] },
  { keys: ['hi', 'hello', 'hey', 'namaste', 'good morning', 'good evening', 'hii'],
    reply: `Hello! I can answer questions about ${name}: services, projects, location and how to get in touch.`, chips: CHIPS },
  { keys: ['thank', 'thanks', 'great', 'okay', 'bye', 'nice'],
    reply: `You're welcome.${b.phones[0] ? ` To talk to ${name}, call ${b.phones[0]}.` : ''}`, chips: ['What do you do?'] },
];

export const chatData = (): ChatData => ({
  start: { keys: [], reply: `Hi! I'm a demo assistant for this ${name} concept. I answer only from what ${name} publishes on its website. Ask about services, projects or how to get in touch.`, chips: CHIPS },
  fallback: { keys: [], reply: `I can only answer from what ${name} publishes on its website, and I couldn't find that.${contactLine ? ' For anything else, ' + contactLine + '.' : ''}`, links: contact, chips: CHIPS },
  intents,
});
