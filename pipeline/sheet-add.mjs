// Adds a newly deployed site to the contacts Google Sheet ("Sites" tab), through the sheet's Apps Script web app
// (sheet/apps-script.gs; set up in sheet/README.md). The contact details are the studio's own: its Google Maps listing
// (data/businesses.json) first, then what was harvested from its original website. GKB Labs' number is never sent.
//   node pipeline/sheet-add.mjs daily              after Daily site: the site, if it went live
//   node pipeline/sheet-add.mjs all                every live site in registry/kit-sites.json (the sheet skips known ones)
//   node pipeline/sheet-add.mjs project <project>  one live site
//   node pipeline/sheet-add.mjs rows               every live site's row as JSON (sends nothing; used by the daily sheet check)
// Needs SHEET_WEBHOOK_URL; without it nothing is sent. SHEET_DRY=1 prints instead of sending. Never fails a run.
import fs from 'node:fs';

const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const host = u => String(u || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
const GKB = /7595\D*0?22726/;
const JUNK = /(my-domain|teknik|example|domain\.com|sentry|wixpress|gkb|@gmil\.|^builder@|^usoffice@)/i;
const phone = p => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length === 12 && !GKB.test(d) ? `+${d.slice(0, 2)} ${d.slice(2, 7)} ${d.slice(7)}` : null;
};
const uniq = a => [...new Set(a.filter(Boolean))];
const businesses = (() => { const b = read('data/businesses.json') || []; return Array.isArray(b) ? b : Object.values(b); })();

export function siteRow(project, url) {
  // This run's build folder counts only when it is this project's (a local out/build can be another site's).
  const built = read('out/build/target.json')?.project === project;
  const c = (read(`sites/${project}/content.json`) || (built && read('out/build/content.json')) || {}).business || {};
  const t = read(`sites/${project}/target.json`) || (built && read('out/build/target.json')) || {};
  const reg = (read('registry/kit-sites.json') || []).find(x => x.project === project) || {};
  const website = c.website || t.website || '';
  const name = (reg.name || c.name || t.name || project).split(' (')[0];
  const b = businesses.find(x => website && x.website && host(x.website) === host(website))
    || businesses.find(x => x.name && x.name.toLowerCase().startsWith(name.toLowerCase())) || {};
  const phones = uniq([b.phone, ...(c.phones || [])].map(phone));
  const d = host(website || b.website);
  const emails = uniq([...String(b.emails || '').split(/[,;]/), ...(c.emails || [])].map(e => e.trim().toLowerCase()))
    .filter(e => e.includes('@') && !JUNK.test(e))
    .sort((x, y) => (x.endsWith('@' + d) ? 0 : 1) - (y.endsWith('@' + d) ? 0 : 1));
  // Area: the Maps listing, else the locality just before "Hyderabad" in the address.
  const addr = b.address || c.address || '';
  const area = b.area || (addr.match(/,\s*([^,]+),\s*Hyderabad/) || [])[1] || '';
  return {
    studio: name, area: area.trim(), phone: phones[0] || '', email: emails[0] || '', whatsapp: phone(c.whatsapp) || '',
    otherPhones: phones.slice(1).join(', '), otherEmails: emails.slice(1).join(', '),
    website: website || b.website || '', redesign: url || reg.url || '',
  };
}

async function send(sites) {
  sites = sites.filter(s => s.redesign && s.studio);
  if (!sites.length) { console.log('Sheet: nothing to add'); return; }
  if (process.env.SHEET_DRY) { console.log('Sheet (dry run, not sent):\n' + JSON.stringify(sites, null, 1)); return; }
  const url = process.env.SHEET_WEBHOOK_URL;
  if (!url) { console.log('Sheet: SHEET_WEBHOOK_URL not set, nothing sent'); return; }
  try {
    // Apps Script answers with a redirect to the result, which fetch follows as a GET.
    const r = await fetch(url.trim(), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ sites }), redirect: 'follow', signal: AbortSignal.timeout(60000) });
    const body = await r.text();
    console.log(`Sheet: HTTP ${r.status} ${body.slice(0, 400)}`);
  } catch (e) { console.log(`Sheet: failed: ${e.message}`); }
}

const [mode, arg] = process.argv.slice(2);
if (mode === 'daily') {
  const s = read('out/build/status.json') || {}, T = read('out/build/target.json') || s.target || {};
  if (s.outcome === 'live' && s.live && T.project) await send([siteRow(T.project, s.live)]);
  else console.log('Sheet: not live, nothing sent');
} else if (mode === 'all') {
  await send((read('registry/kit-sites.json') || []).filter(x => x.url).map(x => siteRow(x.project, x.url)));
} else if (mode === 'project' && arg) {
  await send([siteRow(arg)]);
} else if (mode === 'rows') {
  // Every live site's row as JSON, sends nothing: for the daily sheet check that runs in Claude.
  console.log(JSON.stringify((read('registry/kit-sites.json') || []).filter(x => x.url).map(x => siteRow(x.project, x.url)), null, 1));
} else if (mode) console.log('Usage: node pipeline/sheet-add.mjs daily | all | rows | project <project>');
