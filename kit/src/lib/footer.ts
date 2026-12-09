// Shared by every footer variant (src/sections/Footer*.astro).
import { site } from './site';
const b = site.business;
// Their about text, shortened to whole sentences that fit a footer column (the full text is on the About page).
const aboutText = site.footer.about || b.description || '';
export const footerAbout = aboutText.length <= 240 ? aboutText : (aboutText.match(/^.{40,230}?[.!?](?=\s|$)/)?.[0] ?? aboutText.slice(0, aboutText.lastIndexOf(' ', 220)) + '…');
/** The services their footer lists, else every service title. */
// Names only: a title that is really a sentence (over 48 characters; Hygge, run 85, 9 Dec 2026: their hero line
// "Transforming Spaces, Creating Personalized Interiors" as a service) is left out of the footer list.
const name = (s: string) => s.length <= 48;
export const footerServices = (site.footer.services.filter(name).length ? site.footer.services : site.services.items.map(s => s.title)).filter(name);
