// Drives a headless Chrome without dependencies: node tools/chrome.mjs <script.mjs>, where the script default-exports async (page) => {}.
// CHROME = path to the browser. CHROME_FLAGS = extra flags, separated by spaces.
import { spawn } from 'node:child_process'; import { writeFileSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path';
const port = 9300 + Math.floor(Math.random() * 500), dir = mkdtempSync(path.join(tmpdir(), 'chrome-'));
const chrome = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', ...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []), ...(process.env.CHROME_FLAGS || '').split(' ').filter(Boolean), '--no-first-run', '--mute-audio', '--hide-scrollbars', `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); let tabs; for (let i = 0; i < 60; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.some((t) => t.type === 'page')) break; } catch {} await wait(200); }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); let id = 0; const open = new Map(), logs = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { open.get(m.id)?.(m); open.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)); else if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' ')); else if (m.method === 'Log.entryAdded') logs.push('log ' + m.params.entry.text + ' ' + (m.params.entry.url || '')); };
const send = (method, params = {}) => new Promise((r) => { open.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
for (const d of ['Page', 'Runtime', 'Log', 'Network']) await send(d + '.enable');
const page = { send, wait, logs,
  size: (w, h, dpr = 2, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile }),
  go: (url) => send('Page.navigate', { url }),
  js: async (expression) => { const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, replMode: true }); return m.result.exceptionDetails ? 'ERR ' + (m.result.exceptionDetails.exception?.description || '') : m.result.result.value; },
  shot: async (file, scale = 1) => { const m = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(m.result.data, 'base64')); },
  mouse: (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra }) };
const stop = setTimeout(() => { console.log('timeout'); chrome.kill(); process.exit(1); }, 110000);
try { await (await import(path.resolve(process.argv[2]))).default(page); } catch (e) { console.log(e); } console.log('LOGS', logs.join('\n').slice(0, 2500)); clearTimeout(stop); chrome.kill(); process.exit(0);
