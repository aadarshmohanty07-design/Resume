/* QA driver: launches headless Chrome and runs a JSON plan over CDP. */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9400 + Math.floor(Math.random() * 400);
const OUT = 'C:/Users/Aadarsh/WorkBuddy AI/spaces/2026_12_07_00-27-19/.shots';
const planFile = process.argv[2];
const plan = JSON.parse(readFileSync(planFile, 'utf8'));
mkdirSync(OUT, { recursive: true });

const USE_GPU = process.argv.includes('--gpu');
const glFlags = USE_GPU
  ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-features=CanvasOopRasterization']
  : ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'];
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=C:/Users/Aadarsh/AppData/Local/Temp/qa-chrome-' + Date.now(),
  ...glFlags,
  '--no-first-run', '--no-default-browser-check',
  '--hide-scrollbars',
  '--window-size=1440,900',
  'about:blank'
], { stdio: 'ignore' });

async function getTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) { /* not ready */ }
    await sleep(250);
  }
  throw new Error('no chrome target');
}

const wsUrl = await getTarget();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let nextId = 1;
const pending = new Map();
const logs = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    logs.push('EXCEPTION: ' + (d.exception && d.exception.description || d.text));
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    const t = msg.params.type;
    if (t === 'error' || t === 'warning') {
      const text = msg.params.args.map((a) => a.value !== undefined ? a.value : a.description).join(' ');
      if (!/GL Driver Message|ReadPixels/.test(text)) logs.push(t.toUpperCase() + ': ' + text.slice(0, 400));
    }
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');

let vw = 1440, vh = 900;

for (const step of plan) {
  if (step.viewport) {
    vw = step.viewport.w; vh = step.viewport.h;
    await send('Emulation.setDeviceMetricsOverride', {
      width: vw, height: vh, deviceScaleFactor: step.viewport.dpr || 1,
      mobile: !!step.viewport.mobile
    });
  }
  if (step.evalOnNew) {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: step.evalOnNew });
  }
  if (step.media) {
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: step.media }]
    });
  }
  if (step.goto) {
    await send('Page.navigate', { url: step.goto });
    await sleep(step.after || 300);
  }
  if (step.eval) {
    const r = await send('Runtime.evaluate', { expression: step.eval, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) logs.push('EVAL ERROR: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    else if (step.print) console.log('EVAL:', JSON.stringify(r.result.value));
  }
  if (step.wait) await sleep(step.wait);
  if (step.waitFor) {
    const t0 = Date.now();
    let ok = false;
    while (Date.now() - t0 < (step.timeout || 30000)) {
      const r = await send('Runtime.evaluate', { expression: step.waitFor, returnByValue: true });
      if (r.result && r.result.value) { ok = true; break; }
      await sleep(150);
    }
    console.log('WAITFOR', ok ? 'ok' : 'TIMEOUT', Date.now() - t0, 'ms', step.label || '');
  }
  if (step.shot) {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(`${OUT}/${step.shot}.png`, Buffer.from(r.data, 'base64'));
    console.log('SHOT', step.shot);
  }
  if (step.printState) {
    const r = await send('Runtime.evaluate', {
      expression: `(() => { const l = window.__lunar && window.__lunar.lunar; const sw = document.getElementById('stageWrap');
        return JSON.stringify({ y: Math.round(scrollY), vh: innerHeight, vw: innerWidth, active: window.__lunar && window.__lunar.activeId,
          stage: sw && sw.className, lunarActive: window.__lunar && window.__lunar.lunarActive,
          planet: l && l.current, dim: l && +l.dim.toFixed(2), fps: l && Math.round(l.fps), metrics: l && l.getMetrics(),
          noWebgl: document.body.classList.contains('no-webgl'), eclipse: document.getElementById('eclipse').style.opacity,
          built: document.querySelectorAll('[data-reveal].is-built').length, total: document.querySelectorAll('[data-reveal]').length,
          building: document.querySelectorAll('[data-reveal].is-building').length, tier: window.__lunar && window.__lunar.quality && window.__lunar.quality.tier }); })()`,
      returnByValue: true
    });
    console.log('STATE', r.result.value);
  }
}

if (logs.length) console.log('--- console/errors ---\n' + [...new Set(logs)].join('\n'));
else console.log('--- no console errors ---');
ws.close();
chrome.kill();
process.exit(0);
