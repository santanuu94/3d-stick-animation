import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makePaintedMaterial, addInkOutline } from '../materials/painted.js';
import { mulberry32 } from '../rng.js';

function makeSignMesh(text, bg = '#232830', fg = '#fff8e7', w = 1.6, h = 0.55) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.round(512 * (h / w));
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#231a17';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
  ctx.fillStyle = fg;
  ctx.font = '800 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.BoxGeometry(w, h, 0.06),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65 })
  );
}

function rbox(w, h, d, mat, radius = 0.04, shadow = true, outline = false) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, radius), mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  if (outline) addInkOutline(m, 1.032, 0.85);
  return m;
}

export function buildCellSet(opts = {}) {
  const g = new THREE.Group();
  const floorMat = makePaintedMaterial({ base: '#75828c', accent: '#5e6a73', pattern: 'tiles', repeat: [4, 4], seed: 11, roughness: 0.72 });
  const wallMat = makePaintedMaterial({ base: '#aebec4', accent: '#8e9ea6', pattern: 'cinder', repeat: [3, 2], seed: 12, roughness: 0.85 });
  const darkMetal = makePaintedMaterial({ base: '#3e4752', accent: '#2c333b', pattern: 'metal', seed: 13, roughness: 0.55, metalness: 0.35 });
  const orangeMat = makePaintedMaterial({ base: '#e0863a', accent: '#b86324', seed: 14, roughness: 0.75 });
  const woodMat = makePaintedMaterial({ base: '#8c6240', accent: '#69462a', pattern: 'wood', seed: 15, roughness: 0.8 });

  // Floor & walls
  const floor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 8), floorMat);
  floor.position.set(0, -0.1, 0); floor.receiveShadow = true; g.add(floor);
  const backWall = rbox(10, 5.2, 0.3, wallMat, 0.04, false);
  backWall.position.set(0, 2.6, -2.5); g.add(backWall);
  const leftWall = rbox(0.3, 5.2, 8, wallMat, 0.04, false);
  leftWall.position.set(-4.2, 2.6, 0); g.add(leftWall);
  const rightWall = rbox(0.3, 5.2, 8, wallMat, 0.04, false);
  rightWall.position.set(4.2, 2.6, 0); g.add(rightWall);

  // Barred high window
  const winGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 1.05),
    new THREE.MeshBasicMaterial({ color: opts.window === 'night' ? '#6380ff' : '#fff5de' })
  );
  winGlow.position.set(1.6, 3.15, -2.33); g.add(winGlow);
  const frame = rbox(1.9, 1.25, 0.14, darkMetal, 0.03, false);
  frame.position.set(1.6, 3.15, -2.35); g.add(frame);
  for (let i = -2; i <= 2; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.15, 10), darkMetal);
    bar.position.set(1.6 + i * 0.32, 3.15, -2.26); g.add(bar);
  }

  // Bunk bed on left
  const bedFrame = rbox(1.8, 0.14, 1.0, darkMetal, 0.03, true);
  bedFrame.position.set(-2.3, 0.72, -1.5); g.add(bedFrame);
  const mattress = rbox(1.72, 0.2, 0.92, orangeMat, 0.06, true, true);
  mattress.position.set(-2.3, 0.89, -1.5); g.add(mattress);
  for (const [lx, lz] of [[-3.1, -1.9], [-1.5, -1.9], [-3.1, -1.1], [-1.5, -1.1]]) {
    const leg = rbox(0.09, 1.5, 0.09, darkMetal, 0.02, true);
    leg.position.set(lx, 0.75, lz); g.add(leg);
  }

  // Hero prop: glowing escape hole in floor (optional)
  if (opts.hole) {
    const holeDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.04, 24),
      new THREE.MeshBasicMaterial({ color: '#ffad42' })
    );
    holeDisc.position.set(0.55, 0.02, -0.35);
    addInkOutline(holeDisc, 1.08, 0.95);
    g.add(holeDisc);
  }

  // Chunky toilet / sink prop
  const porcelain = makePaintedMaterial({ base: '#eef2f5', accent: '#cbd4dc', seed: 16, roughness: 0.35 });
  const toiletBase = rbox(0.58, 0.55, 0.65, porcelain, 0.09, true, true);
  toiletBase.position.set(2.35, 0.28, -1.65); g.add(toiletBase);
  const tank = rbox(0.58, 0.65, 0.26, porcelain, 0.06, true, true);
  tank.position.set(2.35, 0.82, -1.95); g.add(tank);

  // Wall pipe & props (dense dressing)
  for (let i = 0; i < 2; i++) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 5.2, 12), darkMetal);
    pipe.position.set(-3.7 + i * 0.22, 2.6, -2.25); g.add(pipe);
  }
  const crate = rbox(0.65, 0.5, 0.6, woodMat, 0.04, true, true);
  crate.position.set(-1.1, 0.25, -1.65); g.add(crate);

  const sign = makeSignMesh(opts.sign || 'NO DIGGING', '#262b33', '#ffd84a', 1.5, 0.44);
  sign.position.set(-0.35, 2.55, -2.31); g.add(sign);

  // Small foreground bars edge for depth/occlusion feel
  for (let i = 0; i < 2; i++) {
    const fgBar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 5.2, 10), darkMetal);
    fgBar.position.set(-2.9 + i * 5.8, 2.6, 2.1); g.add(fgBar);
  }
  return g;
}

export function buildVaultSet(opts = {}) {
  const g = new THREE.Group();
  const floorMat = makePaintedMaterial({ base: '#3d5247', accent: '#2b3b33', pattern: 'checker', repeat: [5, 5], seed: 21, roughness: 0.32, metalness: 0.15 });
  const wallMat = makePaintedMaterial({ base: '#4a5a52', accent: '#36423c', pattern: 'metal', repeat: [3, 2], seed: 22, roughness: 0.65 });
  const steelMat = makePaintedMaterial({ base: '#78848c', accent: '#566066', pattern: 'metal', seed: 23, roughness: 0.38, metalness: 0.65 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#f5be36', roughness: 0.24, metalness: 0.85, emissive: '#593800', emissiveIntensity: 0.18 });

  const floor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 8), floorMat);
  floor.position.set(0, -0.1, 0); floor.receiveShadow = true; g.add(floor);
  const backWall = rbox(10, 5.5, 0.3, wallMat, 0.04, false);
  backWall.position.set(0, 2.75, -2.7); g.add(backWall);

  // Giant circular vault door
  const door = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.55, 0.32, 32), steelMat);
  door.rotation.x = Math.PI / 2; door.position.set(0, 1.75, -2.42); door.castShadow = true;
  addInkOutline(door, 1.03, 0.9); g.add(door);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.055, 12, 24), goldMat);
  wheel.position.set(0, 1.75, -2.18); g.add(wheel);

  // Stacks of gold bars
  const rand = mulberry32(88);
  for (let side of [-1, 1]) {
    for (let stack = 0; stack < 3; stack++) {
      for (let y = 0; y < 3; y++) {
        const bar = rbox(0.46, 0.16, 0.24, goldMat, 0.02, true, y === 2);
        bar.position.set(side * (1.85 + stack * 0.52), 0.08 + y * 0.16, -1.4 + (rand() - 0.5) * 0.5);
        bar.rotation.y = (rand() - 0.5) * 0.2;
        g.add(bar);
      }
    }
  }

  const sign = makeSignMesh(opts.sign || 'VAULT 07', '#1a241f', '#ffd84a', 1.45, 0.42);
  sign.position.set(0, 3.65, -2.48); g.add(sign);
  return g;
}

export function buildControlRoomSet(opts = {}) {
  const g = new THREE.Group();
  const floorMat = makePaintedMaterial({ base: '#1e283b', accent: '#151d2b', pattern: 'tiles', repeat: [5, 5], seed: 31, roughness: 0.4, metalness: 0.25 });
  const wallMat = makePaintedMaterial({ base: '#253147', accent: '#182233', pattern: 'metal', repeat: [3, 2], seed: 32, roughness: 0.72 });
  const deskMat = makePaintedMaterial({ base: '#344157', accent: '#253042', seed: 33, roughness: 0.55 });

  const floor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.2, 9), floorMat);
  floor.position.set(0, -0.1, 0); floor.receiveShadow = true; g.add(floor);
  const backWall = rbox(11, 5.4, 0.3, wallMat, 0.04, false);
  backWall.position.set(0, 2.7, -2.8); g.add(backWall);

  // Glowing floor ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.4, 1.56, 48),
    new THREE.MeshBasicMaterial({ color: '#4ee1ff', side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.015, 0); g.add(ring);

  // Emissive monitor wall
  const colors = ['#4ee1ff', '#ff5468', '#52f09a', '#ffd84a'];
  for (let i = 0; i < 4; i++) {
    const scr = makeSignMesh(
      i === 1 ? 'ALERT!' : i === 0 ? 'CAM 24' : i === 2 ? 'STATUS OK' : 'ORBIT',
      '#0b1426',
      colors[i],
      1.55,
      0.92
    );
    scr.position.set(-2.55 + i * 1.7, 2.35, -2.56);
    g.add(scr);
  }

  // Console desk
  const desk = rbox(5.6, 0.85, 0.9, deskMat, 0.06, true, true);
  desk.position.set(0, 0.42, -1.6); g.add(desk);
  const sign = makeSignMesh(opts.sign || 'MISSION CTRL', '#0f172a', '#6ee7ff', 1.8, 0.42);
  sign.position.set(0, 3.65, -2.58); g.add(sign);
  return g;
}

export function buildCrossSectionSet(opts = {}) {
  const g = new THREE.Group();
  const soilMat = makePaintedMaterial({ base: '#7d563c', accent: '#4d3221', pattern: 'soil', repeat: [3, 1], seed: 41, roughness: 0.92 });
  const grassMat = makePaintedMaterial({ base: '#5f9c4e', accent: '#477a38', seed: 42, roughness: 0.86 });
  const wallMat = makePaintedMaterial({ base: '#d9ccb8', accent: '#b8a890', pattern: 'cinder', repeat: [2, 1], seed: 43, roughness: 0.82 });
  const darkTunnel = new THREE.MeshBasicMaterial({ color: '#1b1412' });

  // Ground slice ("ant farm" cross-section)
  const earth = rbox(9.2, 2.8, 2.2, soilMat, 0.08, true, true);
  earth.position.set(0, -1.4, -0.4); g.add(earth);
  const grass = rbox(9.3, 0.28, 2.3, grassMat, 0.05, true);
  grass.position.set(0, 0.02, -0.4); g.add(grass);

  // Tunnel cutout tube
  const tunnel = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.72, 0.3), darkTunnel);
  tunnel.position.set(0, -1.35, 0.68); g.add(tunnel);

  // Two surface buildings
  const leftBldg = rbox(2.2, 2.3, 1.8, wallMat, 0.06, true, true);
  leftBldg.position.set(-2.5, 1.25, -0.4); g.add(leftBldg);
  const rightBldg = rbox(2.4, 2.6, 1.8, makePaintedMaterial({ base: '#4a6b5d', accent: '#364f44', seed: 44 }), 0.06, true, true);
  rightBldg.position.set(2.5, 1.4, -0.4); g.add(rightBldg);

  const lSign = makeSignMesh(opts.leftSign || 'START', '#232830', '#f5c518', 1.3, 0.4);
  lSign.position.set(-2.5, 2.6, 0.52); g.add(lSign);
  const rSign = makeSignMesh(opts.rightSign || 'TARGET', '#1a241f', '#ffd84a', 1.35, 0.4);
  rSign.position.set(2.5, 2.85, 0.52); g.add(rSign);
  return g;
}

export function buildExteriorSet(opts = {}) {
  const g = new THREE.Group();
  const roadMat = makePaintedMaterial({ base: '#596069', accent: '#42474f', repeat: [4, 2], seed: 51, roughness: 0.88 });
  const grassMat = makePaintedMaterial({ base: '#79ab5c', accent: '#5a8542', seed: 52, roughness: 0.85 });
  const wallA = makePaintedMaterial({ base: '#e0c9ad', accent: '#bfa586', pattern: 'cinder', repeat: [2, 2], seed: 53, roughness: 0.82 });
  const wallB = makePaintedMaterial({ base: '#c48f74', accent: '#9e6c54', pattern: 'cinder', repeat: [2, 2], seed: 54, roughness: 0.82 });
  const trunkMat = makePaintedMaterial({ base: '#6e4e35', accent: '#4f3622', seed: 55, roughness: 0.9 });
  const leafMat = makePaintedMaterial({ base: '#e08b36', accent: '#b8621d', seed: 56, roughness: 0.8 });

  const ground = new THREE.Mesh(new THREE.BoxGeometry(16, 0.2, 12), grassMat);
  ground.position.set(0, -0.1, 0); ground.receiveShadow = true; g.add(ground);
  const road = new THREE.Mesh(new THREE.BoxGeometry(16, 0.04, 3.6), roadMat);
  road.position.set(0, 0.02, 0.2); road.receiveShadow = true; g.add(road);

  const b1 = rbox(2.8, 3.6, 2.4, wallA, 0.06, true);
  b1.position.set(-2.6, 1.8, -3.2); g.add(b1);
  const b2 = rbox(3.0, 4.4, 2.4, wallB, 0.06, true);
  b2.position.set(2.4, 2.2, -3.4); g.add(b2);

  // Stylized trees
  for (const tx of [-4.4, 0.1, 4.6]) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 1.6, 10), trunkMat);
    trunk.position.set(tx, 0.8, -2.1); trunk.castShadow = true; g.add(trunk);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 1), leafMat);
    crown.position.set(tx, 2.05, -2.1); crown.castShadow = true;
    addInkOutline(crown, 1.03, 0.65); g.add(crown);
  }

  const sign = makeSignMesh(opts.sign || 'MAIN ST.', '#2b3b33', '#ffffff', 1.4, 0.42);
  sign.position.set(2.4, 3.1, -2.16); g.add(sign);
  return g;
}

export function buildSet(name, opts = {}) {
  switch (name) {
    case 'vault': return buildVaultSet(opts);
    case 'control': return buildControlRoomSet(opts);
    case 'cross-section': return buildCrossSectionSet(opts);
    case 'exterior': return buildExteriorSet(opts);
    default: return buildCellSet(opts);
  }
}
