// Shared plumbing for every 3D scene: renderer, resize, a render loop that pauses off-screen,
// pointer position, texture loading, and full clean-up. Scene files only build their objects.
import * as THREE from 'three';

export type Stage = {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer;
  pointer: { x: number; y: number }; texture: (url: string) => THREE.Texture;
  loop: (fn: (t: number, dt: number) => void) => void; dispose: () => void;
  /** Resolves when every photo texture has loaded (or failed), so the scene never shows empty frames. */
  ready: () => Promise<void>;
};

export function stage(canvas: HTMLCanvasElement, fov = 40): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 100);
  const pointer = { x: 0, y: 0 };
  let pending = 0, settle: () => void = () => {};
  const allLoaded = new Promise<void>(r => { settle = r; });
  const manager = new THREE.LoadingManager(() => settle(), undefined, () => {});
  const loader = new THREE.TextureLoader(manager);
  const textures: THREE.Texture[] = [];

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();
  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1; pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1;
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  let visible = true, raf = 0, last = performance.now(), frame: ((t: number, dt: number) => void) | null = null;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) run(); });
  io.observe(canvas);
  const run = () => {
    cancelAnimationFrame(raf);
    const step = (now: number) => {
      if (!visible) return;
      const dt = Math.min((now - last) / 1000, 0.05); last = now;
      frame?.(now / 1000, dt); renderer.render(scene, camera); raf = requestAnimationFrame(step);
    };
    last = performance.now(); raf = requestAnimationFrame(step);
  };

  return {
    scene, camera, renderer, pointer,
    ready: () => (pending ? Promise.race([allLoaded, new Promise<void>(r => setTimeout(r, 8000))]) : Promise.resolve()),
    texture: url => { pending++; const t = loader.load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; textures.push(t); return t; },
    loop: fn => { frame = fn; run(); },
    dispose: () => {
      cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); window.removeEventListener('pointermove', onMove);
      scene.traverse(o => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach(mat => mat.dispose());
      });
      textures.forEach(t => t.dispose()); renderer.dispose();
    },
  };
}

/** Procedural canvas textures, so scenes need no extra image files. */
export function canvasTexture(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 512) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export const wood = (base = '#a8784a') => canvasTexture((g, s) => {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(60,30,10,${0.05 + Math.random() * 0.12})`; g.lineWidth = 1 + Math.random() * 3;
    const y = Math.random() * s; g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= s; x += 32) g.lineTo(x, y + Math.sin(x / 60 + i) * 6);
    g.stroke();
  }
});

export const marble = () => canvasTexture((g, s) => {
  g.fillStyle = '#ece8e1'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 14; i++) {
    g.strokeStyle = `rgba(90,90,100,${0.15 + Math.random() * 0.25})`; g.lineWidth = 0.6 + Math.random() * 2.2;
    let x = Math.random() * s, y = 0; g.beginPath(); g.moveTo(x, y);
    while (y < s) { x += (Math.random() - 0.5) * 40; y += 12 + Math.random() * 20; g.lineTo(x, y); }
    g.stroke();
  }
});

export const fabric = (base: string) => canvasTexture((g, s) => {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  g.globalAlpha = 0.12;
  for (let i = 0; i < s; i += 4) { g.fillStyle = i % 8 ? '#000' : '#fff'; g.fillRect(i, 0, 2, s); g.fillRect(0, i, s, 2); }
});
