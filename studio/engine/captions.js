import { easeOutBack, clamp } from './rng.js';

/**
 * Crisp word-by-word Poppins ExtraBold caption renderer + end-frame ink iris stamp.
 * Drawn on a 2D overlay canvas AFTER post-processing (never blurred, bloomed, or graded).
 */
export function drawCaptionOverlay(ctx, width, height, words, time, totalDuration) {
  ctx.clearRect(0, 0, width, height);

  // 1. Find active spoken word
  let active = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (time >= w.t0 && time < w.t1 + 0.04) {
      active = w;
      break;
    }
  }

  if (active && active.w) {
    const age = Math.max(0, time - active.t0);
    const popT = clamp(age / (4 / 30), 0, 1); // 4-frame pop-in @ 30fps
    const scale = 0.6 + 0.4 * easeOutBack(popT, 1.8) * (active.emphasis ? 1.15 : 1.0);
    const fontSize = Math.round(76 * (width / 1080));
    const strokeW = Math.max(4, Math.round(10 * (width / 1080)));
    const cy = Math.round(height * 0.70);

    ctx.save();
    ctx.translate(width / 2, cy);
    ctx.scale(scale, scale);
    ctx.font = `800 ${fontSize}px "Poppins", "Arial Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    // Soft drop shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 5;

    // Thick black outline
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = strokeW;
    ctx.strokeText(active.w, 0, 0);

    // Fill (yellow emphasis or crisp white)
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = active.emphasis ? '#ffd84a' : '#ffffff';
    ctx.fillText(active.w, 0, 0);
    ctx.restore();
  }

  // 2. Signature house touch: ink-circle iris close on last 0.4s
  const tail = totalDuration - time;
  if (tail <= 0.42 && totalDuration > 2) {
    const k = clamp(1 - tail / 0.42, 0, 1);
    const maxR = Math.hypot(width, height) * 0.65;
    const r = Math.max(0, maxR * (1 - k * k));
    ctx.save();
    ctx.fillStyle = '#09080a';
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.arc(width / 2, height * 0.45, r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    ctx.restore();
  }
}
