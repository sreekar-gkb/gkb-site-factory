import type { ReactNode } from 'react';

export function Section({ index, heading, children }: { index: number; heading?: string; children: ReactNode }) {
  return (
    <section className="section" data-index={index}>
      {heading && <h2 data-reveal>{heading}</h2>}
      {children}
    </section>
  );
}
