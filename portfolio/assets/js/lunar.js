/* ==========================================================================
   LUNAR ENVIRONMENT — one persistent 3D scene for chapters 01–06
   - procedural cratered terrain with PBR regolith materials
   - directional solar lighting, real shadows, subtle planet bounce light
   - one persistent debris simulation (see debris.js)
   - six planetary states swapped at the darkest point of a shadow-lapse
   ========================================================================== */

import * as THREE from '../vendor/three.module.min.js';
import { PLANET_META, loadPlanet } from './planets.js';
import { createDebris } from './debris.js';

/* ---------- quality presets ---------- */
export const QUALITY = {
  low: {
    dpr: 1.0, terrain: [110, 92], rocks: 48, boulders: 40, stars: 650,
    shadows: false, shadowMap: 512, debris: 55, aa: false
  },
  medium: {
    dpr: 1.25, terrain: [170, 140], rocks: 95, boulders: 58, stars: 1050,
    shadows: true, shadowMap: 1024, debris: 105, aa: true
  },
  high: {
    dpr: 1.6, terrain: [240, 200], rocks: 150, boulders: 74, stars: 1600,
    shadows: true, shadowMap: 2048, debris: 165, aa: true
  },
  ultra: {
    dpr: 2.0, terrain: [300, 250], rocks: 200, boulders: 90, stars: 2200,
    shadows: true, shadowMap: 4096, debris: 220, aa: true
  }
};

const SUN_DIR = new THREE.Vector3(-0.76, 0.34, 0.55).normalize();
const BASE_SUN = 3.5;
const BASE_HEMI = 0.22;

/* ---------- deterministic noise ---------- */
function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < 4; i++) {
    sum += amp * vnoise(x * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/* ---------- craters ---------- */
const CRATERS = [
  { x: -5.6, z: 3.6, r: 2.9, depth: 0.42, rim: 0.26 },
  { x: 6.6, z: -1.6, r: 3.8, depth: 0.58, rim: 0.32 },
  { x: -11.5, z: -6.5, r: 5.4, depth: 0.82, rim: 0.40 },
  { x: 13.0, z: -11.0, r: 5.0, depth: 0.72, rim: 0.38 },
  { x: -1.6, z: -16.5, r: 4.2, depth: 0.52, rim: 0.30 },
  { x: 20.5, z: 2.5, r: 4.6, depth: 0.58, rim: 0.34 },
  { x: -19.5, z: 2.0, r: 5.2, depth: 0.68, rim: 0.36 },
  { x: 4.0, z: -30.0, r: 8.0, depth: 1.05, rim: 0.48 },
  { x: -20.0, z: -26.0, r: 7.0, depth: 0.95, rim: 0.44 },
  { x: 26.0, z: -27.0, r: 6.5, depth: 0.86, rim: 0.40 },
  { x: -9.5, z: 12.5, r: 3.2, depth: 0.46, rim: 0.28 },
  { x: 0.8, z: 5.6, r: 2.1, depth: 0.26, rim: 0.18 },
  { x: 16.0, z: 11.0, r: 4.2, depth: 0.55, rim: 0.3 },
  { x: -26.0, z: -8.0, r: 6.0, depth: 0.8, rim: 0.4 }
];

export function terrainHeight(x, z) {
  let h = (fbm(x * 0.05 + 3.1, z * 0.05 - 1.7) - 0.5) * 1.55
        + (fbm(x * 0.16 + 11.3, z * 0.16 + 7.7) - 0.5) * 0.34;

  for (let i = 0; i < CRATERS.length; i++) {
    const c = CRATERS[i];
    const dx = x - c.x, dz = z - c.z;
    const d2 = dx * dx + dz * dz;
    const lim = c.r * 2.6;
    if (d2 > lim * lim) continue;
    const t = Math.sqrt(d2) / c.r;
    if (t < 1) {
      h += -c.depth * (1 - t * t) + c.rim * Math.exp(-Math.pow((t - 0.98) / 0.13, 2));
    } else {
      h += c.rim * Math.exp(-Math.pow((t - 1) / 0.17, 2)) * 0.55
         + c.rim * 0.32 * Math.exp(-(t - 1) * 2.3);
    }
  }

  // distant highlands rising toward the horizon
  if (z < -40) {
    const k = Math.min(1, (-z - 40) / 58);
    h += k * k * (fbm(x * 0.075 + 21.4, z * 0.075 + 4.2) * 3.4 + 0.35);
  }
  return h;
}

/* ========================================================================== */
export function initLunar(canvas, options = {}) {
  if (!canvas) return null;

  const reduced = !!options.reduced;
  let tier = options.tier || 'high';
  let cfg = QUALITY[tier] || QUALITY.high;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: cfg.aa,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false
    });
  } catch (err) {
    return null;
  }

  const gl = renderer.getContext();
  if (!gl) return null;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x020306, 1);
  renderer.shadowMap.enabled = cfg.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.08, 900);
  const camBase = new THREE.Vector3(0, 1.7, 8.6);
  const camLook = new THREE.Vector3(0, 5.2, -40);

  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4;

  /* ---------------- lights ---------------- */
  const sunTarget = new THREE.Object3D();
  sunTarget.position.set(0, 4, -18);
  scene.add(sunTarget);

  const sun = new THREE.DirectionalLight(0xfff4e6, BASE_SUN);
  sun.position.copy(sunTarget.position).addScaledVector(SUN_DIR, 110);
  sun.target = sunTarget;
  sun.castShadow = cfg.shadows;
  sun.shadow.mapSize.set(cfg.shadowMap, cfg.shadowMap);
  sun.shadow.camera.near = 15;
  sun.shadow.camera.far = 260;
  sun.shadow.camera.left = -64;
  sun.shadow.camera.right = 64;
  sun.shadow.camera.top = 54;
  sun.shadow.camera.bottom = -46;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 2.2;
  scene.add(sun);

  const hemi = new THREE.HemisphereLight(0x8fa3c4, 0x101010, BASE_HEMI);
  scene.add(hemi);

  // planet-shine: a faint directional fill from the planet's side, tinted per world
  const bounce = new THREE.DirectionalLight(0xffe2b0, 0.3);
  bounce.position.set(4, 14, -12);
  bounce.target.position.set(0, 0, 4);
  scene.add(bounce);
  scene.add(bounce.target);

  /* ---------------- stars ---------------- */
  const MAX_STARS = 2200;
  const starGeo = new THREE.BufferGeometry();
  const starPos = new Float32Array(MAX_STARS * 3);
  const starCol = new Float32Array(MAX_STARS * 3);
  let seed = 1337;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < MAX_STARS; i++) {
    // upper hemisphere, biased toward the visible sky
    const theta = rnd() * Math.PI * 2;
    const y = Math.pow(rnd(), 0.72) * 0.98 + 0.02;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const R = 420;
    starPos[i * 3] = Math.cos(theta) * r * R;
    starPos[i * 3 + 1] = y * R - 40;
    starPos[i * 3 + 2] = Math.sin(theta) * r * R - 120;
    const b = 0.35 + Math.pow(rnd(), 2.2) * 0.65;
    const warm = rnd();
    starCol[i * 3] = b * (0.86 + warm * 0.14);
    starCol[i * 3 + 1] = b * 0.92;
    starCol[i * 3 + 2] = b * (1.0 - warm * 0.1);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  starGeo.setDrawRange(0, cfg.stars);
  const starMat = new THREE.PointsMaterial({
    size: 1.45,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    toneMapped: false
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  stars.renderOrder = -2;
  scene.add(stars);

  /* ---------------- terrain material + mesh ---------------- */
  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.0,
    vertexColors: true
  });
  terrainMat.bumpScale = 0.75;

  // lunar albedo + bump, loaded silently; the mesh is ready before textures land
  loader.load('assets/tex/moon_tile.jpg', (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    t.repeat.set(13, 12);
    t.anisotropy = Math.min(maxAniso, 8);
    terrainMat.map = t;
    terrainMat.needsUpdate = true;
  }, undefined, () => {});
  loader.load('assets/tex/moon_bump.jpg', (t) => {
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    t.repeat.set(13, 12);
    terrainMat.bumpMap = t;
    terrainMat.needsUpdate = true;
  }, undefined, () => {});
  terrainMat.bumpScale = 0.6;

  let terrain = null;
  const buildTerrain = (c) => {
    if (terrain) {
      scene.remove(terrain);
      terrain.geometry.dispose();
    }
    const [sx, sz] = c.terrain;
    const geo = new THREE.PlaneGeometry(260, 240, sx, sz);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -86);
    const pos = geo.attributes.position;
    const count = pos.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = terrainHeight(x, z);
      // gentle curvature toward the far horizon
      const drop = -Math.pow(Math.max(0, -z - 58), 2) * 0.00052;
      pos.setY(i, h + drop);
      const n = fbm(x * 0.1 + 5.2, z * 0.1 - 3.4);
      const s = 0.68 + n * 0.5;
      colors[i * 3] = s * 0.97;
      colors[i * 3 + 1] = s * 0.985;
      colors[i * 3 + 2] = s * 1.0;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    terrain = new THREE.Mesh(geo, terrainMat);
    terrain.receiveShadow = true;
    terrain.castShadow = c.shadows;
    terrain.frustumCulled = false;
    scene.add(terrain);
  };

  /* ---------------- rocks ---------------- */
  // an irregular lump: icosahedron displaced along its normals by position-hashed
  // noise (hash of the position so duplicated seam vertices move together)
  const rockGeo = (() => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const n1 = hash2(v.x * 2.3 + 7.1, v.y * 2.3 - 3.3 + v.z * 1.9);
      const n2 = hash2(v.y * 5.1 - 1.7, v.z * 5.1 + 9.2 + v.x * 4.3);
      const k = 0.74 + n1 * 0.36 + n2 * 0.16;
      p.setXYZ(i, v.x * k, v.y * k, v.z * k);
    }
    g.computeVertexNormals();
    return g;
  })();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x8e8e8c, roughness: 1.0, metalness: 0.0, flatShading: true
  });
  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0x88888a, roughness: 1.0, metalness: 0.0, flatShading: true
  });

  let rocks = null;
  let boulders = null;
  const dummy = new THREE.Object3D();

  const buildRocks = (c) => {
    if (rocks) { scene.remove(rocks); rocks.dispose(); rocks = null; }
    if (boulders) { scene.remove(boulders); boulders.dispose(); boulders = null; }

    // scattered foreground / midground fragments
    rocks = new THREE.InstancedMesh(rockGeo, rockMat, c.rocks);
    const color = new THREE.Color();
    for (let i = 0; i < c.rocks; i++) {
      let x, z, tries = 0;
      do {
        x = (Math.random() * 2 - 1) * 23;
        z = 6.2 - Math.pow(Math.random(), 1.25) * 40;
        tries++;
      } while (tries < 8 && Math.abs(x) < 1.8 && z > 0.5);
      const big = Math.random() > 0.95 && Math.abs(x) > 6;
      const s = big ? 0.22 + Math.random() * 0.26 : 0.045 + Math.pow(Math.random(), 2.2) * 0.22;
      const sy = s * (0.5 + Math.random() * 0.42);
      dummy.position.set(x, terrainHeight(x, z) + sy * 0.34, z);
      dummy.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      dummy.scale.set(s, sy, s * (0.75 + Math.random() * 0.5));
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      const v = 0.5 + Math.random() * 0.36;
      color.setRGB(v, v * 0.995, v * 0.985);
      rocks.setColorAt(i, color);
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.castShadow = c.shadows;
    rocks.receiveShadow = true;
    rocks.frustumCulled = false;
    scene.add(rocks);

    // jagged boulder ridge along the horizon
    boulders = new THREE.InstancedMesh(rockGeo, boulderMat, c.boulders);
    for (let i = 0; i < c.boulders; i++) {
      const a = (i / (c.boulders - 1) - 0.5) * 2.5 + (Math.random() - 0.5) * 0.06;
      const dist = 52 + Math.pow(Math.random(), 0.75) * 78;
      const x = Math.sin(a) * dist * 1.25;
      const z = -Math.cos(a) * dist - 6;
      const s = 0.8 + Math.pow(Math.random(), 2.0) * 5.0;
      const sy = s * (0.5 + Math.random() * 1.05);
      const drop = -Math.pow(Math.max(0, -z - 58), 2) * 0.00052;
      dummy.position.set(x, terrainHeight(x, z) + drop + sy * 0.22, z);
      dummy.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      dummy.scale.set(s * (0.7 + Math.random() * 0.5), sy, s * (0.6 + Math.random() * 0.5));
      dummy.updateMatrix();
      boulders.setMatrixAt(i, dummy.matrix);
      const v = 0.58 + Math.random() * 0.34;
      color.setRGB(v, v * 0.995, v * 0.99);
      boulders.setColorAt(i, color);
    }
    boulders.instanceMatrix.needsUpdate = true;
    if (boulders.instanceColor) boulders.instanceColor.needsUpdate = true;
    boulders.castShadow = false;
    boulders.receiveShadow = true;
    boulders.frustumCulled = false;
    scene.add(boulders);
  };

  /* ---------------- debris ---------------- */
  const debris = createDebris({
    camera,
    getHeight: terrainHeight,
    count: cfg.debris,
    reduced
  });
  scene.add(debris.mesh);

  /* ---------------- planet system ---------------- */
  const planets = {};       // key -> controller
  const loading = {};       // key -> Promise
  const FALLBACK_COLORS = {
    saturn: 0xd8c49a, jupiter: 0xc9a67c, mars: 0xb5563a,
    earth: 0x3b6fb5, venus: 0xd9c48a, mercury: 0x8d8b88
  };

  let framing = { scale: 1, yOff: 0, x: null };

  const applyFraming = (ctrl) => {
    ctrl.group.scale.setScalar(framing.scale);
    ctrl.group.position.set(
      framing.x == null ? ctrl.basePos.x : framing.x,
      ctrl.basePos.y + framing.yOff,
      ctrl.basePos.z
    );
  };

  const makeFallback = (key) => {
    const meta = PLANET_META[key];
    const group = new THREE.Group();
    group.position.set(meta.position[0], meta.position[1], meta.position[2]);
    group.rotation.z = THREE.MathUtils.degToRad(meta.tilt);
    const spin = new THREE.Group();
    group.add(spin);
    const mat = new THREE.MeshStandardMaterial({ color: FALLBACK_COLORS[key] || 0x999999, roughness: 0.95, metalness: 0 });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(meta.radius, 48, 32), mat);
    spin.add(mesh);
    group.visible = false;
    return {
      key, meta, group, spin, basePos: new THREE.Vector3(meta.position[0], meta.position[1], meta.position[2]),
      update(dt) { spin.rotation.y += meta.spin * dt; },
      setDim() {},
      dispose() { mesh.geometry.dispose(); mat.dispose(); }
    };
  };

  const placeholders = new Set();

  // A lightweight tinted sphere stands in while a planet's textures are still in
  // flight, so a slow network never holds the scene at maximum shadow or shows an
  // empty sky. The real planet replaces it the moment it lands (see ensurePlanet).
  const installPlaceholder = (key) => {
    if (planets[key]) return planets[key];
    const fb = makeFallback(key);
    planets[key] = fb;
    placeholders.add(key);
    scene.add(fb.group);
    applyFraming(fb);
    fb.setDim(dim);
    return fb;
  };

  const ensurePlanet = (key) => {
    if (planets[key] && !placeholders.has(key)) return Promise.resolve(planets[key]);
    if (loading[key]) return loading[key];
    loading[key] = loadPlanet(key, { loader, tier, sunDir: SUN_DIR, maxAniso })
      .catch((err) => {
        console.warn('Planet fallback for', key, err);
        return makeFallback(key);
      })
      .then((ctrl) => {
        const prev = planets[key];
        if (prev && placeholders.has(key)) {
          placeholders.delete(key);
          scene.remove(prev.group);
          try { prev.dispose(); } catch (e) { /* ignore */ }
        }
        planets[key] = ctrl;
        scene.add(ctrl.group);
        applyFraming(ctrl);
        ctrl.setDim(dim);
        if (current === key) showPlanet(key);
        else ctrl.group.visible = false;
        return ctrl;
      });
    return loading[key];
  };

  /* ---------------- state ---------------- */
  let readyDone = false;
  let active = false;
  let current = null;
  let desired = options.initialPlanet || 'saturn';
  let state = 'idle';       // idle | out | in
  let transT = 0;
  let dim = 0;
  let outDur = 0.42;
  let inDur = 0.54;
  let raf = null;
  let last = performance.now();
  let clock = 0;
  let disposed = false;
  let holdT = 0;

  // pointer parallax
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };

  const showPlanet = (key) => {
    for (const k in planets) planets[k].group.visible = (k === key);
    const ctrl = planets[key];
    if (ctrl) {
      applyFraming(ctrl);
      const b = ctrl.meta.bounce;
      bounce.color.setHex(b.color);
      bounce.intensity = b.intensity;
    }
  };

  const emitSwap = (key) => { if (options.onSwap) try { options.onSwap(key); } catch (e) { console.warn(e); } };
  const emitReveal = (key) => { if (options.onReveal) try { options.onReveal(key); } catch (e) { console.warn(e); } };
  const emitDim = (v) => { if (options.onDim) try { options.onDim(v); } catch (e) { /* ignore */ } };

  const ease = (t) => t * t * (3 - 2 * t);

  const finishTransitionImmediately = (key) => {
    if (!planets[key]) { ensurePlanet(key); installPlaceholder(key); }
    const ctrl = planets[key];
    if (!ctrl) return;
    current = key;
    state = 'idle';
    transT = 0;
    holdT = 0;
    dim = 0;
    emitDim(0);
    showPlanet(key);
    emitSwap(key);
    emitReveal(key);
  };

  const transitionTo = (key, opts = {}) => {
    if (!PLANET_META[key]) return;
    desired = key;
    if (!readyDone) return;
    ensurePlanet(key);

    if (opts.immediate || reduced) {
      finishTransitionImmediately(key);
      return;
    }
    if (current === key && state === 'idle') return;

    if (state === 'idle') {
      state = 'out';
      transT = 0;
      holdT = 0;
    } else if (state === 'in') {
      // redirect: close the shadow again from the current dim level
      state = 'out';
      transT = Math.max(0, Math.min(1, 1 - dim));
      holdT = 0;
    }
    // if already 'out', the latest `desired` will be used at the swap point
  };

  /* ---------------- layout ---------------- */
  const layout = () => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    const portrait = aspect < 0.82;
    const tablet = aspect < 1.25;

    camera.aspect = aspect;
    camera.fov = portrait ? 58 : tablet ? 47 : 42;
    camera.updateProjectionMatrix();

    const baseY = terrainHeight(0, 8.6) + (portrait ? 1.85 : 1.62);
    camBase.set(0, baseY, 8.6);
    camLook.set(0, portrait ? 7.2 : 5.2, -40);
    camera.position.copy(camBase);
    camera.lookAt(camLook);

    framing = {
      scale: portrait ? 0.64 : tablet ? 0.86 : 1.0,
      yOff: portrait ? 4.6 : tablet ? 1.0 : 0,
      x: portrait ? 0.6 : tablet ? 3.4 : null
    };
    for (const k in planets) applyFraming(planets[k]);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.dpr));
    renderer.setSize(w, h, false);
  };

  /* ---------------- quality ---------------- */
  const applyQuality = (nextTier, opts = {}) => {
    if (!QUALITY[nextTier]) return;
    const rebuild = opts.rebuild !== false;
    tier = nextTier;
    cfg = QUALITY[tier];

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.dpr));
    renderer.setSize(window.innerWidth, window.innerHeight, false);

    // shadows
    renderer.shadowMap.enabled = cfg.shadows;
    sun.castShadow = cfg.shadows;
    if (cfg.shadows) {
      if (sun.shadow.mapSize.x !== cfg.shadowMap) {
        sun.shadow.mapSize.set(cfg.shadowMap, cfg.shadowMap);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
      sun.shadow.needsUpdate = true;
    }
    if (terrain) terrain.castShadow = cfg.shadows;
    if (rocks) rocks.castShadow = cfg.shadows;

    // stars + debris density
    starGeo.setDrawRange(0, cfg.stars);
    debris.setCount(cfg.debris);

    // geometry detail only on explicit/manual change
    if (rebuild) {
      buildTerrain(cfg);
      buildRocks(cfg);
    }
  };

  /* ---------------- frame ---------------- */
  let frames = 0, fpsAcc = 0, fps = 60;

  const updateTransition = (dt) => {
    if (state === 'idle') {
      if (dim !== 0) { dim = 0; emitDim(0); }
      return;
    }
    if (state === 'out') {
      transT += dt / outDur;
      dim = ease(Math.min(1, transT));
      emitDim(dim);
      if (transT >= 1) {
        dim = 1;
        const want = desired;
        if (planets[want]) {
          current = want;
          showPlanet(want);
          state = 'in';
          transT = 0;
          holdT = 0;
          emitSwap(want);
        } else {
          ensurePlanet(want);   // hold at maximum shadow while the textures arrive
          holdT += dt;
          // never stay dark indefinitely on a slow link: reveal a placeholder
          if (holdT >= 0.85) {
            installPlaceholder(want);
            current = want;
            showPlanet(want);
            state = 'in';
            transT = 0;
            holdT = 0;
            emitSwap(want);
          }
        }
      }
    } else if (state === 'in') {
      transT += dt / inDur;
      const k = Math.min(1, transT);
      dim = 1 - ease(k);
      emitDim(dim);
      if (k >= 1) {
        dim = 0;
        emitDim(0);
        state = 'idle';
        emitReveal(current);
        if (desired !== current) {
          state = 'out';
          transT = 0;
        }
      }
    }
  };

  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const rawDt = Math.max(0.0005, (now - last) / 1000);
    const dt = Math.min(0.1, rawDt);
    last = now;
    if (!active || document.hidden || disposed) return;

    clock += dt;

    updateTransition(dt);

    // planet rotation always advances — never reset by UI
    for (const k in planets) {
      planets[k].update(dt);
      planets[k].setDim(dim);
    }

    // dim the environment coherently with the shadow-lapse overlay
    sun.intensity = BASE_SUN * (1 - dim * 0.985);
    hemi.intensity = BASE_HEMI * (1 - dim * 0.88);
    const bMeta = current && planets[current] ? planets[current].meta.bounce : null;
    bounce.intensity = (bMeta ? bMeta.intensity : 0.25) * (1 - dim);
    starMat.opacity = 0.82 * (1 - dim * 0.6);
    renderer.toneMappingExposure = 1.0 - dim * 0.32;

    // subtle pointer parallax + breathing
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 3.2);
    ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 3.2);
    const swayX = ptr.x * (camera.aspect < 0.82 ? 0.08 : 0.2);
    const swayY = ptr.y * 0.08 + Math.sin(clock * 0.22) * 0.035;
    camera.position.set(camBase.x + swayX, camBase.y + swayY, camBase.z);
    camera.lookAt(camLook.x + ptr.x * 0.45, camLook.y + ptr.y * 0.18, camLook.z);

    debris.update(dt);

    renderer.render(scene, camera);

    frames++;
    fpsAcc += rawDt;
    if (fpsAcc >= 0.5) {
      fps = frames / fpsAcc;
      frames = 0;
      fpsAcc = 0;
    }
  };

  /* ---------------- events ---------------- */
  const onResize = () => { layout(); };
  const onPointer = (e) => {
    if (e.pointerType === 'touch') return;
    ptr.tx = (e.clientX / window.innerWidth) * 2 - 1;
    ptr.ty = -(e.clientY / window.innerHeight) * 2 + 1;
  };
  const onVisibility = () => { last = performance.now(); };

  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('pointermove', onPointer, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  // WebGL context loss → let the app fall back gracefully
  let contextLost = false;
  const onContextLost = (e) => {
    e.preventDefault();
    contextLost = true;
    if (options.onContextLost) options.onContextLost();
  };
  const onContextRestored = () => {
    contextLost = false;
    if (options.onContextRestored) options.onContextRestored();
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  /* ---------------- boot ---------------- */
  layout();
  raf = requestAnimationFrame(frame);

  const ready = (async () => {
    // stage 1: terrain geometry + rocks are CPU-side and instant
    buildTerrain(cfg);
    buildRocks(cfg);
    // stage 2: the first planet leads, but slow texture delivery must not hold the
    // whole scene hostage — after a short grace period a placeholder takes the stage
    // and the real planet swaps in as soon as it is ready.
    const first = ensurePlanet(desired);
    await Promise.race([first, new Promise((res) => setTimeout(res, 900))]);
    if (disposed) return;
    if (!planets[desired]) installPlaceholder(desired);
    readyDone = true;
    current = desired;
    showPlanet(current);
    dim = 0;
    state = 'idle';
    emitSwap(current);

    // stage 3: everything else, quietly in the background
    const rest = Object.keys(PLANET_META).filter((k) => k !== current);
    let i = 0;
    const next = () => {
      if (disposed || i >= rest.length) return;
      const key = rest[i++];
      if (!planets[key]) ensurePlanet(key).then(() => setTimeout(next, 120));
      else next();
    };
    setTimeout(next, 700);
  })();

  /* ---------------- public controller ---------------- */
  return {
    ready,
    transitionTo,
    setInitialPlanet(key) {
      if (PLANET_META[key]) {
        desired = key;
        if (readyDone) transitionTo(key, { immediate: true });
      }
    },
    setActive(on) {
      active = !!on;
      debris.setActive(active && !reduced);
      if (active) last = performance.now();
    },
    setQuality(nextTier, opts) { applyQuality(nextTier, opts); },
    setReduced(on) { /* reduced motion is fixed at init; transitions respect it */ },
    get current() { return current; },
    get debris() { return debris; },
    get transitioning() { return state !== 'idle'; },
    get dim() { return dim; },
    get fps() { return fps; },
    getTier() { return tier; },
    getMetrics() {
      const info = renderer.info;
      return {
        fps: Math.round(fps),
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        dpr: renderer.getPixelRatio()
      };
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      debris.dispose();
      for (const k in planets) {
        scene.remove(planets[k].group);
        planets[k].dispose();
      }
      if (terrain) { terrain.geometry.dispose(); }
      terrainMat.dispose();
      rockGeo.dispose(); rockMat.dispose(); boulderMat.dispose();
      starGeo.dispose(); starMat.dispose();
      renderer.dispose();
    }
  };
}
