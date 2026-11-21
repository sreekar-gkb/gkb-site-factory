import { site, home, pageImages } from '@/lib/site';
import { Hero } from '@/design/Hero';
import { PageBody } from '@/components/Blocks';

export default function HomePage() {
  return (
    <>
      <Hero site={site} images={pageImages(home)} />
      <PageBody page={home} />
    </>
  );
}
