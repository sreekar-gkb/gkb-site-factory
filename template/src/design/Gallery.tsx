import type { Img as ImgT } from '@/lib/site';
import { Img } from '@/components/Img';

export function Gallery({ images }: { images: ImgT[] }) {
  return <div className="gallery">{images.map(i => <Img key={i.id} img={i} />)}</div>;
}
