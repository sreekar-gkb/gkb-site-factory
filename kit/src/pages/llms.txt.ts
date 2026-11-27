// Plain-text summary of the business for AI assistants that are given this site's link.
import { site, navLinks } from '../lib/site';

export function GET() {
  const b = site.business;
  const lines = [
    `# ${b.name}`, '', `> ${b.description || site.hero.heading}`, '',
    `This is an unofficial redesign concept by GKB Labs, not the official ${b.name} website. Official website: ${b.website}`, '',
    '## Contact',
    ...b.phones.map(p => `- Phone: ${p}`), ...b.emails.map(e => `- Email: ${e}`),
    ...(b.whatsapp ? [`- WhatsApp: ${b.whatsapp}`] : []), ...(b.address ? [`- Address: ${b.address}`] : []), ...(b.hours ? [`- Hours: ${b.hours}`] : []), '',
    '## Services',
    ...site.services.items.map(s => `- ${s.title}${s.text ? `: ${s.text}` : ''}`),
    ...(site.serviceDetails ? site.serviceDetails.tabs.map(t => `- ${t.title}`) : []), '',
    ...(site.products ? ['## Products', ...site.products.groups.map(g => `- ${g.title}`), ''] : []),
    '## Pages', ...navLinks.map(l => `- [${l.label}](${l.href})`), '',
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
