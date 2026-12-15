// One automatic repair round for a site whose checks failed (out/build/verify.json), whatever checked it: the local
// verify, the Cloudflare preview or production (pipeline/ship.mjs), or the daily live check (FIX_CHECKS in restyle).
//   design checks (slow first screen, sideways scrolling, slow scrolling, sections not appearing)
//                         -> pipeline/fix.mjs changes the design (never to a layout another site has)
//   navigation does not fit one row on a desktop
//                         -> the last plain menu entries move under "More" (content.json), at least 4 stay
//   content checks (text, photos, pages, links, menu labels that are not words)
//                         -> the content map is made again from their harvest (pipeline/content-ai.mjs), once per site
// The caller rebuilds and checks again. Exit 0 = something changed, 3 = nothing this step can repair.
// Usage: node pipeline/repair.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { capMenu, MENU_MAX } from './lib/menu-cap.mjs';

const read = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const verify = read('out/build/verify.json', {});
const failed = (verify.results || []).filter(r => !r.pass);
const run = (...args) => spawnSync('node', args, { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' }).status;
const done = [];
console.log(`Failed checks: ${failed.map(r => r.check).join('; ') || 'none'}`);

const nav = failed.find(r => /navigation reads well/.test(r.check));
// 0. Content first: a fresh content map, once per site (a second failure is not a mapping slip). It rewrites
//    content.json, so it runs before the design and menu steps below, which change content.json too (sharper photos,
//    entries under "More"). Run after them, it undid their changes: Perfect Spaces (run 148, 14 Dec 2026) had seven
//    banner photos swapped and lost in the same round, and failed "photos shown well" for two more rounds.
const contentFail = failed.some(r => /text blocks|photos appear|page of their site|broken internal links|pages load|call, email and WhatsApp/.test(r.check))
  || (nav && /not words|repeated/.test(nav.details || ''));
const flag = 'out/build/content-remapped.json'; // not a dotfile: the workflow's artifact glob (out/build/*.json) must carry it into a resumed run
if (contentFail && !fs.existsSync(flag) && fs.existsSync('out/build/site/site.json')) {
  fs.writeFileSync(flag, new Date().toISOString());
  if (run('pipeline/content-ai.mjs') === 0) done.push('content map made again');
}

// 1. Design. Not for a live site (LOCK_DESIGN=1, set by pipeline/restyle.mjs for a rebuild): once a site is built and
//    deployed its design is final, so only content, menu and map repairs apply to it.
const locked = process.env.LOCK_DESIGN === '1';
if (locked) console.log('Design locked (a live site): layouts are not changed, only content, menu and map');
if (!locked && failed.some(r => /LCP|Lighthouse|sideways|smooth scrolling|section appears|photo, frame and section|photos shown well/.test(r.check)) && run('pipeline/fix.mjs') === 0) done.push('design (fix.mjs)');

// A map with no pin: the next build looks up their coordinates (pipeline/build.mjs), unless they are already there.
if (failed.some(r => /contact map pins/.test(r.check))) {
  const site = read('out/build/content.json');
  if (site?.business && !site.business.map && !site.business.geo) done.push('map: coordinates are looked up on the rebuild');
  else if (site?.business?.geo && /text search/.test(failed.find(r => /contact map/.test(r.check)).details || '')) { delete site.business.geo; fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1)); done.push('map: coordinates looked up again'); }
}

// 2. A desktop menu that does not fit one row, or has more entries than the bar holds ("9 top-level menu entries
//    (at most 8)": before 14 Dec 2026 nothing here matched that, and 9-entry menus failed every round): the last
//    plain entries go under "More" (lib/menu-cap.mjs). Home, dropdowns and the way to reach them (contact) stay.
const tooMany = nav && /top-level menu entries/.test(nav.details || '');
if (nav && (tooMany || /does not fit|wraps|overlaps|runs off|menu button at/.test(nav.details || ''))) {
  const site = read('out/build/content.json');
  const menu = site?.menu || [];
  // Too many: down to what the check allows. Does not fit: two entries fewer in the bar each round, at least 5 kept.
  const hasMore = menu.some(m => m.label === 'More' && !m.path);
  const max = Math.min(MENU_MAX, tooMany ? MENU_MAX : Math.max(5, menu.length - (hasMore ? 2 : 1)));
  const moved = capMenu(menu, max);
  if (moved.length) { fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1)); done.push(`menu: ${moved.length} entries moved under "More" (${moved.join(', ')})`); }
}

const log = read('out/build/fixes.json', []);
// Same shape as fix.mjs's entries (the Issue summaries in daily.mjs and restyle.mjs read failed/changed/notFixable).
log.push({ at: new Date().toISOString(), by: 'repair', failed: failed.map(r => r.check), changed: done, notFixable: done.length ? [] : failed.map(r => r.check) });
fs.writeFileSync('out/build/fixes.json', JSON.stringify(log, null, 1));
console.log(done.length ? `Repaired: ${done.join('; ')}` : 'Nothing this step can repair');
process.exit(done.length ? 0 : 3);
