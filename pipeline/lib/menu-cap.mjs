// The desktop menu bar holds at most MENU_MAX top-level entries (pipeline/verify.mjs "navigation reads well").
// Their own menu can be longer: STUDIO PATRON, Golden Star, Dmor, Dev Interiors (12-13 Dec 2026) had 9 or 10
// entries and failed every repair round, because nothing moved entries out of the bar for that reason.
// capMenu moves the last plain entries (their own order kept) under one "More" dropdown, which counts as an entry
// too. Home, contact and dropdowns stay in the bar while there are plain entries to move; when there are none left,
// the last dropdowns go under "More" as well (the dropdown's own page, then its pages).
export const MENU_MAX = 8;

const CONTACT = /contact|enquir|reach us|get in touch/i;
const isMore = m => m.label === 'More' && !m.path;

/** Changes `menu` (content.json menu: [{ label, path, children }]) in place; returns the labels moved. */
export function capMenu(menu, max = MENU_MAX) {
  const moved = [];
  if (!Array.isArray(menu) || menu.length <= max) return moved;
  let more = menu.find(isMore);
  // The bar's length once "More" is there (it is added with the first entry moved).
  const size = () => menu.length + (more ? 0 : 1);
  const plain = m => !m.children?.length && m.path !== '/' && !isMore(m) && !CONTACT.test(m.label);
  const dropdown = m => m.children?.length && !isMore(m);
  for (const pick of [plain, dropdown]) {
    for (let i = menu.length - 1; i >= 0 && size() > max; i--) {
      if (!pick(menu[i])) continue;
      const [m] = menu.splice(i, 1);
      if (!more) { more = { label: 'More', path: null, children: [] }; menu.push(more); }
      const kids = m.children?.length ? [...(m.path && !m.children.some(c => c.path === m.path) ? [{ label: m.label, path: m.path }] : []), ...m.children] : [{ label: m.label, path: m.path }];
      more.children.unshift(...kids.map(c => ({ label: c.label, path: c.path })));
      moved.push(m.label);
    }
  }
  return moved;
}
