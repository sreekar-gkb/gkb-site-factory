'use client';

import dynamic from 'next/dynamic';

/** Client-only mount for the design's 3D scene (WebGL never renders on the server). */
export const SceneLazy = dynamic(() => import('@/design/Scene').then(m => m.Scene), { ssr: false, loading: () => null });
