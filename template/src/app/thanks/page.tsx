import type { Metadata } from 'next';
import Link from 'next/link';
import { site, tel } from '@/lib/site';

export const metadata: Metadata = { title: 'Thank you' };

export default function Thanks() {
  const b = site.business;
  return (
    <section className="page-head thanks">
      <h1>Thank you</h1>
      <p>This is a concept website by GKB Labs, so your enquiry was not sent or stored.</p>
      {b.phones[0] && <p>To reach {b.name}, call <a href={tel(b.phones[0])}>{b.phones[0]}</a>.</p>}
      <p><Link href="/">Back to the home page</Link></p>
    </section>
  );
}
