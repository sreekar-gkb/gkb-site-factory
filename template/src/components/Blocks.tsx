import type { Block, Page } from '@/lib/site';
import { imgs, sections } from '@/lib/site';
import { Section } from '@/design/Section';
import { Gallery } from '@/design/Gallery';

/** Renders blocks exactly as harvested. Design components decide the look, never the content. */
export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'h': return b.level <= 3 ? <h3 key={i} data-reveal>{b.text}</h3> : <h4 key={i} data-reveal>{b.text}</h4>;
          case 'p': return <p key={i} data-reveal>{b.text}</p>;
          case 'list': return <ul key={i} data-reveal>{b.items.map((it, j) => <li key={j}>{it}</li>)}</ul>;
          case 'quote': return <blockquote key={i} data-reveal>{b.text}</blockquote>;
          case 'img': return <Gallery key={i} images={imgs(b.ids)} />;
        }
      })}
    </>
  );
}

/** A whole page: one design Section per h1/h2 group. */
export function PageBody({ page }: { page: Page }) {
  return (
    <>
      {sections(page.blocks).map((s, i) => (
        <Section key={i} index={i} heading={s.heading}>
          <Blocks blocks={s.blocks} />
        </Section>
      ))}
    </>
  );
}
