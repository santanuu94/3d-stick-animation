import * as THREE from 'three';
import { mulberry32 } from '../rng.js';

/**
 * Deterministic seeded FX particles (dust motes, gold sparkles, embers, money, leaves).
 * Pure function of time — seeking to any frame yields the identical particle positions.
 */
export function buildFxLayer(fxList = [], seedBase = 101) {
  const group = new THREE.Group();
  const updaters = [];

  fxList.forEach((fx, idx) => {
    const count = Math.min(180, fx.count || 60);
    const rand = mulberry32(seedBase + idx * 97);
    const positions = new Float32Array(count * 3);
    const seeds = [];
    for (let i = 0; i < count; i++) {
      const base = [(rand() - 0.5) * 6.5, rand() * 3.8 + 0.15, (rand() - 0.5) * 4.5];
      seeds.push({ base, speed: 0.25 + rand() * 0.65, phase: rand() * Math.PI * 2 });
      positions[i * 3] = base[0];
      positions[i * 3 + 1] = base[1];
      positions[i * 3 + 2] = base[2];
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const colorMap = {
      dust: '#fff4d6',
      sparkles: '#ffe37a',
      embers: '#ff8a3d',
      stars: '#dce8ff',
      leaves: '#e08b36',
    };
    const mat = new THREE.PointsMaterial({
      color: colorMap[fx.type] || '#fff4d6',
      size: fx.type === 'sparkles' ? 0.11 : fx.type === 'embers' ? 0.09 : 0.055,
      transparent: true,
      opacity: fx.type === 'dust' ? 0.55 : 0.85,
      blending: fx.type === 'leaves' ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    group.add(pts);

    updaters.push((t) => {
      const attr = geo.getAttribute('position');
      for (let i = 0; i < count; i++) {
        const s = seeds[i];
        let x = s.base[0] + Math.sin(t * s.speed + s.phase) * 0.22;
        let y = s.base[1];
        let z = s.base[2] + Math.cos(t * s.speed * 0.7 + s.phase) * 0.18;
        if (fx.type === 'embers') {
          y = ((s.base[1] + t * s.speed * 1.1) % 3.6) + 0.1;
        } else if (fx.type === 'leaves') {
          y = 3.8 - ((3.8 - s.base[1] + t * s.speed * 0.9) % 3.8);
          x += Math.sin(t * 1.4 + s.phase) * 0.4;
        } else {
          y += Math.sin(t * s.speed * 0.6 + s.phase) * 0.14;
        }
        attr.setXYZ(i, x, y, z);
      }
      attr.needsUpdate = true;
    });
  });

  return {
    group,
    update(t) {
      for (const u of updaters) u(t);
    },
  };
}
