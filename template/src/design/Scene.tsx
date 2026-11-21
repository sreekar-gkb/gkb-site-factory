'use client';

import { Canvas } from '@react-three/fiber';

export function Scene() {
  return (
    <Canvas camera={{ position: [0, 0, 4] }} dpr={[1, 2]}>
      <ambientLight intensity={0.8} />
      <mesh>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#3a5a40" />
      </mesh>
    </Canvas>
  );
}
