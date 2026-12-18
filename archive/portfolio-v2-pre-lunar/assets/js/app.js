/* ==========================================================================
   AADARSH MOHANTY — PORTFOLIO 2026
   Interface choreography: navigation, chapter tracking, case studies,
   reveal system, catalogue graphic.
   ========================================================================== */

import { initInsignia } from './insignia.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------------------------------------------------------
   3D insignia
   --------------------------------------------------------------- */
function bootInsignia() {
  const canvas = document.getElementById('stage');
  const hero = document.getElementById('origin');
  if (!canvas) return;
  try {
    initInsignia(canvas, hero);
  } catch (err) {
    // A failed scene must never take the page down with it.
    canvas.style.display = 'none';
    console.warn('Insignia unavailable:', err);
  }
}

/* ---------------------------------------------------------------
   Chrome — condensed state on scroll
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
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });

  update();
}

/* ---------------------------------------------------------------
   Chapter rail — active state + progress
   --------------------------------------------------------------- */
function bootRail() {
  const links = [...document.querySelectorAll('[data-rail]')];
  const fill = document.getElementById('railFill');
  if (!links.length) return;

  const sections = links
    .map((a) => document.getElementById(a.dataset.rail))
    .filter(Boolean);

  if ('IntersectionObserver' in window) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const id = entry.target.id;
        links.forEach((a) => a.classList.toggle('is-active', a.dataset.rail === id));
      });
    }, { rootMargin: '-42% 0px -52% 0px', threshold: 0 });

    sections.forEach((s) => spy.observe(s));
  }

  if (fill) {
    let ticking = false;
    const update = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const pct = max > 0 ? (window.scrollY / max) * 100 : 0;
      fill.style.height = Math.min(100, Math.max(0, pct)) + '%';
      ticking = false;
    };
    window.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  }
}

/* ---------------------------------------------------------------
   Index menu
   --------------------------------------------------------------- */
function bootMenu() {
  const btn = document.getElementById('menuBtn');
  const panel = document.getElementById('menuPanel');
  if (!btn || !panel) return;

  const setOpen = (open) => {
    btn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('is-locked', open);

    if (open) {
      panel.hidden = false;
      // let the browser paint before transitioning opacity
      requestAnimationFrame(() => panel.classList.add('is-open'));
    } else {
      panel.classList.remove('is-open');
      const done = () => { if (!panel.classList.contains('is-open')) panel.hidden = true; };
      reduceMotion ? done() : setTimeout(done, 480);
    }
  };

  btn.addEventListener('click', () => {
    setOpen(btn.getAttribute('aria-expanded') !== 'true');
  });

  panel.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => setOpen(false));
  });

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
      projects.forEach((other) => {
        if (other !== proj) setOpen(other, false);
      });
      setOpen(proj, willOpen);
    });
  });

  // keyboard: arrow keys move between project headers
  const heads = projects.map((p) => p.querySelector('.proj__head')).filter(Boolean);
  heads.forEach((head, i) => {
    head.addEventListener('keydown', (e) => {
      let next = null;
      if (e.key === 'ArrowDown') next = heads[(i + 1) % heads.length];
      if (e.key === 'ArrowUp') next = heads[(i - 1 + heads.length) % heads.length];
      if (next) {
        e.preventDefault();
        next.focus();
      }
    });
  });
}

/* ---------------------------------------------------------------
   Reveal system — block level, not per-element
   --------------------------------------------------------------- */
function bootReveal() {
  const items = [...document.querySelectorAll('[data-reveal]')];
  if (!items.length) return;

  if (reduceMotion || !('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('is-in'));
    return;
  }

  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-in');
      io.unobserve(entry.target);
    });
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0.06 });

  items.forEach((el) => io.observe(el));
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
    // deterministic pseudo-waveform so it reads as a catalogue, not noise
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
   Anchor offset — keep chapter heads clear of the fixed chrome
   --------------------------------------------------------------- */
function bootAnchors() {
  document.documentElement.style.setProperty('--chrome-h', '72px');
}

/* ---------------------------------------------------------------
   Boot
   --------------------------------------------------------------- */
function boot() {
  bootInsignia();
  bootChrome();
  bootRail();
  bootMenu();
  bootProjects();
  bootReveal();
  bootCopy();
  bootCatalogue();
  bootAnchors();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
