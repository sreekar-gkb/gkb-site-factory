import Link from 'next/link';
import type { Site } from '@/lib/site';

export function Nav({ site, items }: { site: Site; items: { href: string; label: string }[] }) {
  return (
    <nav className="nav" aria-label="Main">
      <Link href="/" className="nav__brand">{site.business.name}</Link>
      {items.map(i => <Link key={i.href} href={i.href}>{i.label}</Link>)}
    </nav>
  );
}
