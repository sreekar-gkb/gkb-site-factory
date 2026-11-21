import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { site, pageByPath } from '@/lib/site';
import { PageBody } from '@/components/Blocks';

export const dynamicParams = false;

export function generateStaticParams() {
  return site.pages.filter(p => p.path !== '/').map(p => ({ slug: p.path.split('/').filter(Boolean) }));
}

type Props = { params: Promise<{ slug: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = pageByPath('/' + slug.join('/'));
  return { title: page?.title ?? site.business.name };
}

export default async function SubPage({ params }: Props) {
  const { slug } = await params;
  const page = pageByPath('/' + slug.join('/'));
  if (!page) notFound();
  return (
    <>
      <header className="page-head" data-reveal>
        <h1>{page.title}</h1>
      </header>
      <PageBody page={page} />
    </>
  );
}
