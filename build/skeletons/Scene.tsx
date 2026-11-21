'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const on = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

function Tiles({ still }: { still: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const count = 24;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < count; i++) {
      dummy.position.set((i % 6) - 2.5, Math.floor(i / 6) - 1.5, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [dummy]);
  useFrame((_, delta) => {
    if (!still && ref.current) ref.current.rotation.y += delta * 0.2;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <boxGeometry args={[0.8, 0.8, 0.1]} />
      <meshStandardMaterial color="#3a5a40" roughness={0.6} />
    </instancedMesh>
  );
}

export function Scene() {
  const still = usePrefersReducedMotion();
  const group = useRef<THREE.Group>(null);
  return (
    <Canvas camera={{ position: [0, 0, 7], fov: 45 }} dpr={[1, 2]} gl={{ antialias: true, powerPreference: 'low-power' }}>
      <ambientLight intensity={0.6} />
      <directionalLight position={[3, 4, 5]} intensity={1.2} />
      <group ref={group}>
        <Tiles still={still} />
        <Float enabled={!still} speed={1.5} rotationIntensity={0.4}>
          <RoundedBox args={[1, 1, 1]} radius={0.12} position={[0, 0, 1]}>
            <meshStandardMaterial color="#c9a227" metalness={0.3} roughness={0.4} />
          </RoundedBox>
        </Float>
      </group>
    </Canvas>
  );
}
