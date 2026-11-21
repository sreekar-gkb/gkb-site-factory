import type { Img as ImgT, Site } from '@/lib/site';
import { Img } from '@/components/Img';
import { SceneLazy } from '@/components/SceneLazy';

export function Hero({ site, images }: { site: Site; images: ImgT[] }) {
  return (
    <section className="hero">
      <h1>{site.business.name}</h1>
      {site.business.tagline && <p>{site.business.tagline}</p>}
      <div className="hero__scene"><SceneLazy /></div>
      {images[0] && <Img img={images[0]} eager />}
    </section>
  );
}
