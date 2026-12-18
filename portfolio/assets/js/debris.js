/* ==========================================================================
   LUNAR DEBRIS — persistent cursor-controlled particle field
   Small regolith fragments rest on the surface. Moving the real pointer
   energises them: nearby pieces lift, accelerate toward the cursor's world
   position and settle into a thin trailing stream. When the pointer stops,
   attraction fades, gravity takes over and they fall back and settle.

   One InstancedMesh, one particle array, never rebuilt on planet changes.
   ========================================================================== */

import * as THREE from '../vendor/three.module.min.js';

const TARGET_Y = 0.25;      // horizontal plane the pointer ray is intersected with
const LIFT = 0.55;          // the stream forms this far above the ground under the cursor
const ATTRACT_R = 6.4;      // world-space influence radius
const GRAVITY = 2.6;        // slightly stylised lunar g
const MAX_COUNT = 240;

export function createDebris({ camera, getHeight, count = 170, reduced = false }) {
  const geo = new THREE.IcosahedronGeometry(1, 0);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xb2b2af,
    roughness: 0.96,
    metalness: 0.0,
    flatShading: true
  });

  const mesh = new THREE.InstancedMesh(geo, mat, MAX_COUNT);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 4;
  mesh.visible = false;

  // Per-instance tone variation so fragments read as rock, not clones.
  const color = new THREE.Color();
  for (let i = 0; i < MAX_COUNT; i++) {
    const v = 0.52 + Math.random() * 0.34;
    color.setRGB(v * 0.99, v * 0.975, v * 0.94);
    mesh.setColorAt(i, color);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  /* ---------- particle state ---------- */
  const P = [];
  const dummy = new THREE.Object3D();

  const spawn = (i, initial) => {
    const p = P[i] || (P[i] = {
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      size: 0.03,
      aspect: 1,
      ground: 0,
      seed: 0
    });
    // cluster more density across the visible foreground, keep a few further out
    const x = (Math.random() * 2 - 1) * 12.5;
    const z = 6.6 - Math.pow(Math.random(), 1.35) * 11.0;
    p.size = 0.016 + Math.pow(Math.random(), 2.1) * 0.058;
    p.aspect = 0.62 + Math.random() * 0.7;
    p.ground = getHeight(x, z);
    p.pos.set(x, p.ground + p.size * 0.45 + (initial ? 0 : 0.02), z);
    p.vel.set(0, 0, 0);
    p.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    p.spin.set((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5);
    p.seed = Math.random() * 100;
    return p;
  };

  for (let i = 0; i < MAX_COUNT; i++) spawn(i, true);

  /* ---------- pointer state ---------- */
  const ndc = new THREE.Vector2(0, -0.4);
  const ray = new THREE.Raycaster();
  const rawTarget = new THREE.Vector3(0, 0.6, 1.5);
  const target = new THREE.Vector3(0, 0.6, 1.5);
  const prevTarget = new THREE.Vector3(0, 0.6, 1.5);
  const targetVel = new THREE.Vector3();
  let energy = 0;         // decays when the pointer stops
  let hasPointer = false;
  let lastClient = { x: 0, y: 0 };
  let active = false;
  let visibleCount = Math.min(count, MAX_COUNT);
  mesh.count = visibleCount;

  const tmpDir = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  const projectPointer = () => {
    ray.setFromCamera(ndc, camera);
    const o = camera.position;
    const d = ray.ray.direction;
    // intersect the pointer ray with the ground-level plane so the stream forms
    // on the visible surface beneath the cursor (never off the bottom of frame)
    if (d.y > -1e-4) return;
    const t = (TARGET_Y - o.y) / d.y;
    if (t <= 0) return;
    rawTarget.copy(o).addScaledVector(d, t);
    rawTarget.x = THREE.MathUtils.clamp(rawTarget.x, -13.5, 13.5);
    rawTarget.z = THREE.MathUtils.clamp(rawTarget.z, -4.8, 6.4);
    const gh = getHeight(rawTarget.x, rawTarget.z);
    rawTarget.y = gh + LIFT;
  };

  const onPointerMove = (e) => {
    if (!active || reduced) return;
    const dx = e.clientX - lastClient.x;
    const dy = e.clientY - lastClient.y;
    lastClient.x = e.clientX;
    lastClient.y = e.clientY;
    ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
    ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    hasPointer = true;
    const dist = Math.hypot(dx, dy);
    // energy is driven by real movement, with a gentle cap
    const gain = e.pointerType === 'touch' ? 0.55 : 1.0;
    energy = Math.min(1.0, energy + Math.min(0.55, dist / 70) * gain + 0.02);
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });

  /* ---------- frame ---------- */
  const update = (dt) => {
    if (!active || reduced) return;
    const step = Math.min(dt, 0.05);

    // pointer target smoothing + velocity
    prevTarget.copy(target);
    if (hasPointer) projectPointer();
    const k = 1 - Math.exp(-step * 16);
    target.lerp(rawTarget, k);
    targetVel.copy(target).sub(prevTarget).divideScalar(Math.max(step, 1e-4));
    if (targetVel.lengthSq() > 900) targetVel.setLength(30);

    // energy decays smoothly when the pointer rests
    energy *= Math.exp(-step * 1.9);
    if (energy < 0.004) energy = 0;

    const pull = energy; // 0..1

    for (let i = 0; i < visibleCount; i++) {
      const p = P[i];
      p.ground = getHeight(p.pos.x, p.pos.z);
      const floor = p.ground + p.size * 0.45;

      let grounded = false;

      if (pull > 0.001) {
        tmpDir.subVectors(target, p.pos);
        const dist = tmpDir.length();
        if (dist < ATTRACT_R) {
          const falloff = 1 - dist / ATTRACT_R;
          const infl = falloff * falloff * (3 - 2 * falloff) * pull;
          tmpDir.multiplyScalar(1 / Math.max(dist, 1e-3));

          // lift + pull toward the pointer
          const accel = (7.5 + 16 * pull) * infl;
          p.vel.addScaledVector(tmpDir, accel * step);

          // slight tangential curl so fragments orbit instead of clumping
          tmpTan.crossVectors(tmpDir, UP);
          if (tmpTan.lengthSq() > 1e-6) {
            tmpTan.normalize();
            p.vel.addScaledVector(tmpTan, (1.2 + 2.6 * infl) * infl * step * 2.4);
          }

          // near the core of the stream, inherit the pointer's velocity
          if (dist < 1.15) {
            const carry = (1 - dist / 1.15) * 5.2 * step;
            p.vel.x += (targetVel.x - p.vel.x) * Math.min(1, carry);
            p.vel.y += (targetVel.y * 0.55 - p.vel.y) * Math.min(1, carry);
            p.vel.z += (targetVel.z - p.vel.z) * Math.min(1, carry);
          }
        }
      }

      // gravity + drag
      p.vel.y -= GRAVITY * step;
      const drag = Math.exp(-step * (pull > 0.05 ? 1.05 : 2.4));
      p.vel.multiplyScalar(drag);

      // speed limit
      const sp = p.vel.length();
      if (sp > 24) p.vel.multiplyScalar(24 / sp);

      p.pos.addScaledVector(p.vel, step);

      // surface collision + settling
      if (p.pos.y <= floor) {
        p.pos.y = floor;
        if (p.vel.y < 0) p.vel.y = 0;
        const fr = Math.exp(-step * 9);
        p.vel.x *= fr;
        p.vel.z *= fr;
        p.spin.multiplyScalar(fr);
        if (Math.abs(p.vel.x) + Math.abs(p.vel.z) < 0.03) {
          p.vel.x = 0;
          p.vel.z = 0;
          grounded = true;
        }
      }

      // keep inside the stage; recycle anything that escapes
      if (p.pos.x < -14.5 || p.pos.x > 14.5 || p.pos.z < -5.2 || p.pos.z > 7.2 || p.pos.y > 10.5) {
        spawn(i, false);
        continue;
      }

      // spin only while moving
      if (!grounded) {
        p.rot.x += p.spin.x * step * (1 + sp * 0.25);
        p.rot.y += p.spin.y * step * (1 + sp * 0.25);
        p.rot.z += p.spin.z * step * (1 + sp * 0.25);
      }

      dummy.position.copy(p.pos);
      dummy.rotation.set(p.rot.x, p.rot.y, p.rot.z);
      dummy.scale.set(p.size * p.aspect, p.size * 0.72, p.size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
  };

  const setCount = (n) => {
    visibleCount = Math.max(10, Math.min(MAX_COUNT, n | 0));
    mesh.count = visibleCount;
  };

  const setActive = (on) => {
    active = on;
    mesh.visible = on && !reduced;
    if (on) {
      // re-project immediately so the stream starts where the pointer is
      if (hasPointer) projectPointer();
      target.copy(rawTarget);
    }
  };

  const dispose = () => {
    window.removeEventListener('pointermove', onPointerMove);
    geo.dispose();
    mat.dispose();
    if (mesh.dispose) mesh.dispose();
  };

  return { mesh, update, setActive, setCount, dispose, get energy() { return energy; } };
}
