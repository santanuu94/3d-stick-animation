import * as THREE from 'three';

export const LIGHTING_PRESETS = {
  'day-interior-window': {
    bg: '#1c2432', fog: '#2a3546', fogDensity: 0.028,
    keyColor: '#fff1dc', keyInt: 2.8, keyPos: [4.2, 6.2, 3.6],
    hemiSky: '#cfe0ff', hemiGround: '#5a3a40', hemiInt: 0.72,
    ambColor: '#d9e4f5', ambInt: 0.35,
    bloomStrength: 0.35, bloomThreshold: 0.88,
    charTint: '#fffaf2', rimColor: null, godRay: true,
    vignette: 0.28,
  },
  'night-cell-moon': {
    bg: '#0c1026', fog: '#12183a', fogDensity: 0.04,
    keyColor: '#6f86ff', keyInt: 1.5, keyPos: [3.2, 5.4, 2.2],
    hemiSky: '#3b4f9c', hemiGround: '#1a1a33', hemiInt: 0.42,
    ambColor: '#252d63', ambInt: 0.32,
    bloomStrength: 0.72, bloomThreshold: 0.75,
    charTint: '#b8c6ff', rimColor: '#ffb347', godRay: true,
    practical: { color: '#ffb347', int: 22, dist: 5.5, pos: [0.3, 0.25, 0.35] },
    vignette: 0.38,
  },
  'vault-gold': {
    bg: '#1d160c', fog: '#2a2011', fogDensity: 0.03,
    keyColor: '#ffe2a8', keyInt: 3.1, keyPos: [1.5, 5.8, 3.5],
    hemiSky: '#ffdf9c', hemiGround: '#4a3214', hemiInt: 0.58,
    ambColor: '#6b4f26', ambInt: 0.34,
    bloomStrength: 0.58, bloomThreshold: 0.82,
    charTint: '#fff0d1', rimColor: '#ffd84a', godRay: true,
    vignette: 0.34,
  },
  'canteen-spotlight': {
    bg: '#12151c', fog: '#161b24', fogDensity: 0.045,
    keyColor: '#fff2d6', keyInt: 3.2, keyPos: [0, 5.5, 1.2],
    hemiSky: '#4f5d75', hemiGround: '#1e222a', hemiInt: 0.3,
    ambColor: '#2a2f3a', ambInt: 0.24,
    bloomStrength: 0.42, bloomThreshold: 0.85,
    charTint: '#eef2f7', rimColor: null, godRay: true,
    vignette: 0.44,
  },
  'fluorescent-institutional': {
    bg: '#d7e2ec', fog: '#dce6ef', fogDensity: 0.018,
    keyColor: '#eef4ff', keyInt: 2.3, keyPos: [1, 6, 4],
    hemiSky: '#eef4ff', hemiGround: '#7a8a9c', hemiInt: 0.95,
    ambColor: '#dfe8f2', ambInt: 0.45,
    bloomStrength: 0.32, bloomThreshold: 0.9,
    charTint: '#f5f8fc', rimColor: null, godRay: false,
    vignette: 0.2,
  },
  'space-sun': {
    bg: '#04050c', fog: '#04050c', fogDensity: 0.008,
    keyColor: '#ffffff', keyInt: 3.8, keyPos: [6, 3.2, 2.5],
    hemiSky: '#1c284d', hemiGround: '#05060c', hemiInt: 0.22,
    ambColor: '#12182b', ambInt: 0.16,
    bloomStrength: 0.82, bloomThreshold: 0.72,
    charTint: '#e6eeff', rimColor: '#6ad0ff', godRay: false,
    vignette: 0.36,
  },
  'control-room-blue': {
    bg: '#081028', fog: '#0c1838', fogDensity: 0.032,
    keyColor: '#6ee7ff', keyInt: 2.1, keyPos: [-2.8, 4.4, 3.8],
    hemiSky: '#2f65d0', hemiGround: '#0c1226', hemiInt: 0.48,
    ambColor: '#1a2a6a', ambInt: 0.32,
    bloomStrength: 0.75, bloomThreshold: 0.74,
    charTint: '#c8dfff', rimColor: '#4ee1ff', godRay: false,
    practical: { color: '#ff4f6a', int: 14, dist: 5, pos: [2.2, 1.4, -1.2] },
    vignette: 0.38,
  },
  'night-sleep-blue': {
    bg: '#0b1024', fog: '#0e142c', fogDensity: 0.04,
    keyColor: '#7691d4', keyInt: 1.2, keyPos: [3, 4.5, 3],
    hemiSky: '#263869', hemiGround: '#101426', hemiInt: 0.38,
    ambColor: '#1b264f', ambInt: 0.28,
    bloomStrength: 0.45, bloomThreshold: 0.82,
    charTint: '#bac6e8', rimColor: null, godRay: false,
    vignette: 0.42,
  },
  'exterior-sunny': {
    bg: '#9ecdf5', fog: '#cbe3f7', fogDensity: 0.015,
    keyColor: '#ffe9c4', keyInt: 3.1, keyPos: [6, 8, 5],
    hemiSky: '#b7dcff', hemiGround: '#7a6f5b', hemiInt: 0.85,
    ambColor: '#fff2d8', ambInt: 0.34,
    bloomStrength: 0.36, bloomThreshold: 0.88,
    charTint: '#fff9ed', rimColor: null, godRay: false,
    vignette: 0.2,
  },
};

export function createLightRig(scene) {
  const key = new THREE.DirectionalLight('#fff1dc', 2.8);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 26;
  const s = 6.5;
  key.shadow.camera.left = -s;
  key.shadow.camera.right = s;
  key.shadow.camera.top = s;
  key.shadow.camera.bottom = -s;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.03;
  scene.add(key);

  const hemi = new THREE.HemisphereLight('#cfe0ff', '#5a3a40', 0.72);
  scene.add(hemi);

  const amb = new THREE.AmbientLight('#d9e4f5', 0.35);
  scene.add(amb);

  const practical = new THREE.PointLight('#ffb347', 0, 6, 1.5);
  scene.add(practical);

  // Volumetric god-ray cone (soft additive beam)
  const rayGeo = new THREE.ConeGeometry(2.4, 7.2, 24, 1, true);
  rayGeo.translate(0, -3.6, 0);
  const rayMat = new THREE.MeshBasicMaterial({
    color: '#ffeec9',
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const godRay = new THREE.Mesh(rayGeo, rayMat);
  godRay.position.set(2.4, 4.4, -1.6);
  godRay.rotation.z = 0.52;
  godRay.visible = false;
  scene.add(godRay);

  return { key, hemi, amb, practical, godRay };
}

export function applyLightingPreset(scene, rig, name = 'day-interior-window') {
  const p = LIGHTING_PRESETS[name] || LIGHTING_PRESETS['day-interior-window'];
  scene.background = new THREE.Color(p.bg);
  scene.fog = new THREE.FogExp2(p.fog, p.fogDensity);

  rig.key.color.set(p.keyColor);
  rig.key.intensity = p.keyInt;
  rig.key.position.set(...p.keyPos);

  rig.hemi.color.set(p.hemiSky);
  rig.hemi.groundColor.set(p.hemiGround);
  rig.hemi.intensity = p.hemiInt;

  rig.amb.color.set(p.ambColor);
  rig.amb.intensity = p.ambInt;

  if (p.practical) {
    rig.practical.color.set(p.practical.color);
    rig.practical.intensity = p.practical.int;
    rig.practical.distance = p.practical.dist;
    rig.practical.position.set(...p.practical.pos);
  } else {
    rig.practical.intensity = 0;
  }

  rig.godRay.visible = !!p.godRay;
  rig.godRay.material.color.set(p.keyColor);
  rig.godRay.material.opacity = name === 'canteen-spotlight' ? 0.16 : 0.10;
  return p;
}
