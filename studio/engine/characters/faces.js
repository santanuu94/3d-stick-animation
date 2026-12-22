import * as THREE from 'three';

const faceCache = new Map();
const INK = '#231a17';

/**
 * Draws crisp vector-style 512x512 face texture with expression swaps + extras.
 * Cached by state key so switching expressions is instant (0 ms, no tweening).
 */
export function getFaceTexture(state = {}) {
  const {
    eyes = 'dot',      // dot | smug | wide | happy | squint | side | sleep
    brows = 'flat',    // flat | raised | angry | worried | one-up
    mouth = 'line',    // line | smirk | o | open-shout | grin-teeth | grimace | talk-a | talk-e | talk-o | talk-closed
    extras = [],       // sweat-drop, blush, stress-lines, sunglasses, mustache, stubble, bandit-mask
    sweatOffset = 0,
  } = state;

  const key = `${eyes}|${brows}|${mouth}|${[...extras].sort().join(',')}|${Math.round(sweatOffset)}`;
  if (faceCache.has(key)) return faceCache.get(key);

  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const cx = 256;
  const ey = 238;
  const edx = 62;

  // Blush
  if (extras.includes('blush')) {
    ctx.fillStyle = 'rgba(239, 120, 145, 0.42)';
    ctx.beginPath(); ctx.ellipse(cx - 102, ey + 52, 34, 20, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + 102, ey + 52, 34, 20, 0, 0, Math.PI * 2); ctx.fill();
  }

  // Bandit mask
  if (extras.includes('bandit-mask')) {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(cx - 150, ey - 46, 300, 92, 42);
    ctx.fill();
  }

  // Stubble
  if (extras.includes('stubble')) {
    ctx.fillStyle = 'rgba(35,26,23,0.45)';
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI;
      const sx = cx + Math.cos(a) * 105;
      const sy = ey + 75 + Math.sin(a) * 62;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Eyes
  const eyeColor = extras.includes('bandit-mask') ? '#fbfbf9' : INK;
  if (eyes === 'wide') {
    for (const dx of [-edx, edx]) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(cx + dx, ey, 34, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(cx + dx, ey, 11, 0, Math.PI * 2); ctx.fill();
    }
  } else if (eyes === 'happy') {
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = 14;
    for (const dx of [-edx, edx]) {
      ctx.beginPath(); ctx.arc(cx + dx, ey + 14, 26, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    }
  } else if (eyes === 'sleep') {
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = 12;
    for (const dx of [-edx, edx]) {
      ctx.beginPath(); ctx.arc(cx + dx, ey - 2, 24, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    }
  } else if (eyes === 'squint') {
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(cx - edx - 22, ey - 16); ctx.lineTo(cx - edx + 18, ey); ctx.lineTo(cx - edx - 22, ey + 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + edx + 22, ey - 16); ctx.lineTo(cx + edx - 18, ey); ctx.lineTo(cx + edx + 22, ey + 16); ctx.stroke();
  } else if (eyes === 'smug') {
    for (const dx of [-edx, edx]) {
      ctx.fillStyle = eyeColor;
      ctx.beginPath(); ctx.ellipse(cx + dx, ey + 6, 15, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 12;
      ctx.beginPath(); ctx.moveTo(cx + dx - 28, ey - 4); ctx.lineTo(cx + dx + 28, ey - 4); ctx.stroke();
    }
  } else if (eyes === 'side') {
    for (const dx of [-edx, edx]) {
      ctx.fillStyle = eyeColor;
      ctx.beginPath(); ctx.ellipse(cx + dx + 14, ey, 14, 20, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    // dot
    for (const dx of [-edx, edx]) {
      ctx.fillStyle = eyeColor;
      ctx.beginPath(); ctx.ellipse(cx + dx, ey, 15, 22, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Sunglasses (sunset-gradient lens reflection)
  if (extras.includes('sunglasses')) {
    const grad = ctx.createLinearGradient(0, ey - 32, 0, ey + 28);
    grad.addColorStop(0, '#ff9d3b');
    grad.addColorStop(0.5, '#ff5f6d');
    grad.addColorStop(1, '#2f5fd0');
    ctx.fillStyle = grad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 12;
    ctx.beginPath(); ctx.roundRect(cx - 118, ey - 32, 102, 58, 16); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(cx + 16, ey - 32, 102, 58, 16); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 16, ey - 10); ctx.lineTo(cx + 16, ey - 10); ctx.stroke();
  }

  // Brows
  ctx.strokeStyle = extras.includes('bandit-mask') ? '#fbfbf9' : INK;
  ctx.lineWidth = 13;
  const by = ey - 50;
  if (brows === 'raised') {
    ctx.beginPath(); ctx.moveTo(cx - edx - 26, by - 16); ctx.lineTo(cx - edx + 24, by - 22); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + edx - 24, by - 22); ctx.lineTo(cx + edx + 26, by - 16); ctx.stroke();
  } else if (brows === 'angry') {
    ctx.beginPath(); ctx.moveTo(cx - edx - 26, by - 14); ctx.lineTo(cx - edx + 24, by + 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + edx - 24, by + 12); ctx.lineTo(cx + edx + 26, by - 14); ctx.stroke();
  } else if (brows === 'worried') {
    ctx.beginPath(); ctx.moveTo(cx - edx - 26, by + 10); ctx.lineTo(cx - edx + 24, by - 14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + edx - 24, by - 14); ctx.lineTo(cx + edx + 26, by + 10); ctx.stroke();
  } else if (brows === 'one-up') {
    ctx.beginPath(); ctx.moveTo(cx - edx - 24, by); ctx.lineTo(cx - edx + 22, by + 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + edx - 22, by - 20); ctx.lineTo(cx + edx + 24, by - 26); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(cx - edx - 22, by); ctx.lineTo(cx - edx + 22, by); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + edx - 22, by); ctx.lineTo(cx + edx + 22, by); ctx.stroke();
  }

  // Mustache
  const my = ey + 86;
  if (extras.includes('mustache')) {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(cx - 26, my - 22, 30, 12, -0.2, 0, Math.PI * 2);
    ctx.ellipse(cx + 26, my - 22, 30, 12, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mouth
  ctx.strokeStyle = INK;
  ctx.lineWidth = 11;
  if (mouth === 'smirk') {
    ctx.beginPath(); ctx.moveTo(cx - 28, my + 2); ctx.quadraticCurveTo(cx + 10, my + 12, cx + 38, my - 12); ctx.stroke();
  } else if (mouth === 'o' || mouth === 'talk-o') {
    ctx.fillStyle = '#3b1c1a';
    ctx.beginPath(); ctx.ellipse(cx, my, mouth === 'o' ? 20 : 26, mouth === 'o' ? 24 : 30, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (mouth === 'open-shout' || mouth === 'talk-a') {
    ctx.fillStyle = '#3b1c1a';
    ctx.beginPath(); ctx.roundRect(cx - 48, my - 24, 96, 62, [10, 10, 44, 44]); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e05353';
    ctx.beginPath(); ctx.ellipse(cx, my + 24, 30, 13, 0, 0, Math.PI * 2); ctx.fill();
  } else if (mouth === 'talk-e') {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(cx - 44, my - 16, 88, 34, 12); ctx.fill(); ctx.stroke();
  } else if (mouth === 'grin-teeth') {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(cx - 52, my - 18, 104, 42, 12); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(cx - 50, my + 2); ctx.lineTo(cx + 50, my + 2); ctx.stroke();
    for (const tx of [-24, 0, 24]) {
      ctx.beginPath(); ctx.moveTo(cx + tx, my - 17); ctx.lineTo(cx + tx, my + 23); ctx.stroke();
    }
  } else if (mouth === 'grimace') {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(cx - 46, my - 10, 92, 32, 14); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 5;
    for (const tx of [-20, 0, 20]) {
      ctx.beginPath(); ctx.moveTo(cx + tx, my - 9); ctx.lineTo(cx + tx, my + 21); ctx.stroke();
    }
  } else {
    ctx.beginPath(); ctx.moveTo(cx - 28, my); ctx.lineTo(cx + 28, my); ctx.stroke();
  }

  // Sweat drop
  if (extras.includes('sweat-drop')) {
    const sy = 152 + (sweatOffset % 60);
    const sx = cx + 138;
    ctx.fillStyle = '#8ad7ff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 28);
    ctx.quadraticCurveTo(sx + 24, sy + 6, sx, sy + 20);
    ctx.quadraticCurveTo(sx - 24, sy + 6, sx, sy - 28);
    ctx.fill();
    ctx.stroke();
  }

  // Stress lines
  if (extras.includes('stress-lines')) {
    ctx.strokeStyle = '#d9342b';
    ctx.lineWidth = 10;
    for (let i = 0; i < 3; i++) {
      const x = cx - 145 + i * 18;
      ctx.beginPath(); ctx.moveTo(x, 120); ctx.lineTo(x + 8, 165); ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  if (faceCache.size > 160) faceCache.clear();
  faceCache.set(key, tex);
  return tex;
}

export function mapFacePreset(name) {
  switch (name) {
    case 'smug': return { eyes: 'smug', brows: 'one-up', mouth: 'smirk' };
    case 'happy': return { eyes: 'happy', brows: 'raised', mouth: 'grin-teeth' };
    case 'shock': return { eyes: 'wide', brows: 'raised', mouth: 'o' };
    case 'shout': return { eyes: 'wide', brows: 'angry', mouth: 'open-shout' };
    case 'worried': return { eyes: 'dot', brows: 'worried', mouth: 'grimace' };
    case 'suspicious': return { eyes: 'side', brows: 'one-up', mouth: 'line' };
    case 'angry': return { eyes: 'squint', brows: 'angry', mouth: 'grimace' };
    case 'sleep': return { eyes: 'sleep', brows: 'flat', mouth: 'line' };
    default: return { eyes: 'dot', brows: 'flat', mouth: 'line' };
  }
}
