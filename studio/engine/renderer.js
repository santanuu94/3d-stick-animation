import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { StickCharacter } from './characters/Character.js';
import { createLightRig, applyLightingPreset } from './lighting.js';
import { buildSet } from './sets/sets.js';
import { buildFxLayer } from './fx/particles.js';
import { applyCameraMove } from './camera.js';
import { drawCaptionOverlay } from './captions.js';
import { clamp, hashString } from './rng.js';

export class StickmanEngine {
  constructor(container, film, opts = {}) {
    this.film = film;
    this.width = opts.width || film.width || 1080;
    this.height = opts.height || film.height || 1920;
    this.fps = film.fps || 30;
    this.shots = film.shots || [];
    this.words = film.words || [];
    this.totalDuration = this.shots.length ? Math.max(...this.shots.map((s) => s.t1)) : 5;
    this.totalFrames = Math.max(1, Math.ceil(this.totalDuration * this.fps));

    // WebGL Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // 2D compositor canvas (merges WebGL + crisp unblurred captions + iris)
    this.outCanvas = document.createElement('canvas');
    this.outCanvas.width = this.width;
    this.outCanvas.height = this.height;
    this.outCanvas.style.width = '100%';
    this.outCanvas.style.height = '100%';
    this.outCanvas.style.display = 'block';
    this.outCtx = this.outCanvas.getContext('2d');

    this.capCanvas = document.createElement('canvas');
    this.capCanvas.width = this.width;
    this.capCanvas.height = this.height;
    this.capCtx = this.capCanvas.getContext('2d');

    container.innerHTML = '';
    container.appendChild(this.outCanvas);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, this.width / this.height, 0.1, 80);
    this.lightRig = createLightRig(this.scene);

    // Post-processing (RenderPass -> half-res UnrealBloomPass -> OutputPass)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(this.width / 2)), Math.max(1, Math.floor(this.height / 2))),
      0.35,
      0.45,
      0.86
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Build cast
    this.actors = new Map();
    for (const [id, spec] of Object.entries(film.cast || {})) {
      const ch = new StickCharacter(id, spec);
      ch.group.visible = false;
      this.scene.add(ch.group);
      this.actors.set(id, ch);
    }

    // Active set/FX caches
    this.activeShotId = null;
    this.setGroup = null;
    this.fxLayer = null;
    this.activePreset = null;
  }

  _findShot(time) {
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (time >= s.t0 && time < s.t1) return { shot: s, index: i };
    }
    const last = this.shots.length - 1;
    return last >= 0 ? { shot: this.shots[last], index: last } : { shot: null, index: 0 };
  }

  _mountShot(shot) {
    if (this.setGroup) {
      this.scene.remove(this.setGroup);
      this.setGroup = null;
    }
    if (this.fxLayer) {
      this.scene.remove(this.fxLayer.group);
      this.fxLayer = null;
    }
    this.setGroup = buildSet(shot.set || 'cell', shot.setOpts || {});
    this.scene.add(this.setGroup);

    this.fxLayer = buildFxLayer(shot.fx || [{ type: 'dust', count: 65 }], hashString(shot.id || 's0'));
    this.scene.add(this.fxLayer.group);

    this.activePreset = applyLightingPreset(this.scene, this.lightRig, shot.lighting || 'day-interior-window');
    this.bloomPass.strength = this.activePreset.bloomStrength;
    this.bloomPass.threshold = this.activePreset.bloomThreshold;
    this.activeShotId = shot.id;
  }

  renderFrame(frameIndex) {
    const time = clamp(frameIndex / this.fps, 0, this.totalDuration);
    const { shot, index } = this._findShot(time);
    if (!shot) return { time, shotId: '' };

    if (shot.id !== this.activeShotId) this._mountShot(shot);

    const dur = Math.max(0.05, shot.t1 - shot.t0);
    const localT = clamp((time - shot.t0) / dur, 0, 1);

    // Camera (always moving)
    applyCameraMove(this.camera, shot.camera || {}, localT, index);

    // Light direction projected onto X for character shading crescent
    const lightSide = this.lightRig.key.position.x >= 0 ? -1 : 1;

    // Reset actor visibility then update shot actors
    for (const ch of this.actors.values()) ch.group.visible = false;
    for (const a of shot.actors || []) {
      const ch = this.actors.get(a.id);
      if (!ch) continue;
      ch.group.visible = true;
      const pos = a.pos || [0, 0, 0];
      ch.group.position.set(pos[0], pos[1], pos[2]);

      // Resolve face & pose timed to narration
      let face = 'neutral';
      let mouth = null;
      let extras = a.extras || [];
      if (Array.isArray(a.faces) && a.faces.length) {
        for (const f of a.faces) {
          if (time >= shot.t0 + (f.at || 0)) {
            face = f.face || face;
            if (f.mouth) mouth = f.mouth;
            if (f.extras) extras = [...extras, ...f.extras];
          }
        }
      }
      ch.update({
        time,
        cameraPos: this.camera.position,
        pose: a.pose || 'stand',
        prevPose: a.prevPose || a.pose || 'stand',
        poseBlend: clamp((time - shot.t0) / (4 / this.fps), 0, 1),
        face,
        mouth,
        extras,
        ambientTint: this.activePreset.charTint,
        rimColor: this.activePreset.rimColor,
        lightSide,
      });
    }

    // FX update
    if (this.fxLayer) this.fxLayer.update(time);

    // Render 3D scene + post
    this.composer.render();

    // Composite 3D frame + unblurred word-by-word captions
    this.outCtx.drawImage(this.renderer.domElement, 0, 0, this.width, this.height);
    drawCaptionOverlay(this.capCtx, this.width, this.height, this.words, time, this.totalDuration);
    this.outCtx.drawImage(this.capCanvas, 0, 0);

    return { time, shotId: shot.id };
  }
}
