/* ==========================================================================
   CURSOR CONSTRUCTION SYSTEM
   A small crew of design-tool pointers builds each section live:
     travel → drag a selection box corner-to-corner → reveal the real text
     inside the box → box disappears → move on.

   The DOM is the source of truth. Nothing is hardcoded: every rectangle is
   measured from the rendered element, the overlay is purely visual, and the
   final state is pixel-identical to the untouched layout.
   ========================================================================== */

const HEADING_SELECTOR = '[data-build="type"], .contact__title, .human__statement';

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function makeCursorSvg() {
  return `
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M4.2 2.4 L4.2 19.6 L8.7 15.5 L11.7 21.8 L14.3 20.6 L11.3 14.4 L17.8 14.4 Z"
            fill="#f3f3f3" stroke="#080808" stroke-width="1.35" stroke-linejoin="round"/>
    </svg>`;
}

function makeBox() {
  const box = document.createElement('div');
  box.className = 'build-box';
  box.innerHTML = '<i></i><i></i><i></i><i></i><span class="build-box__dim"></span>';
  return box;
}

export function createBuilder({ reduced = false } = {}) {
  const layer = document.getElementById('buildLayer');
  if (!layer) return null;

  const blocks = [...document.querySelectorAll('[data-reveal]')];
  const built = new WeakSet();
  const queued = new WeakSet();
  const activeTasks = new Map();       // el -> task
  let currentSection = null;
  let running = false;
  let raf = null;
  let destroyed = false;

  const cursorCount = window.innerWidth < 860 ? 2 : 3;
  const cursors = [];
  const queue = [];
  const visible = new Set();

  /* ---------- reduced motion / no overlay: everything is simply present ---------- */
  if (reduced) {
    blocks.forEach((el) => el.classList.add('is-built'));
    return {
      activate() {}, deactivate() {}, completeAll() {}, destroy() {}, get active() { return false; }
    };
  }

  document.documentElement.classList.add('builder-on');

  /* ---------- create the crew ---------- */
  for (let i = 0; i < cursorCount; i++) {
    const el = document.createElement('div');
    el.className = 'build-cursor';
    el.innerHTML = makeCursorSvg();
    layer.appendChild(el);
    const box = makeBox();
    layer.appendChild(box);
    const caret = document.createElement('div');
    caret.className = 'build-caret';
    layer.appendChild(caret);

    cursors.push({
      index: i,
      el, box, caret,
      x: 0, y: 0,
      state: 'idle',       // idle | travel | drag | reveal | cooldown
      readyAt: performance.now() + i * 170,
      task: null,
      idleSince: 0,
      dimEl: box.querySelector('.build-box__dim')
    });
  }

  /* ---------- helpers ---------- */
  const docRect = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height };
  };

  const inView = (el) => {
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight || 1;
    return r.bottom > 20 && r.top < vh - 10 && r.width > 2 && r.height > 2;
  };

  const moveCursor = (c, x, y) => {
    c.x = x; c.y = y;
    c.el.style.transform = `translate3d(${(x - 4).toFixed(1)}px, ${(y - 2.6).toFixed(1)}px, 0)`;
  };

  const setBox = (c, x, y, w, h, opacity) => {
    c.box.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    c.box.style.width = Math.max(0, w).toFixed(1) + 'px';
    c.box.style.height = Math.max(0, h).toFixed(1) + 'px';
    c.box.style.opacity = opacity;
  };

  const splitChars = (el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const spans = [];
    for (const node of nodes) {
      const text = node.nodeValue;
      if (!text || !text.trim()) continue;
      const frag = document.createDocumentFragment();
      for (const ch of text) {
        if (/\s/.test(ch)) {
          frag.appendChild(document.createTextNode(ch));
        } else {
          const s = document.createElement('span');
          s.className = 'tw-ch';
          s.textContent = ch;
          s.style.opacity = '0';
          frag.appendChild(s);
          spans.push(s);
        }
      }
      node.parentNode.replaceChild(frag, node);
    }
    return spans;
  };

  const caretAtSpan = (c, span) => {
    const r = span.getBoundingClientRect();
    const x = r.right + window.scrollX;
    const y = r.top + window.scrollY;
    c.caret.style.width = '1px';
    c.caret.style.height = (r.height * 0.92).toFixed(1) + 'px';
    c.caret.style.transform = `translate3d(${x.toFixed(1)}px, ${(y + r.height * 0.04).toFixed(1)}px, 0)`;
    c.caret.style.opacity = '0.9';
  };

  /* ---------- task lifecycle ---------- */
  const finalize = (task) => {
    const { el, cursor } = task;
    el.style.clipPath = '';
    el.classList.remove('is-building');
    el.classList.add('is-built');
    if (task.typeMode && task.chars) {
      for (const s of task.chars) s.style.opacity = '1';
    }
    cursor.box.style.opacity = '0';
    cursor.caret.style.opacity = '0';
    cursor.task = null;
    cursor.state = 'cooldown';
    cursor.readyAt = performance.now() + 90;
    cursor.idleSince = performance.now() + 650;
    activeTasks.delete(el);
    built.add(el);
    queued.delete(el);
  };

  const completeTask = (task) => {
    if (!task || task.done) return;
    task.done = true;
    finalize(task);
  };

  const startTask = (cursor, task) => {
    const el = task.el;
    if (built.has(el)) { queued.delete(el); return false; }

    const rect = docRect(el);
    if (rect.w < 6 || rect.h < 6) { queued.delete(el); return false; }

    cursor.task = task;
    cursor.state = 'travel';
    task.cursor = cursor;
    task.rect = rect;
    task.done = false;
    task.phaseStart = performance.now();

    // heading blocks are typed character by character
    const typeMode = el.matches(HEADING_SELECTOR);
    task.typeMode = typeMode;
    task.chars = typeMode ? splitChars(el) : null;
    if (typeMode && (!task.chars || !task.chars.length)) task.typeMode = false;

    // wipe direction: short single-line blocks reveal left→right, taller blocks top→bottom
    task.wipe = task.typeMode ? 'type' : (rect.h > 96 ? 'v' : 'h');

    // start from outside the viewport, on the side nearest the block
    const vw = window.innerWidth || 1440;
    const vh = window.innerHeight || 900;
    const sx = window.scrollX;
    const sy = window.scrollY;
    const fromLeft = (rect.x + rect.w * 0.5) > (sx + vw * 0.52);
    const startX = fromLeft ? sx - 48 - cursor.index * 16 : sx + vw + 48 + cursor.index * 16;
    const startY = clamp(rect.y + rect.h * 0.5 + (cursor.index - 1) * 70, sy + 40, sy + vh - 60);

    task.from = { x: startX, y: startY };
    task.to = { x: rect.x, y: rect.y };
    task.ctrl = {
      x: (startX + rect.x) / 2 + (fromLeft ? -70 : 70),
      y: (startY + rect.y) / 2 - 40 - cursor.index * 14
    };

    cursor.el.style.opacity = '1';
    cursor.caret.style.opacity = '0';
    cursor.box.style.opacity = '0';
    moveCursor(cursor, startX, startY);

    el.classList.add('is-building');
    el.style.clipPath = 'inset(0 0 100% 0)';

    task.travelDur = 360 + cursor.index * 60 + Math.random() * 120;
    return true;
  };

  const pump = () => {
    if (destroyed) return;
    const now = performance.now();
    for (const c of cursors) {
      if (c.task || c.state === 'travel' || c.state === 'drag' || c.state === 'reveal') continue;
      if (now < c.readyAt) continue;
      // find next queued task that is still relevant
      while (queue.length) {
        const task = queue.shift();
        if (built.has(task.el)) { queued.delete(task.el); continue; }
        if (task.section && task.section !== currentSection) { queued.delete(task.el); continue; }
        if (!inView(task.el)) { queued.delete(task.el); continue; }
        if (startTask(c, task)) break;
      }
    }
    ensureLoop();
  };

  const enqueue = (el) => {
    if (built.has(el) || queued.has(el) || activeTasks.has(el)) return;
    const section = el.closest('section');
    if (!section || section !== currentSection) return;
    queued.add(el);
    queue.push({ el, section });
    pump();
  };

  const completeSection = (section) => {
    // drop queued work for this section
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].section === section) {
        queued.delete(queue[i].el);
        queue.splice(i, 1);
      }
    }
    // finish in-flight tasks gracefully
    for (const [, task] of [...activeTasks]) {
      if (task.section === section) completeTask(task);
    }
  };

  /* ---------- per-frame animation ---------- */
  const tick = (now) => {
    raf = null;
    if (destroyed) return;
    let busy = false;

    for (const c of cursors) {
      const task = c.task;
      if (!task) {
        if (c.state === 'cooldown' && now > c.idleSince) {
          c.el.style.opacity = '0';
          c.state = 'idle';
        }
        continue;
      }
      busy = true;
      const r = task.rect;
      const t = now - task.phaseStart;

      if (c.state === 'travel') {
        const p = easeOutCubic(clamp(t / task.travelDur, 0, 1));
        const u = 1 - p;
        const x = u * u * task.from.x + 2 * u * p * task.ctrl.x + p * p * task.to.x;
        const y = u * u * task.from.y + 2 * u * p * task.ctrl.y + p * p * task.to.y;
        moveCursor(c, x, y);
        if (p >= 1) {
          c.state = 'drag';
          task.phaseStart = now;
          task.dragDur = 330 + Math.random() * 110;
          setBox(c, r.x, r.y, 0, 0, 1);
          c.dimEl.textContent = '0 × 0';
        }
      } else if (c.state === 'drag') {
        const p = easeInOutCubic(clamp(t / task.dragDur, 0, 1));
        const w = r.w * p;
        const h = r.h * p;
        setBox(c, r.x, r.y, w, h, 1);
        moveCursor(c, r.x + w, r.y + h);
        c.dimEl.textContent = `${Math.round(w)} × ${Math.round(h)}`;
        if (p >= 1) {
          c.state = 'reveal';
          task.phaseStart = now;
          if (task.typeMode) {
            task.revealDur = clamp(task.chars.length * 30, 460, 1250);
            c.caret.style.opacity = '0';
          } else {
            task.revealDur = clamp(430 + Math.min(r.h, 560) * 0.72, 430, 980);
          }
          task.revealed = 0;
        }
      } else if (c.state === 'reveal') {
        const raw = clamp(t / task.revealDur, 0, 1);
        const p = easeInOutCubic(raw);
        // the selection box dissolves as the content establishes itself
        const boxOp = 1 - clamp(raw / 0.38, 0, 1);
        setBox(c, r.x, r.y, r.w, r.h, boxOp);

        if (task.typeMode) {
          const chars = task.chars;
          const target = Math.floor(p * chars.length);
          while (task.revealed < target && task.revealed < chars.length) {
            const span = chars[task.revealed++];
            span.style.opacity = '1';
            caretAtSpan(c, span);
          }
          if (task.revealed > 0) caretAtSpan(c, chars[task.revealed - 1]);
          // pointer rests at the lower-right of the box while typing
          moveCursor(c, r.x + r.w, r.y + r.h);
        } else if (task.wipe === 'h') {
          const cut = 1 - p;
          task.el.style.clipPath = `inset(0 ${(cut * 100).toFixed(2)}% 0 0)`;
          const frontX = r.x + r.w * p;
          c.caret.style.width = '1px';
          c.caret.style.height = Math.max(8, r.h - 6).toFixed(1) + 'px';
          c.caret.style.transform = `translate3d(${frontX.toFixed(1)}px, ${(r.y + 3).toFixed(1)}px, 0)`;
          c.caret.style.opacity = raw < 0.94 ? '0.75' : '0';
          moveCursor(c, frontX, r.y + Math.min(r.h - 6, 20));
        } else {
          const cut = 1 - p;
          task.el.style.clipPath = `inset(0 0 ${(cut * 100).toFixed(2)}% 0)`;
          const frontY = r.y + r.h * p;
          c.caret.style.width = Math.max(8, r.w - 8).toFixed(1) + 'px';
          c.caret.style.height = '1px';
          c.caret.style.transform = `translate3d(${(r.x + 4).toFixed(1)}px, ${frontY.toFixed(1)}px, 0)`;
          c.caret.style.opacity = raw < 0.94 ? '0.7' : '0';
          moveCursor(c, r.x + Math.min(r.w - 6, r.w * 0.62), frontY);
        }

        if (raw >= 1) {
          finalize(task);
        }
      }
    }

    // keep pumping staggered cursors
    const now2 = performance.now();
    let pending = queue.length > 0;
    if (pending) {
      for (const c of cursors) {
        if (!c.task && now2 >= c.readyAt) {
          // pump() will pick it up
          pump();
          break;
        }
      }
    }

    // continue the loop while any cursor is mid-task, cooling down, or work is queued
    const anyCooldown = cursors.some((c) => c.state === 'cooldown' && now2 < c.idleSince);
    if (busy || queue.length > 0 || anyCooldown) {
      raf = requestAnimationFrame(tick);
    }
  };

  const ensureLoop = () => {
    if (!raf && !destroyed) raf = requestAnimationFrame(tick);
  };

  /* ---------- visibility observation ---------- */
  const io = ('IntersectionObserver' in window)
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const el = entry.target;
          if (entry.isIntersecting) {
            visible.add(el);
            if (el.closest('section') === currentSection) enqueue(el);
          } else {
            visible.delete(el);
            // if the visitor scrolls past an in-flight block, finish it gracefully
            const task = activeTasks.get(el);
            if (task) completeTask(task);
          }
        }
      }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 })
    : null;

  blocks.forEach((el) => {
    el.classList.remove('is-in');
    if (io) io.observe(el);
  });

  /* ---------- public API ---------- */
  const activate = (section) => {
    if (destroyed || !section) return;
    if (currentSection === section) return;
    currentSection = section;
    // enqueue every block in this section that is on screen right now
    const list = [...section.querySelectorAll('[data-reveal]')];
    // top-down order so the hierarchy arrives in reading order
    list.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    for (const el of list) {
      if (inView(el)) enqueue(el);
    }
    pump();
  };

  const deactivate = (section) => {
    if (section) completeSection(section);
  };

  const completeAll = () => {
    for (const [, task] of [...activeTasks]) completeTask(task);
    while (queue.length) {
      const t = queue.shift();
      queued.delete(t.el);
    }
    blocks.forEach((el) => {
      if (!built.has(el)) {
        el.classList.remove('is-building');
        el.style.clipPath = '';
        el.classList.add('is-built');
        built.add(el);
      }
    });
    for (const c of cursors) {
      c.el.style.opacity = '0';
      c.box.style.opacity = '0';
      c.caret.style.opacity = '0';
      c.task = null;
      c.state = 'idle';
    }
  };

  const destroy = () => {
    destroyed = true;
    if (raf) cancelAnimationFrame(raf);
    if (io) io.disconnect();
    if (layer) layer.innerHTML = '';
  };

  // the first activation happens when a chapter becomes active; until then
  // everything below the fold stays pending.
  return {
    activate,
    deactivate,
    completeAll,
    destroy,
    get active() { return !!currentSection; },
    get building() { return activeTasks.size > 0 || queue.length > 0; }
  };
}
