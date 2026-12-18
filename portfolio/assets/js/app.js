/* ==========================================================================
   AADARSH MOHANTY — PORTFOLIO 2026 / PROJECT LUNAR
   Interface orchestration:
     - existing prism hero (insignia.js, untouched)
     - persistent lunar scene + planetary chapters (lunar.js)
     - chapter / navigation controller + shadow-lapse coordination
     - cursor construction activation (builder.js)
     - quality controller (quality.js)
   ========================================================================== */

import { initInsignia } from './insignia.js';
import { initLunar } from './lunar.js?v=lunar3';
import { createBuilder } from './builder.js';
import { createQuality, detectAutoTier } from './quality.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* chapter → planet mapping (Page 0 keeps the prism) */
const CHAPTERS = [
  { id: 'origin',   planet: null,      label: 'Origin' },
  { id: 'profile',  planet: 'saturn',  label: 'Profile' },
  { id: 'systems',  planet: 'jupiter', label: 'Systems' },
  { id: 'ventures', planet: 'mars',    label: 'Ventures' },
  { id: 'creative', planet: 'earth',   label: 'Creative' },
  { id: 'human',    planet: 'venus',   label: 'Human' },
  { id: 'contact',  planet: 'mercury', label: 'Contact' }
];
const PLANET_OF = Object.fromEntries(CHAPTERS.map((c) => [c.id, c.planet]));
const IDS = CHAPTERS.map((c) => c.id);

const state = {
  lunar: null,
  lunarReady: false,
  lunarActive: false,
  quality: null,
  builder: null,
  activeId: null,
  desiredPlanet: null,
  pendingBuild: null,
  pendingTimer: null,      // fallback so content never waits indefinitely on a slow planet load
  programmatic: null,      // { id, until }
  commitTimer: null,
  lastPlanetSwap: null
};

/* ---------------------------------------------------------------
   3D prism — existing hero experience, preserved as-is
   --------------------------------------------------------------- */
function bootInsignia() {
  const canvas = document.getElementById('stage');
  const hero = document.getElementById('origin');
  if (!canvas) return;
  try {
    initInsignia(canvas, hero);
  } catch (err) {
    canvas.style.display = 'none';
    console.warn('Insignia unavailable:', err);
  }
}

/* ---------------------------------------------------------------
   Fallback planet image (no WebGL / context lost)
   --------------------------------------------------------------- */
function setFallbackPlanet(key) {
  const img = document.getElementById('lfPlanet');
  if (img && key) {
    img.src = `assets/img/planets/${key}.png`;
    img.alt = '';
  }
}

function enableFallback(reason) {
  document.body.classList.add('no-webgl');
  setFallbackPlanet(state.desiredPlanet || 'saturn');
  console.warn('Lunar WebGL fallback:', reason || 'unavailable');
}

/* ---------------------------------------------------------------
   Lunar scene + quality
   --------------------------------------------------------------- */
function bootLunar(initialPlanet) {
  const canvas = document.getElementById('lunar');
  const quality = createQuality({
    onChange: (tier, opts) => {
      if (state.lunar) state.lunar.setQuality(tier, { rebuild: opts.rebuild });
    }
  });
  state.quality = quality;

  if (!canvas) { enableFallback('no canvas'); return; }

  let lunar = null;
  try {
    lunar = initLunar(canvas, {
      tier: quality.tier,
      reduced: reduceMotion,
      initialPlanet,
      onSwap: (key) => {
        state.lastPlanetSwap = key;
        setFallbackPlanet(key);
      },
      onReveal: (key) => {
        // content arrival begins as the new planet is revealed
        if (state.pendingBuild) {
          const sec = state.pendingBuild;
          state.pendingBuild = null;
          if (state.pendingTimer) { clearTimeout(state.pendingTimer); state.pendingTimer = null; }
          if (state.builder) state.builder.activate(sec);
        }
      },
      onDim: (d) => {
        const e = document.getElementById('eclipse');
        if (e) e.style.opacity = d.toFixed(3);
      },
      onContextLost: () => enableFallback('context lost'),
      onContextRestored: () => {
        document.body.classList.remove('no-webgl');
        if (state.lunar) state.lunar.setActive(state.lunarActive);
      }
    });
  } catch (err) {
    lunar = null;
  }

  if (!lunar) { enableFallback('init failed'); return; }
  state.lunar = lunar;
  state.desiredPlanet = initialPlanet;
  // render the terrain straight away; the planet layers in when its textures land
  lunar.setActive(state.lunarActive);

  lunar.ready.then(() => {
    state.lunarReady = true;
    // make sure we are showing whatever chapter is active right now
    if (state.desiredPlanet && state.lunar.current !== state.desiredPlanet) {
      lunar.transitionTo(state.desiredPlanet, { immediate: true });
    }
    lunar.setActive(state.lunarActive);
  }).catch((err) => {
    console.warn('Lunar scene failed:', err);
    enableFallback('load failed');
  });

  // frame-rate reporting for the auto quality controller
  setInterval(() => {
    if (!state.lunar || !state.lunarActive || document.hidden) return;
    quality.reportFps(state.lunar.fps);
  }, 1000);
}

/* ---------------------------------------------------------------
   Chapter / navigation controller
   --------------------------------------------------------------- */
function bootChapters() {
  const navLinks = [...document.querySelectorAll('[data-nav]')];
  const progress = document.getElementById('navProgress');
  const sections = IDS.map((id) => document.getElementById(id)).filter(Boolean);

  const getSection = (id) => document.getElementById(id);

  const setNavActive = (id) => {
    navLinks.forEach((a) => {
      const on = a.dataset.nav === id;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    });
  };

  const setMenuActive = (id) => {
    document.querySelectorAll('.menu a[href^="#"]').forEach((a) => {
      a.classList.toggle('is-active', a.getAttribute('href') === '#' + id);
    });
  };

  const readActiveFromScroll = () => {
    const line = (window.scrollY || 0) + (window.innerHeight || 1) * 0.42;
    let found = IDS[0];
    for (const s of sections) {
      if (s.offsetTop <= line) found = s.id;
    }
    // near the very bottom always resolve to the last chapter
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      found = IDS[IDS.length - 1];
    }
    return found;
  };

  const requestPlanet = (planet, immediate = false) => {
    if (!planet) return;
    const prev = state.desiredPlanet;
    state.desiredPlanet = planet;
    setFallbackPlanet(planet);
    if (!state.lunar) return;
    if (immediate) {
      state.lunar.transitionTo(planet, { immediate: true });
    } else if (prev !== planet || state.lunar.current !== planet) {
      state.lunar.transitionTo(planet);
    }
  };

  const commitChapter = (id, { immediatePlanet = false } = {}) => {
    if (!id || !PLANET_OF.hasOwnProperty(id)) return;
    const prev = state.activeId;
    if (prev === id && !immediatePlanet) return;

    const prevSection = prev ? getSection(prev) : null;
    const section = getSection(id);

    if (prev && prev !== id) {
      if (state.builder) state.builder.deactivate(prevSection);
      state.pendingBuild = null;
      if (state.pendingTimer) { clearTimeout(state.pendingTimer); state.pendingTimer = null; }
    }

    state.activeId = id;
    setNavActive(id);
    setMenuActive(id);

    const planet = PLANET_OF[id];
    if (planet) {
      const changed = state.desiredPlanet !== planet || (state.lunar && state.lunar.current !== planet);
      requestPlanet(planet, immediatePlanet);
      if (state.builder) {
        if (changed && !immediatePlanet && !reduceMotion && state.lunar) {
          // wait for the planet to be revealed, then build the content
          state.pendingBuild = section;
          if (state.pendingTimer) clearTimeout(state.pendingTimer);
          // safety net: on a slow connection the planet may take a while — the text
          // must never stay hidden waiting for it
          state.pendingTimer = setTimeout(() => {
            state.pendingTimer = null;
            if (state.pendingBuild === section) {
              state.pendingBuild = null;
              state.builder.activate(section);
            }
          }, 1100);
        } else {
          state.pendingBuild = null;
          if (state.pendingTimer) { clearTimeout(state.pendingTimer); state.pendingTimer = null; }
          state.builder.activate(section);
        }
      }
    } else {
      // origin: no construction, the existing hero takes over again
      state.pendingBuild = null;
      if (state.pendingTimer) { clearTimeout(state.pendingTimer); state.pendingTimer = null; }
    }
  };

  const clearLock = () => { state.programmatic = null; };

  const goTo = (id, { push = true, immediatePlanet = false } = {}) => {
    const section = getSection(id);
    if (!section) return;
    if (state.commitTimer) { clearTimeout(state.commitTimer); state.commitTimer = null; }

    const dist = Math.abs(section.getBoundingClientRect().top);
    state.programmatic = {
      id,
      until: performance.now() + Math.min(2600, 900 + dist * 0.35)
    };

    // commit the destination immediately: one coherent planetary transition
    commitChapter(id, { immediatePlanet });

    if (push && location.hash !== '#' + id) {
      try { history.pushState(null, '', '#' + id); } catch (e) { /* file:// */ }
    }

    try {
      section.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    } catch (e) {
      window.scrollTo(0, section.offsetTop);
    }
    // if we are already there (or smooth scroll is disabled), release the lock
    if (dist < 4) clearLock();
  };

  // nav clicks (timeline + menu + brand + footer + hero cue)
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href').slice(1);
    if (!getSection(id)) return;
    // let modified clicks behave natively
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (a.closest('#menuPanel')) closeMenu();
    goTo(id);
  });

  // browser back / forward between chapter anchors
  window.addEventListener('popstate', () => {
    const id = (location.hash || '#origin').slice(1);
    if (getSection(id) && id !== state.activeId) goTo(id, { push: false });
  });
  window.addEventListener('hashchange', () => {
    const id = (location.hash || '#origin').slice(1);
    if (getSection(id) && id !== state.activeId) goTo(id, { push: false });
  });

  // scroll handler: chrome, stage visibility, progress, chapter detection
  // (scroll events are already frame-aligned; work is cheap and runs inline)
  let lastScrollRun = 0;
  const onScroll = () => {
    {
      const y = window.scrollY || 0;
      const vh = window.innerHeight || 1;

      const chrome = document.getElementById('chrome');
      if (chrome) chrome.classList.toggle('is-stuck', y > 40);

      const stageWrap = document.getElementById('stageWrap');
      if (stageWrap) {
        stageWrap.classList.toggle('is-leaving', y > vh * 0.1);
        stageWrap.classList.toggle('is-gone', y > vh * 0.92);
      }

      // lunar scene only renders once the hero starts moving away
      const shouldBeActive = y > vh * 0.1;
      if (shouldBeActive !== state.lunarActive) {
        state.lunarActive = shouldBeActive;
        if (state.lunar) state.lunar.setActive(shouldBeActive);
      }

      if (progress) {
        const max = document.documentElement.scrollHeight - vh;
        progress.style.height = (max > 0 ? Math.min(100, Math.max(0, (y / max) * 100)) : 0) + '%';
      }

      // release a programmatic lock once we've arrived (or timed out)
      if (state.programmatic) {
        const p = state.programmatic;
        const sec = getSection(p.id);
        const line = y + vh * 0.42;
        const arrived = sec && line >= sec.offsetTop && line < sec.offsetTop + sec.offsetHeight;
        if (arrived || performance.now() > p.until) {
          clearLock();
        } else {
          return; // ignore intermediate chapters during a direct jump
        }
      }

      const found = readActiveFromScroll();
      if (found !== state.activeId) {
        // debounce so fast scrolling skips intermediate planets and commits once
        if (state.commitTimer) clearTimeout(state.commitTimer);
        state.commitTimer = setTimeout(() => {
          state.commitTimer = null;
          if (state.programmatic) return;
          const now = readActiveFromScroll();
          if (now !== state.activeId) commitChapter(now);
        }, 130);
      }
    }
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', () => { onScroll(); }, { passive: true });

  // expose for tests / debugging
  state.goTo = goTo;
  state.readActive = readActiveFromScroll;

  return { onScroll, goTo, commitChapter, readActiveFromScroll };
}

/* ---------------------------------------------------------------
   Chrome — condensed state on scroll (kept for standalone safety)
   --------------------------------------------------------------- */
function bootChrome() {
  const chrome = document.getElementById('chrome');
  if (!chrome) return;
  let ticking = false;
  const update = () => {
    chrome.classList.toggle('is-stuck', window.scrollY > 40);
    ticking = false;
  };
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  update();
}

/* ---------------------------------------------------------------
   Index menu
   --------------------------------------------------------------- */
let closeMenu = () => {};

function bootMenu() {
  const btn = document.getElementById('menuBtn');
  const panel = document.getElementById('menuPanel');
  if (!btn || !panel) return;

  const setOpen = (open) => {
    btn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('is-locked', open);
    if (open) {
      panel.hidden = false;
      requestAnimationFrame(() => panel.classList.add('is-open'));
    } else {
      panel.classList.remove('is-open');
      const done = () => { if (!panel.classList.contains('is-open')) panel.hidden = true; };
      reduceMotion ? done() : setTimeout(done, 480);
    }
  };

  closeMenu = () => setOpen(false);

  btn.addEventListener('click', () => setOpen(btn.getAttribute('aria-expanded') !== 'true'));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
      btn.focus();
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 860 && btn.getAttribute('aria-expanded') === 'true') setOpen(false);
  });
}

/* ---------------------------------------------------------------
   Project case studies — one open at a time
   --------------------------------------------------------------- */
function bootProjects() {
  const projects = [...document.querySelectorAll('.proj')];
  if (!projects.length) return;

  const setOpen = (proj, open) => {
    const btn = proj.querySelector('.proj__head');
    const panel = proj.querySelector('.proj__panel');
    if (!btn || !panel) return;
    proj.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', String(open));
    if (open) panel.removeAttribute('inert');
    else panel.setAttribute('inert', '');
  };

  projects.forEach((proj) => {
    const btn = proj.querySelector('.proj__head');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const willOpen = !proj.classList.contains('is-open');
      projects.forEach((other) => { if (other !== proj) setOpen(other, false); });
      setOpen(proj, willOpen);
    });
  });

  const heads = projects.map((p) => p.querySelector('.proj__head')).filter(Boolean);
  heads.forEach((head, i) => {
    head.addEventListener('keydown', (e) => {
      let next = null;
      if (e.key === 'ArrowDown') next = heads[(i + 1) % heads.length];
      if (e.key === 'ArrowUp') next = heads[(i - 1 + heads.length) % heads.length];
      if (next) { e.preventDefault(); next.focus(); }
    });
  });
}

/* ---------------------------------------------------------------
   Copy email
   --------------------------------------------------------------- */
function bootCopy() {
  const btn = document.getElementById('copyBtn');
  if (!btn) return;
  const label = btn.querySelector('span');
  const original = label.textContent;
  let timer = null;

  btn.addEventListener('click', async () => {
    const email = btn.dataset.email;
    try {
      await navigator.clipboard.writeText(email);
    } catch {
      const tmp = document.createElement('textarea');
      tmp.value = email;
      tmp.setAttribute('readonly', '');
      tmp.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(tmp);
      tmp.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      document.body.removeChild(tmp);
    }
    label.textContent = 'Copied';
    btn.classList.add('is-done');
    clearTimeout(timer);
    timer = setTimeout(() => {
      label.textContent = original;
      btn.classList.remove('is-done');
    }, 2000);
  });
}

/* ---------------------------------------------------------------
   Catalogue — 120 marks for 120 songs
   --------------------------------------------------------------- */
function bootCatalogue() {
  const host = document.getElementById('catalogue');
  if (!host) return;
  const total = 120;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < total; i++) {
    const bar = document.createElement('i');
    const wave =
      Math.abs(Math.sin(i * 0.41)) * 0.55 +
      Math.abs(Math.sin(i * 0.13 + 1.2)) * 0.35 +
      0.12;
    bar.style.height = Math.round(8 + wave * 38) + 'px';
    frag.appendChild(bar);
  }
  host.appendChild(frag);
}

/* ---------------------------------------------------------------
   Boot
   --------------------------------------------------------------- */
function boot() {
  // initial chapter (supports deep links like #systems)
  const hashId = (location.hash || '').replace('#', '');
  const initialId = IDS.includes(hashId) ? hashId : 'origin';
  const initialPlanet = PLANET_OF[initialId] || 'saturn';

  bootInsignia();
  state.builder = createBuilder({ reduced: reduceMotion });
  bootLunar(initialPlanet);
  bootChapters();
  bootChrome();
  bootMenu();
  bootProjects();
  bootCopy();
  bootCatalogue();

  // settle the initial chapter once layout is measurable
  requestAnimationFrame(() => {
    let id = initialId;
    if (initialId === 'origin' && window.scrollY > window.innerHeight * 0.5) {
      id = state.readActive ? state.readActive() : 'origin';
    }
    state.activeId = null;
    // commit without animations; if starting directly on a planet, show it at once
    const planet = PLANET_OF[id];
    if (planet) {
      state.desiredPlanet = planet;
      state.lunarActive = true;
      if (state.lunar) {
        state.lunar.setActive(true);
        state.lunar.transitionTo(planet, { immediate: true });
      }
      setFallbackPlanet(planet);
      state.activeId = id;
      setActiveNav(id);
      if (state.builder) state.builder.activate(document.getElementById(id));
    } else {
      state.activeId = 'origin';
      setActiveNav('origin');
    }
    // run the scroll pass once for chrome/stage/progress
    window.dispatchEvent(new Event('scroll'));
  });

  // expose for QA and measurement
  window.__lunar = state;
}

function setActiveNav(id) {
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === id;
    a.classList.toggle('is-active', on);
    if (on) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  });
  document.querySelectorAll('.menu a[href^="#"]').forEach((a) => {
    a.classList.toggle('is-active', a.getAttribute('href') === '#' + id);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
