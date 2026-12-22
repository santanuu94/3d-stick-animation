import { lerp, easeOutBack } from '../rng.js';

// Unit = Head diameter H = 0.52m in world space (total height ~1.55m ≈ 3H).
// Each limb is a quadratic Bézier curve: { root, ctrl, end } in body-local space.
export const POSES = {
  stand: {
    bodyY: 0, bodyTilt: 0, headTilt: 0, squash: 1,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.34, 0.08], end: [-0.28, -0.14] },
    rArm: { root: [0.22, 0.24], ctrl: [0.34, 0.08], end: [0.28, -0.14] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.12, -0.49], end: [-0.13, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.12, -0.49], end: [0.13, -0.74] },
  },
  'hand-on-hip': {
    bodyY: 0.02, bodyTilt: -0.05, headTilt: 0.06, squash: 1.02,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.46, 0.14], end: [-0.22, -0.04] },
    rArm: { root: [0.22, 0.24], ctrl: [0.34, 0.06], end: [0.30, -0.14] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.14, -0.49], end: [-0.16, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.13, -0.49], end: [0.14, -0.74] },
  },
  'arms-crossed': {
    bodyY: 0, bodyTilt: -0.02, headTilt: -0.04, squash: 1.0,
    lArm: { root: [-0.22, 0.22], ctrl: [-0.12, 0.04], end: [0.16, 0.08] },
    rArm: { root: [0.22, 0.22], ctrl: [0.12, 0.02], end: [-0.16, 0.06] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.12, -0.49], end: [-0.14, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.12, -0.49], end: [0.14, -0.74] },
  },
  point: {
    bodyY: 0.02, bodyTilt: 0.08, headTilt: 0.05, squash: 1.02,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.34, 0.08], end: [-0.28, -0.10] },
    rArm: { root: [0.22, 0.24], ctrl: [0.42, 0.32], end: [0.64, 0.34] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.15, -0.49], end: [-0.20, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.15, -0.49], end: [0.18, -0.74] },
  },
  shrug: {
    bodyY: 0.02, bodyTilt: 0, headTilt: 0.08, squash: 0.96,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.42, 0.14], end: [-0.46, 0.32] },
    rArm: { root: [0.22, 0.24], ctrl: [0.42, 0.14], end: [0.46, 0.32] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.12, -0.49], end: [-0.13, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.12, -0.49], end: [0.13, -0.74] },
  },
  wave: {
    bodyY: 0.02, bodyTilt: -0.04, headTilt: -0.06, squash: 1.03,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.34, 0.06], end: [-0.26, -0.14] },
    rArm: { root: [0.22, 0.24], ctrl: [0.46, 0.34], end: [0.42, 0.62] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.12, -0.49], end: [-0.13, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.12, -0.49], end: [0.13, -0.74] },
  },
  facepalm: {
    bodyY: -0.02, bodyTilt: 0.06, headTilt: 0.16, squash: 0.94,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.32, 0.06], end: [-0.26, -0.12] },
    rArm: { root: [0.22, 0.24], ctrl: [0.40, 0.44], end: [0.06, 0.56] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.12, -0.49], end: [-0.13, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.12, -0.49], end: [0.13, -0.74] },
  },
  'shout-with-fist-up': {
    bodyY: 0.06, bodyTilt: -0.08, headTilt: -0.08, squash: 1.08,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.46, 0.40], end: [-0.36, 0.66] },
    rArm: { root: [0.22, 0.24], ctrl: [0.48, 0.42], end: [0.38, 0.72] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.18, -0.49], end: [-0.22, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.18, -0.49], end: [0.22, -0.74] },
  },
  'carry-bag': {
    bodyY: -0.02, bodyTilt: 0.07, headTilt: -0.05, squash: 0.97,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.38, 0.16], end: [-0.34, 0.02] },
    rArm: { root: [0.22, 0.24], ctrl: [0.38, 0.28], end: [0.24, 0.36] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.16, -0.49], end: [-0.20, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.16, -0.49], end: [0.18, -0.74] },
  },
  dig: {
    bodyY: -0.04, bodyTilt: 0.20, headTilt: 0.12, squash: 0.94,
    lArm: { root: [-0.22, 0.22], ctrl: [-0.08, 0.04], end: [0.14, -0.06] },
    rArm: { root: [0.22, 0.22], ctrl: [0.38, 0.08], end: [0.42, -0.18] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.18, -0.49], end: [-0.24, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.18, -0.49], end: [0.22, -0.74] },
  },
  sneak: {
    bodyY: -0.10, bodyTilt: 0.18, headTilt: -0.14, squash: 0.90,
    lArm: { root: [-0.22, 0.22], ctrl: [-0.42, 0.18], end: [-0.36, 0.02] },
    rArm: { root: [0.22, 0.22], ctrl: [0.42, 0.20], end: [0.46, 0.06] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.24, -0.48], end: [-0.18, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.20, -0.48], end: [0.28, -0.74] },
  },
  'jump-out-of-hole': {
    bodyY: 0.26, bodyTilt: -0.10, headTilt: -0.08, squash: 1.15,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.44, 0.36], end: [-0.38, 0.62] },
    rArm: { root: [0.22, 0.24], ctrl: [0.44, 0.36], end: [0.38, 0.62] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.26, -0.42], end: [-0.22, -0.66] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.26, -0.42], end: [0.22, -0.66] },
  },
  'hold-phone': {
    bodyY: 0, bodyTilt: 0.03, headTilt: 0.08, squash: 1.0,
    lArm: { root: [-0.22, 0.24], ctrl: [-0.34, 0.06], end: [-0.26, -0.12] },
    rArm: { root: [0.22, 0.24], ctrl: [0.42, 0.14], end: [0.28, 0.24] },
    lLeg: { root: [-0.11, -0.24], ctrl: [-0.12, -0.49], end: [-0.13, -0.74] },
    rLeg: { root: [0.11, -0.24], ctrl: [0.12, -0.49], end: [0.13, -0.74] },
  },
};

function lerpLimb(a, b, k) {
  return {
    root: [lerp(a.root[0], b.root[0], k), lerp(a.root[1], b.root[1], k)],
    ctrl: [lerp(a.ctrl[0], b.ctrl[0], k), lerp(a.ctrl[1], b.ctrl[1], k)],
    end: [lerp(a.end[0], b.end[0], k), lerp(a.end[1], b.end[1], k)],
  };
}

export function blendPoses(fromName, toName, t) {
  const a = POSES[fromName] || POSES.stand;
  const b = POSES[toName] || POSES.stand;
  const k = easeOutBack(t, 1.45);
  return {
    bodyY: lerp(a.bodyY, b.bodyY, k),
    bodyTilt: lerp(a.bodyTilt, b.bodyTilt, k),
    headTilt: lerp(a.headTilt, b.headTilt, k),
    squash: lerp(a.squash, b.squash, k),
    lArm: lerpLimb(a.lArm, b.lArm, k),
    rArm: lerpLimb(a.rArm, b.rArm, k),
    lLeg: lerpLimb(a.lLeg, b.lLeg, k),
    rLeg: lerpLimb(a.rLeg, b.rLeg, k),
  };
}
