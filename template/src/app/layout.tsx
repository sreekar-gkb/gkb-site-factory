import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@/design/theme.css';
import '@/gkb/gkb.css';
import { site, navItems } from '@/lib/site';
import { Nav } from '@/design/Nav';
import { Close } from '@/design/Close';
import { Motion } from '@/design/Motion';
import { Blocks } from '@/components/Blocks';
import { ContactFacts } from '@/components/ContactFacts';
import { EnquiryForm } from '@/components/EnquiryForm';
import { ConceptStrip, Watermark, FooterCredit } from '@/gkb/Gkb';
import { Chatbot } from '@/gkb/Chatbot';

export const metadata: Metadata = {
  title: { default: `${site.business.name} | Concept by GKB Labs`, template: `%s | ${site.business.name}` },
  description: site.business.tagline || site.business.description.slice(0, 155),
  // Unofficial concept for a third-party business: never indexed.
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ConceptStrip />
        <Nav site={site} items={navItems} />
        <main className="site-main">{children}</main>
        <Close site={site}>
          <EnquiryForm />
          <ContactFacts />
          {site.footer.length > 0 && <div className="footer-blocks"><Blocks blocks={site.footer} /></div>}
        </Close>
        <FooterCredit />
        <Watermark />
        <Chatbot />
        <Motion />
      </body>
    </html>
  );
}
