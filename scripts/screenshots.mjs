// Captures README screenshots via the Chrome DevTools Protocol (no dependencies).
// Usage: npm start (in another terminal), then: node scripts/screenshots.mjs
import { spawn } from 'node:child_process';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.BASE_URL || 'http://localhost:3000/';
const OUT = 'docs/screenshots';
const SHOTS = [
  { name: 'desktop-chart', w: 1440, h: 900, dpr: 1, url: '?s=NVDA&tf=15m', wait: 9000 },
  { name: 'desktop-market', w: 1440, h: 900, dpr: 1, url: '?view=market', wait: 20000 },
  { name: 'desktop-compare', w: 1440, h: 900, dpr: 1, url: '?view=more&sub=compare', wait: 8000 },
  { name: 'mobile-watchlist', w: 390, h: 844, dpr: 3, mobile: true, url: '', wait: 8000 },
  { name: 'mobile-chart', w: 390, h: 844, dpr: 3, mobile: true, url: '?s=NVDA&tf=5m', wait: 9000 },
  { name: 'mobile-verdict', w: 390, h: 844, dpr: 3, mobile: true, url: '?s=NVDA&tf=5m', wait: 10000, scrollTo: '#verdict' },
  { name: 'mobile-options', w: 390, h: 844, dpr: 3, mobile: true, url: '?s=NVDA&tf=5m', wait: 10000, scrollTo: '#options' },
];

const profile = await mkdtemp(path.join(tmpdir(), 'shots-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ } }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); pending.get(m.id)?.(m.result); pending.delete(m.id); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send('Page.enable');
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
for (const s of SHOTS) {
  await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: s.dpr, mobile: !!s.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: !!s.mobile });
  await send('Page.navigate', { url: BASE + s.url });
  await sleep(s.wait);
  if (s.scrollTo) { await send('Runtime.evaluate', { expression: `document.querySelector('${s.scrollTo}')?.scrollIntoView(); window.scrollBy(0, -60)` }); await sleep(800); }
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(OUT, `${s.name}.png`), Buffer.from(data, 'base64'));
  console.log('saved', s.name);
}
ws.close(); chrome.kill();
