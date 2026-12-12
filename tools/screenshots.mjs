// Erzeugt die README-Screenshots in docs/screenshots/ (JPEG, 1280 × 720).
//
// Steuert ein Chromium ohne Fenster über das Chrome DevTools Protocol:
// wartet, drückt die grüne Taste bis Stärke ×32, lässt Schnee liegen,
// rührt mit dem Zeiger einen Wirbel und fokussiert per Pfeiltaste „Tauen“.
// Am App-Code wird nichts verändert. Dauer: etwa 2 Minuten.
//
// Aufruf:  npm run screenshots
//    oder: node --experimental-websocket tools/screenshots.mjs [index.html] [ausgabeordner]
// Voraussetzung: chromium im PATH; Node 20 braucht --experimental-websocket.
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const page = process.argv[2] || 'app/index.html';
const outDir = process.argv[3] || 'docs/screenshots';
const profile = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'chr-'));
const chrome = spawn('chromium', [
  '--headless=new', '--no-sandbox', '--remote-debugging-port=0',   // freien Port wählen lassen
  `--user-data-dir=${profile}`, '--window-size=1920,1080', '--hide-scrollbars',
  '--autoplay-policy=no-user-gesture-required', '--mute-audio', 'about:blank'
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0;
const pending = new Map();
function send(method, params = {}) {
  return new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
}

async function connect() {
  for (let k = 0; k < 50; k++) {
    try {
      // Chromium schreibt den gewählten Port in DevToolsActivePort im Profilordner
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const t = list.find(x => x.type === 'page');
      if (t) return t.webSocketDebuggerUrl;
    } catch { /* noch nicht bereit */ }
    await sleep(200);
  }
  throw new Error('Chromium nicht erreichbar');
}

async function shot(name) {
  const { data } = await send('Page.captureScreenshot', {
    format: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: 1920, height: 1080, scale: 2 / 3 }
  });
  writeFileSync(join(outDir, name), Buffer.from(data, 'base64'));
  console.log('gespeichert', name);
}
const key = (code, keyName) => Promise.all(['keyDown', 'keyUp'].map(type =>
  send('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: keyName })));
async function circles(cx, cy, r, turns, msPerTurn) {
  const steps = 40;
  for (let s = 0; s <= turns * steps; s++) {
    const a = (s / steps) * Math.PI * 2;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    await sleep(msPerTurn / steps);
  }
}

try {
  ws = new WebSocket(await connect());
  await new Promise(r => ws.addEventListener('open', r));
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
    }
  });
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file://' + resolve(page) });
  await sleep(6000);
  await shot('start.jpg');

  // Grüne Taste fünfmal: Stärke ×32, Schnee sammelt sich
  for (let k = 0; k < 5; k++) { await key(404, 'F2'); await sleep(300); }
  await sleep(100000);
  await shot('schneedecke.jpg');

  // Mit dem Zeiger kreisen: Wirbel wirbelt Schnee auf
  await circles(700, 820, 160, 6, 900);
  await sleep(400);
  await shot('wirbel.jpg');

  // Pfeiltaste: Fokus auf den ersten Button, dann zweimal nach rechts („Tauen“)
  await key(39, 'ArrowRight'); await sleep(200);
  await key(39, 'ArrowRight'); await sleep(200);
  await key(39, 'ArrowRight'); await sleep(1500);
  await shot('bedienung.jpg');
} finally {
  ws?.close();
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });   // temporäres Chromium-Profil
}
