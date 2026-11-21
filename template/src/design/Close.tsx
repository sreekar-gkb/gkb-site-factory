import type { ReactNode } from 'react';
import type { Site } from '@/lib/site';

export function Close({ site, children }: { site: Site; children: ReactNode }) {
  return (
    <footer className="close" aria-label={`Contact ${site.business.name}`}>
      <h2>Contact {site.business.name}</h2>
      {children}
    </footer>
  );
}
