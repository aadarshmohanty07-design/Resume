/* ==========================================================================
   THE INSIGNIA — real-time 3D artifact
   A dark-chrome core held inside three gyroscopic rings.
   One individual, multiple dimensions.

   - levitation + slow axial rotation
   - cursor-driven spin with inertia
   - scroll-driven upward toss, tumble, scale and shadow decay
   - dynamic shadow cast onto the environment
   ========================================================================== */

import * as THREE from '../vendor/three.module.min.js';

const TAU = Math.PI * 2;

/* ---------- procedural studio environment (softboxes for chrome) ---------- */
function buildEnvTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');

  // deep base — everything reads against near-black
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.00, '#0a0a0a');
  grad.addColorStop(0.40, '#1a1a1a');
  grad.addColorStop(0.50, '#2e2e2e');
  grad.addColorStop(0.60, '#101010');
  grad.addColorStop(1.00, '#020202');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // softboxes — these are what make metal look like metal
  const softbox = (x, y, w, h, a, blur) => {
    ctx.save();
    ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  };

  softbox(120, 60, 260, 190, 1.0, 12);    // large key softbox, upper left
  softbox(690, 130, 120, 260, 0.7, 16);   // narrow strip, right
  softbox(430, 10, 220, 70, 0.35, 40);     // top wash
  softbox(60, 380, 320, 60, 0.16, 40);     // low bounce
  softbox(820, 350, 140, 90, 0.22, 36);    // low kicker
  // thin studio strips — these streak down the facets
  softbox(330, 0, 26, 512, 0.55, 12);
  softbox(560, 0, 14, 512, 0.35, 10);
  softbox(880, 0, 40, 512, 0.28, 18);

  // broad horizon wash — gives the facets something to catch
  const hz = ctx.createLinearGradient(0, 180, 0, 340);
  hz.addColorStop(0, 'rgba(255,255,255,0)');
  hz.addColorStop(0.5, 'rgba(255,255,255,0.11)');
  hz.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hz;
  ctx.fillRect(0, 180, 1024, 160);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---------- soft ground glow ---------- */
function buildGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0.0, 'rgba(210,210,210,0.30)');
  g.addColorStop(0.35, 'rgba(150,150,150,0.12)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---------- quality tier ---------- */
function getTier() {
  const w = window.innerWidth;
  const mem = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 8;
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  if (w < 760 || mem <= 4 || cores <= 4 || coarse) return 'low';
  if (w < 1200) return 'mid';
  return 'high';
}

export function initInsignia(canvas, heroEl) {
  if (!canvas) return { destroy() {} };

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
  } catch (err) {
    // No WebGL — the page is still complete without it.
    return { destroy() {} };
  }

  const tier = getTier();
  const dprCap = tier === 'low' ? 1.5 : 1.8;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setClearColor(0x000000, 0);

  const shadowsOn = tier !== 'low' || window.innerWidth >= 480;
  if (shadowsOn) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0, 8.4);

  /* ---------- environment ---------- */
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envSrc = buildEnvTexture();
  const envRT = pmrem.fromEquirectangular(envSrc);
  scene.environment = envRT.texture;
  envSrc.dispose();
  pmrem.dispose();

  /* ---------- lights ---------- */
  const key = new THREE.DirectionalLight(0xffffff, 4.6);
  key.position.set(4.5, 6.5, 3.5);
  if (shadowsOn) {
    key.castShadow = true;
    key.shadow.mapSize.set(tier === 'low' ? 512 : 1024, tier === 'low' ? 512 : 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 22;
    key.shadow.camera.left = -3.2;
    key.shadow.camera.right = 3.2;
    key.shadow.camera.top = 3.2;
    key.shadow.camera.bottom = -3.2;
    key.shadow.bias = -0.0015;
    key.shadow.radius = 3;
  }
  scene.add(key);

  const rim = new THREE.DirectionalLight(0xe8eeff, 2.2);
  rim.position.set(-5.5, 1.5, -4.5);
  scene.add(rim);

  const under = new THREE.DirectionalLight(0xffffff, 0.5);
  under.position.set(0, -4, 1.5);
  scene.add(under);

  // back rim — separates the silhouette from the black field
  const backRim = new THREE.DirectionalLight(0xffffff, 6.0);
  backRim.position.set(-2.5, 3.4, -6.5);
  scene.add(backRim);

  // hot glint that travels across the facets
  const glint = new THREE.PointLight(0xffffff, 26, 16, 2);
  glint.position.set(2.2, 2.6, 3.2);
  scene.add(glint);

  scene.add(new THREE.AmbientLight(0xffffff, 0.18));

  /* ---------- materials ---------- */
  // obsidian core: near-black body, mirror finish — the softboxes do the work
  const coreMat = new THREE.MeshPhysicalMaterial({
    color: 0x8e8e8e,
    metalness: 1,
    roughness: 0.075,
    envMapIntensity: 2.3,
    flatShading: true,
    clearcoat: 1,
    clearcoatRoughness: 0.05
  });

  const ringMat = new THREE.MeshPhysicalMaterial({
    color: 0xc8c8c8,
    metalness: 1,
    roughness: 0.2,
    envMapIntensity: 1.5
  });

  /* ---------- the object ---------- */
  const group = new THREE.Group();
  const spinner = new THREE.Group();      // cursor-driven Y rotation
  group.add(spinner);
  scene.add(group);

  // faceted spindle core
  const coreGeo = new THREE.OctahedronGeometry(0.68, 0);
  coreGeo.scale(0.70, 1.42, 0.70);
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.castShadow = true;
  core.receiveShadow = true;
  spinner.add(core);

  // three gyroscopic rings — the dimensions
  const ringSpecs = [
    { r: 1.04, tube: 0.0135, seg: tier === 'low' ? 96 : 200, rot: [Math.PI / 2, 0, 0], speed: 0.14 },
    { r: 1.21, tube: 0.0115, seg: tier === 'low' ? 96 : 200, rot: [0, 0, Math.PI / 2], speed: -0.1 },
    { r: 1.38, tube: 0.0095, seg: tier === 'low' ? 88 : 180, rot: [0.92, 0.4, 0.55], speed: 0.07 }
  ];

  const rings = ringSpecs.map((s) => {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(s.r, s.tube, tier === 'low' ? 12 : 20, s.seg),
      ringMat
    );
    mesh.rotation.set(s.rot[0], s.rot[1], s.rot[2]);
    mesh.castShadow = true;
    mesh.userData.speed = s.speed;
    spinner.add(mesh);
    return mesh;
  });

  // (no orbiting debris — the rings carry the composition)

  /* ---------- ground: glow + shadow catcher ---------- */
  const floorY = -1.52;

  const glowMat = new THREE.MeshBasicMaterial({
    map: buildGlowTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.9
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = floorY - 0.02;
  scene.add(glow);

  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.62 });
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = floorY;
  shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);

  /* ---------- state ---------- */
  const BASE_Y = 0.62;        // resting height of the artifact
  const BASE_SCALE = 0.86;     // keeps clear of the headline below
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false };
  let spinVel = 0;
  let scrollP = 0;
  let scrollTarget = 0;
  let clock = 0;
  let raf = null;
  let running = false;

  /* ---------- sizing ---------- */
  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    camera.aspect = w / h;
    // keep the artifact framed on narrow screens
    camera.fov = w < 760 ? 42 : 34;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };

  /* ---------- scroll mapping ---------- */
  const readScroll = () => {
    const vh = window.innerHeight || 1;
    const y = window.scrollY || window.pageYOffset || 0;
    scrollTarget = Math.min(1.35, Math.max(0, y / (vh * 0.92)));
  };

  /* ---------- frame ---------- */
  let last = performance.now();

  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;

    // smooth scroll follow
    scrollP += (scrollTarget - scrollP) * Math.min(1, dt * 7);
    const p = scrollP;
    const toss = p * p;               // accelerates as it leaves
    const lift = Math.pow(p, 0.72);   // early upward drift

    // pointer easing
    pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 6);
    pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 6);

    // inertia
    spinVel *= Math.pow(0.945, dt * 60);

    // base rotation + cursor impulse
    spinner.rotation.y += spinVel * dt * 60 + dt * 0.16;

    // levitation
    const lev = Math.sin(clock * 0.82) * 0.075;
    const drift = Math.sin(clock * 0.37) * 0.03;

    group.position.y = BASE_Y + lev + lift * 7.6;
    group.position.x = drift + pointer.x * 0.12;

    // tumble on exit
    group.rotation.x = Math.sin(clock * 0.26) * 0.05 + pointer.y * 0.16 + toss * 1.9;
    group.rotation.z = Math.sin(clock * 0.19) * 0.035 + pointer.x * 0.1 + toss * 0.75;
    group.rotation.y = pointer.x * 0.12;

    // scale
    const s = BASE_SCALE * (1 - toss * 0.2);
    group.scale.setScalar(s);

    // rings turn on their own axes
    for (const r of rings) {
      r.rotation.z += r.userData.speed * dt;
      r.rotation.x += r.userData.speed * dt * 0.35;
    }

    // shadow + glow decay with height
    const height = Math.max(0, group.position.y - floorY);
    shadowMat.opacity = Math.max(0, 0.62 - height * 0.16) * (1 - Math.min(1, toss * 1.1));
    glowMat.opacity = Math.max(0, 0.9 - height * 0.22) * (1 - Math.min(1, toss * 1.2));
    glow.scale.setScalar(1 + height * 0.35);

    // camera pulls back as the object leaves
    camera.position.z = 8.4 + toss * 2.4;
    camera.position.y = toss * 0.5;
    camera.lookAt(0, BASE_Y + lift * 1.4, 0);

    renderer.render(scene, camera);
  };

  /* ---------- static render (reduced motion / paused) ---------- */
  const renderOnce = () => {
    scrollP = scrollTarget;
    const p = scrollP;
    const lift = Math.pow(p, 0.72);
    group.position.y = BASE_Y + lift * 7.6;
    group.rotation.x = p * p * 1.9;
    group.rotation.z = p * p * 0.75;
    group.scale.setScalar(BASE_SCALE * (1 - p * p * 0.2));
    camera.position.z = 8.4 + p * p * 2.4;
    camera.lookAt(0, BASE_Y, 0);
    renderer.render(scene, camera);
  };

  const start = () => {
    if (running || reduceMotion) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  const stop = () => {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  };

  /* ---------- events ---------- */
  let lastPointerX = null;

  const onPointerMove = (e) => {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    pointer.tx = (e.clientX / w) * 2 - 1;
    pointer.ty = (e.clientY / h) * 2 - 1;

    if (lastPointerX !== null && !reduceMotion) {
      const dx = (e.clientX - lastPointerX) / w;
      // impulse scaled by horizontal travel — flick the object
      spinVel += dx * 2.6;
      spinVel = Math.max(-4.5, Math.min(4.5, spinVel));
    }
    lastPointerX = e.clientX;
  };

  const onScroll = () => {
    readScroll();
    if (!running && !reduceMotion) start();
  };

  const onResize = () => {
    resize();
    readScroll();
    if (reduceMotion) renderOnce();
  };

  const onVisibility = () => {
    if (document.hidden) stop();
    else if (heroVisible) start();
  };

  /* ---------- visibility gating ---------- */
  let heroVisible = true;
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        heroVisible = entry.isIntersecting;
        if (heroVisible) start();
        else stop();
      });
    },
    { threshold: 0 }
  );
  if (heroEl) io.observe(heroEl);

  /* ---------- boot ---------- */
  resize();
  readScroll();

  if (reduceMotion) {
    renderOnce();
    canvas.classList.add('is-ready');
  } else {
    // first frame, then fade in
    renderer.render(scene, camera);
    requestAnimationFrame(() => {
      canvas.classList.add('is-ready');
      start();
    });
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);

  /* ---------- teardown ---------- */
  return {
    destroy() {
      stop();
      io.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      if (envRT && envRT.texture) envRT.texture.dispose();
      renderer.dispose();
    }
  };
}
