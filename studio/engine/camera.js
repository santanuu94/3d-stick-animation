import { easeInOutSine, easeOutExpo, lerp, noise1D } from './rng.js';

/**
 * Computes camera position & lookAt for a frame. Every shot ALWAYS moves.
 */
export function applyCameraMove(camera, camSpec, localT, shotIndex = 0) {
  const from = camSpec.from || [0, 1.45, 4.2];
  const to = camSpec.to || [0, 1.4, 3.65];
  const lookAt = camSpec.lookAt || [0, 1.25, 0];
  const move = camSpec.move || 'pushIn';
  const lens = camSpec.lens || 38; // mm equivalent

  // Convert 35mm-equiv focal length to vertical FOV for 9:16 sensor
  const sensorH = 36;
  camera.fov = Math.max(20, Math.min(72, (2 * Math.atan(sensorH / (2 * lens)) * 180) / Math.PI));
  camera.updateProjectionMatrix();

  const ease = move === 'snapZoom' || move === 'whipPan' ? easeOutExpo(localT) : easeInOutSine(localT);
  let x = lerp(from[0], to[0], ease);
  let y = lerp(from[1], to[1], ease);
  let z = lerp(from[2], to[2], ease);

  if (move === 'arcLeft') {
    x += Math.sin(localT * 0.45) * 0.45;
  } else if (move === 'arcRight') {
    x -= Math.sin(localT * 0.45) * 0.45;
  } else if (move === 'handheld') {
    x += noise1D(localT * 6.5, 300 + shotIndex) * 0.06;
    y += noise1D(localT * 7.2, 700 + shotIndex) * 0.05;
  } else {
    // Subtle continuous drift so no frame is ever frozen
    x += Math.sin(localT * Math.PI) * 0.05;
  }

  camera.position.set(x, y, z);
  camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
}
