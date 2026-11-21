// Demo chat assistant: an intent matcher over the business's own published facts (site.json).
// It never invents prices, timelines or availability, and nothing is sent or stored.
import { site, type Block } from '@/lib/site';

export interface ChatOut { reply: string; chips: string[] }
interface Intent { keys: string[]; reply: string; chips: string[] }

const b = site.business;
const name = b.name;
const phone = b.phones[0] ?? '';
const contactLine = [
  b.phones.length ? `call ${b.phones.join(' or ')}` : '',
  b.whatsapp ? `WhatsApp ${b.whatsapp}` : '',
  b.emails.length ? `email ${b.emails.join(' or ')}` : '',
].filter(Boolean).join(', ');

const textOf = (blocks: Block[]) => blocks.flatMap(x => (x.t === 'p' || x.t === 'quote' ? [x.text] : x.t === 'list' ? x.items : []));
const findPage = (re: RegExp) => site.pages.find(p => re.test(p.path) || re.test(p.title));
const headingsOf = (blocks: Block[]) => blocks.filter((x): x is Extract<Block, { t: 'h' }> => x.t === 'h').map(x => x.text);
const short = (s: string, n = 320) => (s.length > n ? s.slice(0, s.lastIndexOf(' ', n)) + '…' : s);

const servicesPage = findPage(/service|what-we-do|offer|solution/i);
const projectsPage = findPage(/project|portfolio|gallery|work/i);
const aboutPage = findPage(/about|who-we-are|story|company/i);
const services = servicesPage ? [...headingsOf(servicesPage.blocks), ...servicesPage.blocks.flatMap(x => (x.t === 'list' ? x.items : []))].slice(0, 12) : [];
const projects = projectsPage ? headingsOf(projectsPage.blocks).slice(0, 12) : [];
const about = aboutPage ? textOf(aboutPage.blocks)[0] : b.description;
const socials = Object.entries(b.socials).filter(([, u]) => u);

const INTENTS: Intent[] = [
  { keys: ['call me', 'callback', 'book', 'appointment', 'consult', 'visit', 'meet', 'contact me'],
    reply: `This is a concept website, so it can't book visits or pass on your details. To speak to ${name}, ${contactLine || 'use the contact details on this site'}.`,
    chips: ['What do you design?', 'Where are you?'] },
  { keys: ['price', 'cost', 'budget', 'quote', 'estimate', 'how much', 'rate', 'charges', 'lakh'],
    reply: `${name} quotes per project. For a quote, ${contactLine || 'contact the studio'}.`,
    chips: ['What do you design?', 'Book a visit'] },
  { keys: ['where', 'address', 'location', 'office', 'directions', 'located'],
    reply: b.address ? `${name} is at ${b.address}.` : `The website does not list an address. ${contactLine ? 'You can ' + contactLine + '.' : ''}`,
    chips: ['Phone number', 'Opening hours'] },
  { keys: ['phone', 'number', 'email', 'mail', 'contact', 'reach', 'whatsapp'],
    reply: contactLine ? `You can ${contactLine}.` : 'The contact details are at the bottom of every page.',
    chips: ['Where are you?', 'What do you design?'] },
  { keys: ['hours', 'open', 'timing', 'timings', 'closed', 'sunday'],
    reply: b.hours ? `Opening hours: ${b.hours}.` : `The website does not list opening hours. ${phone ? 'Call ' + phone + ' to check.' : ''}`,
    chips: ['Where are you?', 'Phone number'] },
  { keys: ['service', 'services', 'design', 'kitchen', 'wardrobe', 'ceiling', 'interior', 'villa', 'apartment', 'office', 'what do you', 'offer'],
    reply: services.length ? `${name} offers: ${services.join(', ')}.` : short(b.description || `${name} is an interior design studio in Hyderabad.`),
    chips: ['See projects', 'Book a visit'] },
  { keys: ['project', 'portfolio', 'work', 'previous', 'example', 'gallery', 'photos'],
    reply: projects.length ? `Projects on the site include ${projects.join(', ')}. Open the ${projectsPage?.label ?? 'projects'} page to see the photos.`
      : `The photos on this site are ${name}'s own work.`,
    chips: ['What do you design?', 'Book a visit'] },
  { keys: ['who', 'about', 'team', 'founder', 'experience', 'years', 'company'],
    reply: about ? short(about) : `${name} is an interior design business in Hyderabad.`,
    chips: ['What do you design?', 'See projects'] },
  { keys: ['instagram', 'facebook', 'linkedin', 'youtube', 'social', 'follow'],
    reply: socials.length ? `Find ${name} on ${socials.map(([k]) => k[0].toUpperCase() + k.slice(1)).join(', ')}. The links are at the bottom of the page.` : 'The website does not list social media accounts.',
    chips: ['See projects'] },
  { keys: ['gkb', 'built this', 'made this', 'this site', 'concept', 'who made'],
    reply: 'This is an unofficial website concept built by GKB Labs. Talk to our expert on +91 75950 22726.',
    chips: ['What do you design?'] },
  { keys: ['hi', 'hello', 'hey', 'namaste', 'good morning', 'good evening'],
    reply: `Hello! I can answer questions about ${name}: services, projects, location and how to get in touch.`,
    chips: ['What do you design?', 'See projects', 'Where are you?'] },
  { keys: ['thank', 'thanks', 'great', 'ok', 'okay', 'bye'],
    reply: `You're welcome.${phone ? ` To talk to ${name}, call ${phone}.` : ''}`,
    chips: ['What do you design?'] },
];

const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, ' ').trim().split(/\s+/).join(' ')} `;

export const START: ChatOut = {
  reply: `Hi! I'm a demo assistant for this ${name} concept. Ask about services, projects or how to get in touch.`,
  chips: ['What do you design?', 'See projects', 'Where are you?'],
};

/** Picks the intent with the most keyword hits; short keys must match whole words. */
export function answer(message: string): ChatOut {
  const text = words(message);
  let best: Intent | null = null, score = 0;
  for (const it of INTENTS) {
    const s = it.keys.reduce((n, k) => n + (k.length <= 3 ? (text.includes(` ${k} `) ? 1 : 0) : (text.includes(k) ? 1 : 0)), 0);
    if (s > score) { best = it; score = s; }
  }
  return best ?? { reply: `I can only answer from what ${name} publishes on its website. ${contactLine ? 'For anything else, ' + contactLine + '.' : ''}`, chips: START.chips };
}
