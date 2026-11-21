import type { Img as ImgT } from '@/lib/site';

/** Every image of the business goes through this component. `data-media-id` lets the factory's
 *  verifier prove that each harvested image is on the rebuilt site and actually loads. */
export function Img({ img, className, eager, sizes }: { img: ImgT; className?: string; eager?: boolean; sizes?: string }) {
  return (
    <img
      src={img.src}
      width={img.w}
      height={img.h}
      alt={img.alt}
      className={className}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      sizes={sizes}
      data-media-id={img.id}
    />
  );
}
