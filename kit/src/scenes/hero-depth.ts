// Hero depth: the business's own hero photo on a WebGL plane. The image shifts with a parallax that is
// stronger at the edges than the centre (a cheap depth illusion), tilts slightly toward the pointer, and a
// soft warm light slowly sweeps across it. Subtle by design: it must still read as their photograph.
import * as THREE from 'three';
import { stage } from './common';

const frag = `
uniform sampler2D map; uniform vec2 pointer; uniform float time; uniform vec2 cover; uniform vec3 warm;
varying vec2 vUv;
void main() {
  vec2 uv = (vUv - .5) * cover + .5;
  vec2 c = uv - .5;
  float edge = dot(c, c) * 2.;                 // 0 at the centre, ~1 at the corners
  uv += pointer * (.006 + .014 * edge);        // edges move more than the centre -> depth
  vec3 col = texture2D(map, uv).rgb;
  float x = fract(time * .035) * 2.4 - .7;     // light band travels left to right every ~29 s
  float band = smoothstep(.32, 0., abs((vUv.x + vUv.y * .35) - x));
  col += warm * band * .16;
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}`;

export function mount(canvas: HTMLCanvasElement, o: { photo: string; accent: string }) {
  const s = stage(canvas, 30);
  const tex = s.texture(o.photo);
  const uniforms = {
    map: { value: tex }, pointer: { value: new THREE.Vector2() }, time: { value: 0 },
    cover: { value: new THREE.Vector2(1, 1) }, warm: { value: new THREE.Color(o.accent || '#d8b46a') },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: frag });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  s.scene.add(plane);
  const p = new THREE.Vector2();
  s.loop((t) => {
    const cam = s.camera;
    // Fill the viewport like object-fit: cover, with a little bleed for the tilt.
    const h = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * 3, w = h * cam.aspect;
    plane.scale.set(w * 1.06, h * 1.06, 1); cam.position.z = 3;
    const img = tex.image as HTMLImageElement | undefined;
    if (img?.width) {
      const ia = img.width / img.height, va = w / h;
      uniforms.cover.value.set(va < ia ? va / ia : 1, va < ia ? 1 : ia / va);
    }
    p.lerp(new THREE.Vector2(s.pointer.x, -s.pointer.y), 0.05);
    uniforms.pointer.value.copy(p);
    plane.rotation.y = p.x * 0.035; plane.rotation.x = -p.y * 0.025;
    uniforms.time.value = t;
  });
  return { dispose: s.dispose, ready: s.ready() };
}
