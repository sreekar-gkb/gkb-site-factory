import { site, tel } from '@/lib/site';

/** The business's own contact facts, always rendered (inside the design's Close band). */
export function ContactFacts() {
  const b = site.business;
  return (
    <div className="contact-facts" data-gkb="contact-facts">
      {site.logo && <img src={site.logo} alt={`${b.name} logo`} className="contact-facts__logo" data-media-id="logo" loading="lazy" />}
      <p className="contact-facts__name">{b.name}</p>
      {b.address && <p>{b.address}</p>}
      {b.phones.map(p => <p key={p}><a href={tel(p)}>{p}</a></p>)}
      {b.whatsapp && <p><a href={`https://wa.me/${b.whatsapp.replace(/\D/g, '')}`}>WhatsApp {b.whatsapp}</a></p>}
      {b.emails.map(e => <p key={e}><a href={`mailto:${e}`}>{e}</a></p>)}
      {b.hours && <p>{b.hours}</p>}
      {Object.entries(b.socials).filter(([, u]) => u).length > 0 && (
        <p className="contact-facts__social">
          {Object.entries(b.socials).filter(([, u]) => u).map(([k, u]) => (
            <a key={k} href={u} rel="noopener noreferrer" target="_blank">{k[0].toUpperCase() + k.slice(1)}</a>
          ))}
        </p>
      )}
    </div>
  );
}
