// Shared by every footer variant (src/sections/Footer*.astro).
import { site } from './site';
const b = site.business;
// Their about text, shortened to whole sentences that fit a footer column (the full text is on the About page).
const aboutText = site.footer.about || b.description || '';
export const footerAbout = aboutText.length <= 240 ? aboutText : (aboutText.match(/^.{40,230}?[.!?](?=\s|$)/)?.[0] ?? aboutText.slice(0, aboutText.lastIndexOf(' ', 220)) + '…');
/** The services their footer lists, else every service title. */
export const footerServices = site.footer.services.length ? site.footer.services : site.services.items.map(s => s.title);
