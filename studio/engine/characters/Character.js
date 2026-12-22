import * as THREE from 'three';
import { getFaceTexture, mapFacePreset } from './faces.js';
import { POSES, blendPoses } from './poses.js';
import { hashString, clamp } from '../rng.js';

const INK = '#231a17';

/**
 * Flat 2D ink stickman living in a 3D world:
 * - Cylindrical billboard (faces camera around Y axis, stays upright)
 * - Vector Canvas2D high-DPI sheet (1024x1280) with rubber-hose Bézier limbs
 * - Light-direction shading crescent on head & body
 * - Tiny 2px white spark highlight on dot hands (signature house touch)
 * - Hidden alpha-tested cutout shadow caster mesh so 3D lights cast real stick shadows
 */
export class StickCharacter {
  constructor(id, spec = {}) {
    this.id = id;
    this.spec = {
      body: spec.body || 'bean',          // bean | capsule-tall | pear
      color: spec.color || '#f5c518',
      hair: spec.hair || 'tuft-brown',    // tuft-brown | side-part-black | bun | cap-guard | cap-captain | beanie | none
      extras: spec.extras || [],          // nametag:TEXT, badge, tie, belt
      scale: spec.scale || 1.0,
    };
    this.seed = hashString(id);
    this.group = new THREE.Group();
    this.group.name = `char_${id}`;

    // Main visual canvas plane (drawn sharp every frame when state changes)
    this.canvas = document.createElement('canvas');
    this.canvas.width = 640;
    this.canvas.height = 900;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.magFilter = THREE.LinearFilter;

    // 1.35m wide x 1.9m tall local plane; feet sit cleanly at y = 0
    const planeGeo = new THREE.PlaneGeometry(1.38 * this.spec.scale, 1.94 * this.spec.scale);
    planeGeo.translate(0, 0.90 * this.spec.scale, 0);

    this.mat = new THREE.MeshBasicMaterial({
      map: this.tex,
      transparent: true,
      alphaTest: 0.08,
      side: THREE.DoubleSide,
      depthWrite: true,
    });
    this.mesh = new THREE.Mesh(planeGeo, this.mat);
    this.mesh.castShadow = true;
    this.mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: this.tex,
      alphaTest: 0.35,
    });
    this.group.add(this.mesh);
    this.lastRenderKey = '';
  }

  _drawLimb(ctx, limb, px, py, scale, strokeW, rimColor) {
    const x0 = px + limb.root[0] * scale;
    const y0 = py - limb.root[1] * scale;
    const xc = px + limb.ctrl[0] * scale;
    const yc = py - limb.ctrl[1] * scale;
    const x1 = px + limb.end[0] * scale;
    const y1 = py - limb.end[1] * scale;
    if (rimColor) {
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = strokeW + 5;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(xc, yc, x1, y1); ctx.stroke();
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = strokeW;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(xc, yc, x1, y1); ctx.stroke();
    return [x1, y1];
  }

  _drawHairOrHat(ctx, hx, hy, hr, inkW) {
    const h = this.spec.hair;
    ctx.strokeStyle = INK;
    ctx.lineWidth = inkW;
    if (h === 'tuft-brown') {
      ctx.fillStyle = '#5c3c24';
      ctx.beginPath();
      ctx.moveTo(hx - hr * 0.65, hy - hr * 0.68);
      ctx.quadraticCurveTo(hx - hr * 0.25, hy - hr * 1.42, hx + hr * 0.1, hy - hr * 1.05);
      ctx.quadraticCurveTo(hx + hr * 0.45, hy - hr * 1.38, hx + hr * 0.68, hy - hr * 0.66);
      ctx.quadraticCurveTo(hx, hy - hr * 0.85, hx - hr * 0.65, hy - hr * 0.68);
      ctx.fill(); ctx.stroke();
    } else if (h === 'side-part-black') {
      ctx.fillStyle = '#262026';
      ctx.beginPath();
      ctx.arc(hx, hy - hr * 0.08, hr * 1.03, Math.PI * 1.05, Math.PI * 1.95);
      ctx.quadraticCurveTo(hx + hr * 0.35, hy - hr * 0.72, hx - hr * 0.98, hy - hr * 0.25);
      ctx.fill(); ctx.stroke();
    } else if (h === 'cap-guard' || h === 'cap-captain') {
      ctx.fillStyle = h === 'cap-captain' ? '#233a6b' : '#4a5568';
      ctx.beginPath();
      ctx.roundRect(hx - hr * 0.95, hy - hr * 1.18, hr * 1.9, hr * 0.68, [26, 26, 6, 6]);
      ctx.fill(); ctx.stroke();
      // Visor
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(hx + hr * 0.25, hy - hr * 0.56, hr * 0.72, hr * 0.15, 0.08, 0, Math.PI * 2);
      ctx.fill();
      // Gold badge on cap
      ctx.fillStyle = '#ffd84a';
      ctx.beginPath(); ctx.arc(hx, hy - hr * 0.88, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (h === 'beanie') {
      ctx.fillStyle = '#d9342b';
      ctx.beginPath();
      ctx.arc(hx, hy - hr * 0.14, hr * 1.02, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fbfbf9';
      ctx.beginPath(); ctx.arc(hx, hy - hr * 1.18, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  update(ctxState) {
    const {
      time = 0,
      cameraPos = new THREE.Vector3(0, 1.4, 4),
      pose = 'stand',
      prevPose = pose,
      poseBlend = 1,
      face = 'neutral',
      mouth = null,
      extras = [],
      ambientTint = '#ffffff',
      rimColor = null,
      lightSide = -1, // -1 shadow left, +1 shadow right
      outlinePx = 11, // maps to ~7px at 1080 wide medium shot
    } = ctxState;

    // Cylindrical billboard: rotate Y only so stickman stays upright
    const dx = cameraPos.x - this.group.position.x;
    const dz = cameraPos.z - this.group.position.z;
    this.group.rotation.y = Math.atan2(dx, dz);

    // Idle breathing + blinking (deterministic from seed + time)
    const phase = (this.seed % 1000) / 100;
    const breath = 1 + Math.sin(time * 2.5 + phase) * 0.015;
    const blinkCycle = (time + (phase % 3.2)) % 3.4;
    const isBlinking = blinkCycle > 3.28;

    const p = blendPoses(prevPose, pose, clamp(poseBlend, 0, 1));
    const faceSpec = typeof face === 'string' ? mapFacePreset(face) : { ...face };
    if (mouth) faceSpec.mouth = mouth;
    if (isBlinking && faceSpec.eyes !== 'wide') faceSpec.eyes = 'sleep';
    faceSpec.extras = [...(this.spec.extras || []), ...(extras || [])];
    faceSpec.sweatOffset = Math.floor(time * 24) * 3;

    const key = [
      pose, prevPose, poseBlend.toFixed(2),
      faceSpec.eyes, faceSpec.brows, faceSpec.mouth,
      Math.round(time * 8), ambientTint, rimColor || '', lightSide > 0 ? 1 : -1,
    ].join('|');
    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const cx = W * 0.5;
    const bodyCy = 490 - p.bodyY * 260;
    const scale = 330;
    const strokeW = outlinePx;

    ctx.save();
    ctx.translate(cx, bodyCy + 190);
    ctx.rotate(p.bodyTilt);
    ctx.scale(1 / (p.squash * breath), p.squash * breath);
    ctx.translate(0, -190);

    // 1. Legs behind body
    const lFoot = this._drawLimb(ctx, p.lLeg, 0, 0, scale, strokeW * 0.92, rimColor);
    const rFoot = this._drawLimb(ctx, p.rLeg, 0, 0, scale, strokeW * 0.92, rimColor);
    // Rounded nub feet
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.ellipse(lFoot[0] - 12, lFoot[1], 24, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(rFoot[0] + 12, rFoot[1], 24, 11, 0, 0, Math.PI * 2); ctx.fill();

    // 2. Body bean/capsule
    const bw = this.spec.body === 'pear' ? 116 : 96;
    const bh = this.spec.body === 'capsule-tall' ? 156 : 126;
    ctx.beginPath();
    ctx.ellipse(0, 0, bw, bh, 0, 0, Math.PI * 2);
    const bGrad = ctx.createLinearGradient(0, -bh, 0, bh);
    bGrad.addColorStop(0, this.spec.color);
    bGrad.addColorStop(1, '#00000033');
    ctx.fillStyle = this.spec.color;
    ctx.fill();
    ctx.fillStyle = bGrad;
    ctx.fill();

    // Body shadow crescent
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(20, 22, 42, 0.22)';
    ctx.beginPath();
    ctx.ellipse(lightSide * bw * 0.72, 10, bw * 0.65, bh * 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Outfit details (collar V, buttons, optional nametag)
    ctx.strokeStyle = INK;
    ctx.lineWidth = strokeW * 0.55;
    ctx.beginPath(); ctx.moveTo(-26, -bh + 24); ctx.lineTo(0, -bh + 64); ctx.lineTo(26, -bh + 24); ctx.stroke();
    ctx.fillStyle = INK;
    for (const by of [-20, 16, 52]) {
      ctx.beginPath(); ctx.arc(0, by, 7, 0, Math.PI * 2); ctx.fill();
    }
    const tagExtra = this.spec.extras.find((e) => e.startsWith('nametag:'));
    if (tagExtra) {
      const label = tagExtra.slice(8).slice(0, 10);
      ctx.fillStyle = '#fbfbf9';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(14, -46, 68, 30, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = '800 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 48, -31);
    }

    // Body outline (with optional rim stroke)
    if (rimColor) {
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = strokeW + 8;
      ctx.beginPath(); ctx.ellipse(0, 0, bw, bh, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = strokeW;
    ctx.beginPath(); ctx.ellipse(0, 0, bw, bh, 0, 0, Math.PI * 2); ctx.stroke();

    // 3. Arms + dot hands + signature 2px white highlight spark
    for (const arm of [p.lArm, p.rArm]) {
      const [hx, hy] = this._drawLimb(ctx, arm, 0, 0, scale, strokeW * 0.92, rimColor);
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(hx, hy, 18, 0, Math.PI * 2); ctx.fill();
      // Signature house touch: tiny white spark on dot hand
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(hx - 5, hy - 5, 4, 0, Math.PI * 2); ctx.fill();
    }

    // 4. Head (overlaps top of body by ~10%, no neck)
    const hr = 112;
    const headY = -bh - hr * 0.68;
    ctx.save();
    ctx.translate(0, headY);
    ctx.rotate(p.headTilt);

    // Head warm-white fill
    ctx.beginPath();
    ctx.ellipse(0, 0, hr * 1.04, hr * 0.95, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fbfbf9';
    ctx.fill();

    // Soft shading crescent following key light direction
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(206, 209, 224, 0.72)';
    ctx.beginPath();
    ctx.ellipse(lightSide * hr * 0.72, 10, hr * 0.68, hr * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.beginPath();
    ctx.ellipse(-lightSide * hr * 0.42, -hr * 0.38, hr * 0.28, hr * 0.16, -lightSide * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Rim stroke on head
    if (rimColor) {
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = strokeW + 8;
      ctx.beginPath(); ctx.ellipse(0, 0, hr * 1.04, hr * 0.95, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = strokeW;
    ctx.beginPath(); ctx.ellipse(0, 0, hr * 1.04, hr * 0.95, 0, 0, Math.PI * 2); ctx.stroke();

    // Hair / Hat
    this._drawHairOrHat(ctx, 0, 0, hr, strokeW);

    // Face layer (crisp texture swap)
    const faceTex = getFaceTexture(faceSpec);
    ctx.drawImage(faceTex.image, -hr * 0.95, -hr * 0.90, hr * 1.9, hr * 1.85);

    ctx.restore();
    ctx.restore();

    // Scene ambient tint (capped so characters never turn pitch black)
    const tint = new THREE.Color(ambientTint);
    tint.r = Math.max(0.65, tint.r);
    tint.g = Math.max(0.65, tint.g);
    tint.b = Math.max(0.65, tint.b);
    this.mat.color.copy(tint);

    this.tex.needsUpdate = true;
  }
}
