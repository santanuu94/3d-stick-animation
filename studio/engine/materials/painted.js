import * as THREE from 'three';
import { mulberry32 } from '../rng.js';

export const INK_HEX = '#231a17';
const textureCache = new Map();

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbStr(r, g, b, a = 1) {
  return `rgba(${Math.round(Math.max(0, Math.min(255, r)))},${Math.round(Math.max(0, Math.min(255, g)))},${Math.round(Math.max(0, Math.min(255, b)))},${a})`;
}

/**
 * Procedural hand-painted Canvas2D texture with brush mottling, optional pattern,
 * bottom grime AO, and subtle wobbly ink accents. Cached deterministically by key.
 */
export function makePaintedTexture(opts = {}) {
  const {
    base = '#8d99a6',
    pattern = 'none', // 'none' | 'cinder' | 'checker' | 'tiles' | 'wood' | 'metal' | 'soil'
    accent = '#697480',
    size = 512,
    seed = 42,
    dabs = 550,
    grime = 0.22,
    inkCracks = 4,
    repeat = [1, 1],
  } = opts;

  const key = JSON.stringify({ base, pattern, accent, size, seed, dabs, grime, inkCracks });
  let tex = textureCache.get(key);
  if (!tex) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const rand = mulberry32(seed);
    const [br, bg, bb] = hexToRgb(base);
    const [ar, ag, ab] = hexToRgb(accent);

    // 1. Base fill
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);

    // 2. Pattern layer
    if (pattern === 'cinder') {
      const rows = 8;
      const cols = 4;
      const rh = size / rows;
      const cw = size / cols;
      ctx.strokeStyle = rgbStr(ar * 0.72, ag * 0.72, ab * 0.72, 0.55);
      ctx.lineWidth = Math.max(2, size * 0.008);
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + off;
          const y = r * rh;
          const v = (rand() - 0.5) * 18;
          ctx.fillStyle = rgbStr(br + v, bg + v, bb + v, 0.85);
          ctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
          ctx.strokeRect(x, y, cw, rh);
        }
      }
    } else if (pattern === 'checker' || pattern === 'tiles') {
      const n = pattern === 'checker' ? 8 : 6;
      const cell = size / n;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const isAlt = (r + c) % 2 === 0;
          if (pattern === 'checker') {
            ctx.fillStyle = isAlt ? base : accent;
          } else {
            const v = (rand() - 0.5) * 12;
            ctx.fillStyle = rgbStr(br + v, bg + v, bb + v, 1);
          }
          ctx.fillRect(c * cell, r * cell, cell, cell);
          if (pattern === 'tiles') {
            ctx.strokeStyle = rgbStr(ar * 0.65, ag * 0.65, ab * 0.65, 0.5);
            ctx.lineWidth = 2;
            ctx.strokeRect(c * cell, r * cell, cell, cell);
          }
        }
      }
    } else if (pattern === 'wood') {
      const planks = 6;
      const ph = size / planks;
      for (let p = 0; p < planks; p++) {
        const y = p * ph;
        const v = (rand() - 0.5) * 20;
        ctx.fillStyle = rgbStr(br + v, bg + v * 0.85, bb + v * 0.6, 1);
        ctx.fillRect(0, y, size, ph);
        ctx.strokeStyle = rgbStr(br * 0.68, bg * 0.65, bb * 0.62, 0.25);
        ctx.lineWidth = 1.5;
        for (let g = 0; g < 6; g++) {
          ctx.beginPath();
          const gy = y + (g + 0.5) * (ph / 6);
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(size * 0.33, gy + (rand() - 0.5) * 8, size * 0.66, gy + (rand() - 0.5) * 8, size, gy);
          ctx.stroke();
        }
        ctx.strokeStyle = rgbStr(35, 26, 23, 0.45);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    } else if (pattern === 'metal') {
      ctx.strokeStyle = rgbStr(ar * 0.6, ag * 0.6, ab * 0.6, 0.55);
      ctx.lineWidth = 3;
      const step = size / 2;
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 2; c++) {
          const x = c * step;
          const y = r * step;
          ctx.strokeRect(x + 2, y + 2, step - 4, step - 4);
          // Corner rivets
          const pad = 16;
          for (const [rx, ry] of [[x + pad, y + pad], [x + step - pad, y + pad], [x + pad, y + step - pad], [x + step - pad, y + step - pad]]) {
            ctx.fillStyle = rgbStr(br * 0.55, bg * 0.55, bb * 0.55, 0.7);
            ctx.beginPath();
            ctx.arc(rx, ry, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = rgbStr(br * 1.25, bg * 1.25, bb * 1.25, 0.6);
            ctx.beginPath();
            ctx.arc(rx - 1.5, ry - 1.5, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    } else if (pattern === 'soil') {
      const bands = 6;
      const bh = size / bands;
      for (let b = 0; b < bands; b++) {
        const t = b / bands;
        const r = br * (1 - t * 0.25) + ar * (t * 0.25);
        const g = bg * (1 - t * 0.28) + ag * (t * 0.28);
        const bl = bb * (1 - t * 0.3) + ab * (t * 0.3);
        ctx.fillStyle = rgbStr(r, g, bl, 1);
        ctx.beginPath();
        ctx.moveTo(0, b * bh);
        for (let x = 0; x <= size; x += 32) {
          ctx.lineTo(x, b * bh + Math.sin(x * 0.02 + b) * 8 + (rand() - 0.5) * 6);
        }
        ctx.lineTo(size, size);
        ctx.lineTo(0, size);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = rgbStr(35, 26, 23, 0.35);
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      // Pebbles
      for (let p = 0; p < 55; p++) {
        const px = rand() * size;
        const py = rand() * size;
        const pr = 3 + rand() * 9;
        ctx.fillStyle = rgbStr(br * (0.6 + rand() * 0.4), bg * (0.6 + rand() * 0.4), bb * (0.6 + rand() * 0.4), 0.75);
        ctx.beginPath();
        ctx.ellipse(px, py, pr, pr * (0.55 + rand() * 0.35), rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Brush mottling layer
    for (let i = 0; i < dabs; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rx = 8 + rand() * (size * 0.06);
      const ry = 4 + rand() * (size * 0.028);
      const delta = (rand() - 0.5) * 28;
      const alpha = 0.025 + rand() * 0.055;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rand() * Math.PI);
      ctx.fillStyle = rgbStr(br + delta, bg + delta, bb + delta, alpha);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Grime / AO gradient near bottom
    if (grime > 0) {
      const grad = ctx.createLinearGradient(0, size * 0.55, 0, size);
      grad.addColorStop(0, 'rgba(20,16,18,0)');
      grad.addColorStop(1, `rgba(20,16,18,${grime})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }

    // 5. Occasional hand-wobbly ink cracks
    ctx.strokeStyle = 'rgba(35,26,23,0.28)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (let c = 0; c < inkCracks; c++) {
      let cx = rand() * size;
      let cy = rand() * size;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      const segs = 4 + Math.floor(rand() * 5);
      for (let s = 0; s < segs; s++) {
        cx += (rand() - 0.5) * 38;
        cy += (rand() - 0.3) * 30;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }

    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    textureCache.set(key, tex);
  }

  const out = tex.clone();
  out.needsUpdate = true;
  out.repeat.set(repeat[0], repeat[1]);
  return out;
}

export function makePaintedMaterial(opts = {}) {
  const { roughness = 0.78, metalness = 0.05, emissive = '#000000', emissiveIntensity = 0 } = opts;
  return new THREE.MeshStandardMaterial({
    map: makePaintedTexture(opts),
    roughness,
    metalness,
    emissive: new THREE.Color(emissive),
    emissiveIntensity,
  });
}

/**
 * Selective inverted-hull ink outline ONLY for hero/story props (never background walls).
 */
export function addInkOutline(mesh, scale = 1.035, opacity = 0.88) {
  const outlineMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(INK_HEX),
    side: THREE.BackSide,
    transparent: opacity < 1,
    opacity,
  });
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(scale);
  outline.userData.isInkOutline = true;
  mesh.add(outline);
  return outline;
}
