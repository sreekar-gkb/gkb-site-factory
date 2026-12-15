// Step 7 of the daily pipeline: draft the outreach email for a site that passed every check and is live.
// Nothing is sent. The draft goes into the morning digest with one-click links that open it, ready to
// send, in the sender's own mailbox (Gmail / Google Workspace compose link, or the default mail app).
//
// The wording is a fixed template. Every claim in it is a measured fact: the business's current site
// numbers come from our audit (data/scores.json, Lighthouse mobile), the concept's from Lighthouse on the
// live URL after deploy (out/build/verify.json is updated by deploy.mjs), so both are measured over the internet.
// Usage: LIVE_URL=https://<project>.pages.dev node pipeline/email.mjs     writes out/build/email.json + email.md
import fs from 'node:fs';

const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const site = JSON.parse(fs.readFileSync('out/build/content.json', 'utf8'));
const verify = JSON.parse(fs.readFileSync('out/build/verify.json', 'utf8'));
const scores = JSON.parse(fs.readFileSync('data/scores.json', 'utf8'));
const sender = fs.existsSync('config/sender.json') ? JSON.parse(fs.readFileSync('config/sender.json', 'utf8'))
  : { name: '<your name>', role: '<your role>', email: '<you>@gkblabs.com', company: 'GKB Labs', phone: '+91 91212 35038' };
const LIVE = process.env.LIVE_URL || `https://${T.project}.pages.dev`;

if (!verify.passed) { console.error('Site did not pass verification: no email is drafted.'); process.exit(1); }
const to = site.business.emails[0];
if (!to) { console.error('No email address on their site: goes to the call/WhatsApp list instead.'); process.exit(2); }

const old = scores.find(s => s.slug === T.slug)?.lighthouse || null;
// Live Lighthouse missing (deploy.mjs flags it): the numbers in verify.json are then local-runner timings,
// not measured over the internet, so no speed claim may use them.
const now = verify.lighthouse_live_missing ? null : verify.lighthouse;
if (!now) console.log('No live Lighthouse numbers: speed claims suppressed (local numbers are not presented as measured).');
const name = site.business.name.replace(/[™®]/g, '').trim();

// Up to three improvements, strongest first, only where both numbers exist and the gain is real.
const points = [];
if (old && now) {
  if (old.lcp_s && now.lcp_s && old.lcp_s - now.lcp_s >= 1.5) points.push(`The main page appears in ${now.lcp_s} s on a phone instead of ${old.lcp_s} s.`);
  if (old.weight_kb && now.weight_kb && old.weight_kb / now.weight_kb >= 2) points.push(`The home page downloads ${Math.round(now.weight_kb)} KB instead of ${(old.weight_kb / 1024).toFixed(1)} MB, so it loads well on mobile data.`);
  if (old.a11y && now.a11y && now.a11y - old.a11y >= 10) points.push(`Accessibility score ${now.a11y}/100 (your current site: ${old.a11y}/100).`);
  if (old.perf && now.perf && now.perf - old.perf >= 10 && points.length < 3) points.push(`Google's mobile speed score ${now.perf}/100 (your current site: ${old.perf}/100).`);
}
const photos = site.images.length, groups = (site.gallery?.groups || site.servicePages || []).map(g => g.title);
if (points.length < 3) points.push(`All ${photos} of your project photos in a proper gallery${groups.length ? `, organised into ${groups.slice(0, 6).join(', ')}${groups.length > 6 ? ' and more' : ''}` : ''}.`);
if (points.length < 3 && site.servicePages) points.push(`A page for each of your ${site.servicePages.length} services, each with its own photos.`);
const bullets = points.slice(0, 3).map(p => `- ${p}`).join('\n');

const subject = `A free website concept for ${name}`;
const body = `Hello ${name} team,

I'm ${sender.name} from ${sender.company}, Hyderabad. We build websites for interior design studios, and we made a free concept of a new website for ${name}, using the text and project photos from your current site:

${LIVE}

What is different:
${bullets}

It is an unofficial concept: it is not listed on Google, and nothing is published under your name. If you would rather we take it down, just reply and we will.

If you like it, I'd be happy to show you how it could go live on your own domain. You can reply here or call me on ${sender.phone}.

Best regards,
${sender.name}
${sender.role}, ${sender.company}
${sender.email} · ${sender.phone}

If you'd prefer not to hear from us again, reply "no thanks" and we won't contact you.`;

const enc = encodeURIComponent;
const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${enc(to)}&su=${enc(subject)}&body=${enc(body)}`;
const mailto = `mailto:${to}?subject=${enc(subject)}&body=${enc(body)}`;
const draft = { slug: T.slug, to, subject, body, live: LIVE, links: { gmail, mailto }, facts: { old, now }, follow_up_after_days: 5, created: new Date().toISOString() };
fs.writeFileSync('out/build/email.json', JSON.stringify(draft, null, 1));
fs.writeFileSync('out/build/email.md', `**To:** ${to}  \n**Subject:** ${subject}\n\n${body}\n\n[Open in Gmail](${gmail}) · [Open in mail app](${mailto})\n`);
console.log(`Email drafted to ${to} (${points.length} measured points, ${body.length} chars; mailto link ${mailto.length} chars)`);
if (mailto.length > 2000) console.log('Note: long mailto link; some desktop mail apps truncate past ~2000 characters. The Gmail link has no such limit.');
