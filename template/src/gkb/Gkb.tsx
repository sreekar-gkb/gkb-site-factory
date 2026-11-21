'use client';

// Mandatory on every GKB Labs concept site (content fixed; colours follow the site's theme variables):
// 1. "Unofficial redesign concept" strip, 2. watermark badge, 3. footer credit band.
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { site } from '@/lib/site';

export const GKB = { name: 'GKB Labs', phone: '+91 75950 22726', tel: '+917595022726' };

function Phone() {
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
    </svg>
  );
}

/** The GKB Labs logo is drawn for a light ground, so it always sits on its own white tile. */
export function GkbLogo({ height = 30 }: { height?: number }) {
  return (
    <span className="gkb-logo">
      <img
        src="/gkb/gkb-labs-logo.png"
        srcSet="/gkb/gkb-labs-logo.png 1x, /gkb/gkb-labs-logo@2x.png 2x, /gkb/gkb-labs-logo@3x.png 3x"
        alt="GKB Labs, get IT straight"
        width={Math.round((height * 165) / 61)}
        height={height}
        loading="lazy"
        decoding="async"
      />
    </span>
  );
}

export function ConceptStrip() {
  return (
    <div className="gkb-strip" data-gkb="strip" role="note">
      Unofficial redesign concept by GKB Labs. Not the official {site.business.name} website.
    </div>
  );
}

/** Credit badge, bottom-left. Hides while the footer credit is on screen so it never shows twice. */
export function Watermark() {
  const path = usePathname();
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const foot = document.querySelector('[data-gkb="credit"]');
    if (!foot) return;
    const io = new IntersectionObserver(([e]) => setHidden(e.isIntersecting));
    io.observe(foot);
    return () => io.disconnect();
  }, [path]);
  return (
    <a className="gkb-wm" data-gkb="watermark" data-hidden={hidden} href={`tel:${GKB.tel}`}
       aria-label={`Concept by ${GKB.name}. Talk to our expert on ${GKB.phone}`}>
      <GkbLogo height={22} />
      <span className="gkb-wm__text">Talk to our expert</span>
      <Phone />
    </a>
  );
}

export function FooterCredit() {
  return (
    <div className="gkb-credit" data-gkb="credit">
      <div className="gkb-credit__brand">
        <GkbLogo height={40} />
        <small>Website concept,<br />design and build</small>
      </div>
      <a className="gkb-credit__cta" href={`tel:${GKB.tel}`}>
        <span>Talk to our expert</span>
        <b><Phone /> {GKB.phone}</b>
      </a>
    </div>
  );
}
