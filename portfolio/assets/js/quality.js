/* ==========================================================================
   GRAPHICS QUALITY CONTROLLER
   Presets: Auto / Low / Medium / High / Ultra.
   Auto inspects capabilities, then watches sustained frame rate and steps
   down (never oscillating) if the device cannot hold the target.
   ========================================================================== */

const STORE_KEY = 'lunar.graphics.v1';
const TIERS = ['low', 'medium', 'high', 'ultra'];
const LABELS = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

function readPref() {
  try {
    const v = localStorage.getItem(STORE_KEY);
    if (v === 'auto' || TIERS.includes(v)) return v;
  } catch (e) { /* private mode */ }
  return 'auto';
}

function writePref(v) {
  try { localStorage.setItem(STORE_KEY, v); } catch (e) { /* ignore */ }
}

/* ---------- capability assessment (not user-agent sniffing) ---------- */
export function detectAutoTier() {
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 800;
  const dpr = window.devicePixelRatio || 1;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // software / blocked WebGL is handled before this point
  if (reduced) return 'low';

  const pixels = w * h * Math.min(dpr, 2) * Math.min(dpr, 2);

  if (coarse) {
    // phones & tablets: medium on capable hardware, low on constrained
    if (cores >= 6 && mem >= 4 && pixels <= 4.6e6) return 'medium';
    return 'low';
  }
  if (w < 900) return 'low';
  if (cores >= 8 && mem >= 8 && pixels >= 2.2e6) return 'high';
  if (cores >= 6 && mem >= 4) return 'medium';
  return 'low';
}

export function createQuality({ onChange }) {
  let pref = readPref();
  let effective = pref === 'auto' ? detectAutoTier() : pref;
  let slowStreak = 0;
  let fastStreak = 0;
  let lastSwitch = performance.now();

  /* ---------- UI ---------- */
  const btn = document.getElementById('qualityBtn');
  const panel = document.getElementById('qualityPanel');
  const note = document.getElementById('qualityNote');
  const opts = panel ? [...panel.querySelectorAll('[data-quality]')] : [];

  const syncUI = () => {
    opts.forEach((b) => {
      const on = b.dataset.quality === pref;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (btn) {
      const label = btn.querySelector('[data-q-label]');
      if (label) label.textContent = pref === 'auto' ? `Auto · ${LABELS[effective]}` : LABELS[effective];
    }
    if (note) {
      note.textContent = pref === 'auto'
        ? `Auto is running the ${LABELS[effective]} profile and will step down if frame rate drops.`
        : `Manual override: ${LABELS[effective]} profile.`;
    }
  };

  const setOpen = (open) => {
    if (!btn || !panel) return;
    btn.setAttribute('aria-expanded', String(open));
    if (open) {
      panel.hidden = false;
      requestAnimationFrame(() => panel.classList.add('is-open'));
    } else {
      panel.classList.remove('is-open');
      setTimeout(() => { if (btn.getAttribute('aria-expanded') !== 'true') panel.hidden = true; }, 260);
    }
  };

  const apply = (tier, { rebuild = true, reason = 'init' } = {}) => {
    if (!TIERS.includes(tier)) return;
    effective = tier;
    lastSwitch = performance.now();
    slowStreak = 0;
    fastStreak = 0;
    syncUI();
    onChange(tier, { rebuild, reason });
  };

  const choose = (next) => {
    pref = next;
    writePref(next);
    const tier = next === 'auto' ? detectAutoTier() : next;
    apply(tier, { rebuild: true, reason: next === 'auto' ? 'auto' : 'manual' });
  };

  if (btn && panel) {
    btn.addEventListener('click', () => {
      setOpen(btn.getAttribute('aria-expanded') !== 'true');
    });
    opts.forEach((b) => {
      b.addEventListener('click', () => {
        choose(b.dataset.quality);
        setOpen(false);
        btn.focus();
      });
    });
    document.addEventListener('click', (e) => {
      if (btn.getAttribute('aria-expanded') !== 'true') return;
      if (panel.contains(e.target) || btn.contains(e.target)) return;
      setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') {
        setOpen(false);
        btn.focus();
      }
    });
  }

  syncUI();

  return {
    get preset() { return pref; },
    get tier() { return effective; },
    /** Called about once per second while the lunar scene is visible. */
    reportFps(fps) {
      if (pref !== 'auto' || document.hidden) return;
      const now = performance.now();
      if (now - lastSwitch < 5000) return;   // cool-down so we never thrash
      if (fps < 34) { slowStreak++; fastStreak = 0; }
      else if (fps > 55) { fastStreak++; slowStreak = 0; }
      else { slowStreak = 0; fastStreak = 0; }

      if (slowStreak >= 2) {
        const idx = TIERS.indexOf(effective);
        if (idx > 0) apply(TIERS[idx - 1], { rebuild: false, reason: 'auto-down' });
        else slowStreak = 0;
      } else if (fastStreak >= 10) {
        // sustained headroom for a long stretch — allow one careful step up (max high)
        const idx = TIERS.indexOf(effective);
        if (idx >= 0 && idx < TIERS.indexOf('high')) {
          apply(TIERS[idx + 1], { rebuild: false, reason: 'auto-up' });
        } else {
          fastStreak = 0;
        }
      }
    },
    applyInitial() {
      onChange(effective, { rebuild: true, reason: 'init' });
    }
  };
}
