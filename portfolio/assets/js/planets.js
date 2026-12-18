/* ==========================================================================
   PLANETARY SYSTEM
   Six worlds rendered as real 3D bodies with axial tilt, correct rotation
   sense, lit hemispheres and planet-specific materials.

   Convention: +Y is ecliptic north. Each planet sits in a "tiltGroup" whose
   local Y axis is its rotational axis (tilted about Z by the axial tilt).
   Spin is always applied as a positive rotation about local +Y (prograde
   about the body's own north pole). Because Venus's axis is tilted 177.4°
   — i.e. its north pole points almost straight down — that same positive
   local spin reads as retrograde from outside, without double-reversing it.
   ========================================================================== */

import * as THREE from '../vendor/three.module.min.js';

export const PLANET_ORDER = ['saturn', 'jupiter', 'mars', 'earth', 'venus', 'mercury'];

/* Axial tilt (deg), cinematic spin rate (rad/s, positive = about own north),
   placement and lighting character. Sizes/positions are composed for the
   cinematic framing, not for astronomical scale. */
export const PLANET_META = {
  saturn: {
    label: 'Saturn',
    radius: 9.2,
    position: [12.6, 10.8, -50],
    tilt: 26.7,
    spin: 0.030,
    roughness: 0.92,
    ring: { inner: 1.22, outer: 2.06, color: 0xd9c8a6, tiltFix: 0 },
    atmo: { color: 0xffe6bf, strength: 0.32, power: 3.4 },
    bounce: { color: 0xffe2b0, intensity: 0.34 },
    tint: 0xffffff
  },
  jupiter: {
    label: 'Jupiter',
    radius: 10.2,
    position: [12.6, 10.9, -50],
    tilt: 3.1,
    spin: 0.046,
    roughness: 0.95,
    atmo: { color: 0xffd8b0, strength: 0.28, power: 3.6 },
    bounce: { color: 0xffd2a4, intensity: 0.30 },
    tint: 0xffffff
  },
  mars: {
    label: 'Mars',
    radius: 9.0,
    position: [12.4, 10.6, -50],
    tilt: 25.2,
    spin: 0.040,
    roughness: 0.98,
    bump: 'marsbump1k.jpg',
    bumpScale: 0.055,
    atmo: { color: 0xffb08a, strength: 0.24, power: 3.8 },
    bounce: { color: 0xff9a70, intensity: 0.28 },
    tint: 0xffffff
  },
  earth: {
    label: 'Earth',
    radius: 9.8,
    position: [12.6, 10.6, -50],
    tilt: 23.4,
    spin: 0.050,
    roughness: 1.0,
    atmo: { color: 0x6ea8ff, strength: 0.95, power: 3.0 },
    bounce: { color: 0x9cc4ff, intensity: 0.28 },
    tint: 0xffffff
  },
  venus: {
    label: 'Venus',
    radius: 9.6,
    position: [11.6, 11.2, -50],
    tilt: 177.4,      // flipped pole: prograde local spin reads retrograde outside
    spin: 0.032,
    roughness: 1.0,
    atmo: { color: 0xffe9b8, strength: 0.55, power: 3.0 },
    bounce: { color: 0xffe4ac, intensity: 0.34 },
    tint: 0xffffff
  },
  mercury: {
    label: 'Mercury',
    radius: 8.6,
    position: [12.0, 10.8, -50],
    tilt: 0.03,
    spin: 0.028,
    roughness: 1.0,
    bump: 'mercurybump.jpg',
    bumpScale: 0.06,
    atmo: { color: 0xcfd6e0, strength: 0.10, power: 4.0 },
    bounce: { color: 0xcfd6e0, intensity: 0.20 },
    tint: 0xffffff
  }
};

const TEX_BASE = 'assets/tex/';

function mapFile(key, tier) {
  const small = tier === 'low';
  if (key === 'earth') return small ? 'earth_1k.jpg' : 'earth_atmos_2048.jpg';
  return `${key}_${small ? '1k' : '2k'}.jpg`;
}

/* --------------------------------------------------------------------------
   Atmosphere rim shell — a fresnel glow that only appears on the lit limb.
   -------------------------------------------------------------------------- */
function makeAtmosphere(radius, color, strength, power, sunDir) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      glowColor: { value: new THREE.Color(color) },
      sunDir: { value: sunDir.clone() },
      uStrength: { value: strength },
      uPower: { value: power }
    },
    vertexShader: /* glsl */`
      varying vec3 vN;
      varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 glowColor;
      uniform vec3 sunDir;
      uniform float uStrength;
      uniform float uPower;
      varying vec3 vN;
      varying vec3 vW;
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vW);
        float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), uPower);
        float lit = smoothstep(-0.35, 0.45, dot(N, normalize(sunDir)));
        gl_FragColor = vec4(glowColor * rim * lit * uStrength, rim * lit * uStrength);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.018, 64, 44), mat);
  mesh.renderOrder = 3;
  return mesh;
}

/* --------------------------------------------------------------------------
   Saturn's rings — geometrically integrated into the equatorial plane.
   -------------------------------------------------------------------------- */
function buildRings(meta, ringTexture, tier) {
  const R = meta.radius;
  const inner = R * meta.ring.inner;
  const outer = R * meta.ring.outer;
  const seg = tier === 'low' ? 96 : 180;
  const geo = new THREE.RingGeometry(inner, outer, seg, 4);

  // Remap UVs: u runs radially from inner to outer edge, v is constant.
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.sqrt(x * x + y * y);
    uv.setXY(i, THREE.MathUtils.clamp((r - inner) / (outer - inner), 0, 1), 0.5);
  }
  uv.needsUpdate = true;

  ringTexture.colorSpace = THREE.SRGBColorSpace;
  ringTexture.anisotropy = 8;

  const mat = new THREE.MeshStandardMaterial({
    map: ringTexture,
    color: meta.ring.color,
    roughness: 1.0,
    metalness: 0.0,
    side: THREE.DoubleSide,
    transparent: true,
    alphaTest: 0.015,
    depthWrite: false,
    emissive: 0x1a150c,
    emissiveIntensity: 0.35
  });

  const ring = new THREE.Mesh(geo, mat);
  ring.rotation.x = -Math.PI / 2;       // lie in the equatorial (XZ) plane
  ring.castShadow = true;
  ring.receiveShadow = true;
  ring.renderOrder = 2;

  // Pivot rotates around the planet's local Y so the ring plane never tilts.
  const pivot = new THREE.Group();
  pivot.add(ring);
  return { pivot, ring, mat };
}

/* --------------------------------------------------------------------------
   Load one planet. Resolves to a controller object; rejects only if the
   primary map cannot be loaded (caller then uses a tinted fallback sphere).
   -------------------------------------------------------------------------- */
export async function loadPlanet(key, { loader, tier, sunDir, maxAniso = 4 }) {
  const meta = PLANET_META[key];
  const R = meta.radius;
  const low = tier === 'low';

  const texOpts = (srgb) => (t) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = Math.min(maxAniso, low ? 2 : 8);
    return t;
  };

  // --- primary map -------------------------------------------------------
  const map = await loader.loadAsync(TEX_BASE + mapFile(key, tier));
  texOpts(true)(map);
  map.wrapS = THREE.RepeatWrapping;

  const jobs = [];

  // --- structure ---------------------------------------------------------
  const group = new THREE.Group();
  group.position.set(meta.position[0], meta.position[1], meta.position[2]);
  group.rotation.z = THREE.MathUtils.degToRad(meta.tilt);
  group.visible = false;

  const spin = new THREE.Group();
  group.add(spin);

  const segs = low ? [64, 44] : tier === 'medium' ? [96, 64] : [128, 84];
  const sphereGeo = new THREE.SphereGeometry(R, segs[0], segs[1]);

  const surfaceMat = new THREE.MeshStandardMaterial({
    map,
    color: meta.tint,
    roughness: meta.roughness,
    metalness: 0.0
  });

  // Bump map for the rocky bodies
  if (meta.bump) {
    jobs.push(
      loader.loadAsync(TEX_BASE + meta.bump).then((bt) => {
        texOpts(false)(bt);
        surfaceMat.bumpMap = bt;
        surfaceMat.bumpScale = meta.bumpScale;
        surfaceMat.needsUpdate = true;
      }).catch(() => {})
    );
  }

  const surface = new THREE.Mesh(sphereGeo, surfaceMat);
  surface.castShadow = key === 'saturn';
  surface.receiveShadow = key === 'saturn';
  spin.add(surface);

  let clouds = null;
  let night = null;
  let nightMat = null;

  // --- Earth: oceans, clouds, city lights --------------------------------
  if (key === 'earth') {
    surfaceMat.roughness = 1.0;
    surfaceMat.metalness = 0.0;

    jobs.push(
      loader.loadAsync(TEX_BASE + 'earth_rough.jpg').then((rt) => {
        texOpts(false)(rt);
        surfaceMat.roughnessMap = rt;
        surfaceMat.needsUpdate = true;
      }).catch(() => {})
    );

    if (!low) {
      jobs.push(
        loader.loadAsync(TEX_BASE + 'earth_normal_2048.jpg').then((nt) => {
          texOpts(false)(nt);
          surfaceMat.normalMap = nt;
          surfaceMat.normalScale = new THREE.Vector2(0.85, 0.85);
          surfaceMat.needsUpdate = true;
        }).catch(() => {})
      );
    }

    // Cloud shell — a separate rotating layer, lit by the same sun.
    jobs.push(
      loader.loadAsync(TEX_BASE + (low ? 'earth_clouds_1k.jpg' : 'earth_clouds.jpg')).then((ct) => {
        texOpts(false)(ct);
        ct.wrapS = THREE.RepeatWrapping;
        const cmat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          alphaMap: ct,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          roughness: 1.0,
          metalness: 0.0
        });
        clouds = new THREE.Mesh(new THREE.SphereGeometry(R * 1.012, segs[0], segs[1]), cmat);
        clouds.renderOrder = 1;
        spin.add(clouds);
      }).catch(() => {})
    );

    // Night-side city lights — additive shell masked to the dark hemisphere.
    if (!low) {
      jobs.push(
        loader.loadAsync(TEX_BASE + 'earth_lights_2048.png').then((lt) => {
          texOpts(true)(lt);
          nightMat = new THREE.ShaderMaterial({
            uniforms: {
              lightsMap: { value: lt },
              sunDir: { value: sunDir.clone() },
              uIntensity: { value: 1.35 }
            },
            vertexShader: /* glsl */`
              varying vec2 vUv;
              varying vec3 vN;
              void main() {
                vUv = uv;
                vN = normalize(mat3(modelMatrix) * normal);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              }
            `,
            fragmentShader: /* glsl */`
              uniform sampler2D lightsMap;
              uniform vec3 sunDir;
              uniform float uIntensity;
              varying vec2 vUv;
              varying vec3 vN;
              void main() {
                float night = smoothstep(0.16, -0.22, dot(normalize(vN), normalize(sunDir)));
                vec3 c = texture2D(lightsMap, vUv).rgb;
                // warm the lights slightly and gate to the night side
                c *= vec3(1.0, 0.86, 0.62);
                gl_FragColor = vec4(c * night * uIntensity, 1.0);
              }
            `,
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false
          });
          night = new THREE.Mesh(new THREE.SphereGeometry(R * 1.003, segs[0], segs[1]), nightMat);
          night.renderOrder = 2;
          spin.add(night);
        }).catch(() => {})
      );
    }
  }

  // --- atmosphere --------------------------------------------------------
  let atmo = null;
  if (meta.atmo && !low) {
    atmo = makeAtmosphere(R, meta.atmo.color, meta.atmo.strength, meta.atmo.power, sunDir);
    group.add(atmo);
  }

  // --- rings -------------------------------------------------------------
  let rings = null;
  if (meta.ring) {
    jobs.push(
      loader.loadAsync(TEX_BASE + 'saturn_rings.png').then((rt) => {
        rings = buildRings(meta, rt, tier);
        group.add(rings.pivot);
      }).catch(() => {})
    );
  }

  await Promise.all(jobs);

  // Rotation accumulates forever — UI updates never reset it.
  // Deterministic opening orientation for bodies with a signature feature:
  // Jupiter's Great Red Spot and Earth's Africa/Europe face the camera on arrival.
  // The angle only sets the starting phase — rotation still accumulates forever.
  const START_ANGLE = { jupiter: -0.15, earth: -1.97 };
  let spinAngle = START_ANGLE[key] !== undefined ? START_ANGLE[key] : Math.random() * Math.PI * 2;
  let cloudDrift = 0;
  let ringDrift = 0;

  const controller = {
    key,
    meta,
    group,
    spin,
    atmo,
    nightMat,
    ringMat: rings ? rings.mat : null,
    basePos: new THREE.Vector3(meta.position[0], meta.position[1], meta.position[2]),
    update(dt) {
      spinAngle += meta.spin * dt;
      spin.rotation.y = spinAngle;
      if (clouds) {
        cloudDrift += 0.007 * dt;
        clouds.rotation.y = cloudDrift;
      }
      if (rings) {
        ringDrift += 0.004 * dt;
        rings.pivot.rotation.y = ringDrift;
      }
    },
    setDim(dim) {
      const k = 1 - dim;
      if (nightMat) nightMat.uniforms.uIntensity.value = 1.35 * (0.25 + 0.75 * k);
      if (atmo) atmo.material.uniforms.uStrength.value = meta.atmo.strength * (0.2 + 0.8 * k);
    },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            for (const k in m) {
              const v = m[k];
              if (v && v.isTexture) v.dispose();
            }
            m.dispose();
          });
        }
      });
    }
  };

  return controller;
}
