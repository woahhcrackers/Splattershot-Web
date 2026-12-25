// F4: live frame analyzer, fed by the engine's "[stats]" lines; F4 again saves a report
import { reportPage } from './report.js';
const TIMES = { exec: 'Drawing', counts: 'Wait: ink counts', fence: 'Wait: fences', build: 'Building shaders', idle: 'Drawing idle', throttle: 'Game held back', gpu: 'Graphics chip' };
const WORK = { draws: 'draws', passes: 'passes', copies: 'texture copies', states: 'state calls', groups: 'new bind groups', upload: 'MB uploaded' };
const COLS = [...Object.keys(TIMES), ...Object.keys(WORK)];   // the engine's order
const rows = [];
let asked = 1;   // screen refreshes per picture
let box = null;
const events = [], tail = [];   // what the engine said, for faults the numbers cannot show
const TELLS = /^\[(hold|stall|vi|drs|area|passes)\]|fail|error|could not|not built|not ready|not translate|no WGSL|rejected|slow frame|slow file|prepared|precompil|60 pictures|skipped draws/i;
const written = (list) => list.map((e) => `${e.at.toFixed(1)} ${e.line}`);
const keep = (list, line, max) => { list.push({ at: performance.now() / 1000, line: line.slice(0, 400) }); if (list.length > max) list.shift(); };

export const engineLog = () => ['', 'settings', globalThis.localStorage?.getItem('splat.settings') ?? 'defaults', '', 'events', ...written(events), '', `last lines, saved at ${(performance.now() / 1000).toFixed(1)}`, ...written(tail), ''].join('\n');

const parse = (line) => Object.fromEntries(line.slice(8).split(' ').map((kv) => kv.split('=')).map(([k, v]) => [k, k === 'ms' || k === 'slow' ? v.split(',').map(Number) : +v]));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const fpsOf = (ms) => (1000 * ms.length) / sum(ms);
const at = (sorted, q) => sorted[Math.floor(q * (sorted.length - 1))] ?? 0;
const sort = (a) => [...a].sort((x, y) => x - y);

export function verdict(s) {
  const frame = sum(s.ms) / s.ms.length;
  if (frame < 17.5) return 'Running at full speed';
  if (s.asked === 2 && frame < 35) return 'At the 30 pictures a second the game asks for here';
  if (s.gpu > frame * 0.8) return 'Graphics chip too slow';
  if (s.build > 3) return 'Building shaders';
  if (s.counts + s.fence > frame * 0.4) return 'Waiting for the browser to hand results back';
  if (s.idle < frame * 0.15) return 'Drawing thread too slow (CPU)';
  return 'Game code too slow (CPU)';
}

function show() {
  const s = rows.at(-1), body = box.lastElementChild;
  if (!s) { body.textContent = 'Waiting for the game...'; return; }
  const recent = rows.slice(-8).flatMap((r) => r.ms).slice(-100), sorted = sort(recent);
  const graph = recent.map((ms, i) => `<rect x="${i * 3}" y="${50 - Math.min(ms, 50)}" width="2" height="${Math.min(ms, 50)}"${ms > 20 ? ' class="late"' : ''}/>`).join('');
  body.innerHTML = `<b>${verdict(s)}</b>
    <p>${fpsOf(s.ms).toFixed(1)} fps, typical ${at(sorted, 0.5)} ms, worst ${at(sorted, 1)} ms</p>
    <svg viewBox="0 0 300 50" preserveAspectRatio="none">${graph}<line x2="300" y1="33.3" y2="33.3"/></svg>
    <p>Slowest picture, last minute</p>
    <svg viewBox="0 0 360 100" preserveAspectRatio="none">${rows.slice(-120).map((r, i) => [i, Math.min(Math.max(...r.ms), 100)]).map(([i, ms]) => `<rect x="${i * 3}" y="${100 - ms}" width="2" height="${ms}"${ms > 20 ? ' class="late"' : ''}/>`).join('')}<line x2="360" y1="83.3" y2="83.3"/></svg>
    ${Object.entries(TIMES).map(([k, name]) => `<label>${name}<progress max="33" value="${s[k]}"></progress><span>${s[k].toFixed(1)} ms</span></label>`).join('')}
    <p>${Object.entries(WORK).map(([k, name]) => `${s[k].toFixed(k === 'upload' ? 1 : 0)} ${name}`).join(', ')}</p>
    <small>F4 closes this and saves a report with ${pics.length} pictures</small>`;
}

export function report(all) {
  const ms = sort(all.flatMap((r) => r.ms));
  if (!ms.length) return 'frame report: nothing recorded\n';
  const avg = (k) => (sum(all.map((r) => r[k] * r.ms.length)) / ms.length).toFixed(2);
  const slow = all.map((r, i) => [i / 2, ...r.slow]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  return [`FRAME REPORT ${(sum(all.map((r) => r.span)) / 1000).toFixed(0)} seconds`, `fps average ${fpsOf(ms).toFixed(1)}`,
    `frame ms typical ${at(ms, 0.5)}, slow 5% ${at(ms, 0.95)}, worst ${at(ms, 1)}`, navigator.userAgent, '', 'per frame',
    ...COLS.map((k) => `${(TIMES[k] ? `${TIMES[k]} ms` : WORK[k]).padEnd(24)}${avg(k)}`),
    '', 'slowest frames', ...slow.map(([t, frame, ...v]) => `${frame} ms at ${t}s: ${COLS.map((k, i) => `${k} ${v[i]}`).join(', ')}`), '', 'timeline',
    ...all.map((r, i) => `${String(i / 2).padStart(5)}s fps ${fpsOf(r.ms).toFixed(1)} ${COLS.map((k) => `${k} ${r[k]}`).join(' ')} | ${verdict(r)}`), ''].join('\n');
}

export function analyzerLine(line) {
  if (!line.startsWith('[stats] ')) {
    asked = +(line.match(/^\[vi\] .* given (\d)/)?.[1] ?? asked);
    keep(tail, line, 400);
    if (TELLS.test(line)) keep(events, line, 6000);
    return false;
  }
  if (box) { rows.push({ ...parse(line), asked, at: performance.now() / 1000 }); if (rows.length > 43200) rows.shift(); show(); }
  return true;
}

const pics = [];
// the newest pictures all stay, older ones get sparser so a session of hours is still covered from its start
export function thin(list, max = 450, fresh = 150) {
  if (list.length <= max) return;
  let drop = 1;
  for (let i = 2; i < list.length - fresh; i++) if (list[i + 1].at - list[i - 1].at < list[drop + 1].at - list[drop - 1].at) drop = i;
  list.splice(drop, 1);
}
let timer;
function picture(w, h, quality) {
  const view = document.querySelector('#view'), small = Object.assign(document.createElement('canvas'), { width: w, height: h }), taken = performance.now() / 1000;
  small.getContext('2d', { alpha: false, willReadFrequently: true }).drawImage(view.hidden ? document.querySelector('#canvas') : view, 0, 0, w, h);
  return new Promise((ok) => small.toBlob((b) => {
    const r = new FileReader();
    r.onload = () => { pics.push({ at: taken, src: r.result }); thin(pics); ok(); };
    b ? r.readAsDataURL(b) : ok();
  }, 'image/jpeg', quality));
}

async function save() {
  await picture(1280, 720, 0.85).catch(() => {});
  if (!rows.length) return;
  const ms = rows.flatMap((r) => r.ms), data = { rows: rows.map((r) => ({ ...r, verdict: verdict(r) })), pics, events, times: TIMES, work: WORK };
  const page = reportPage(data, `${(sum(rows.map((r) => r.span)) / 1000).toFixed(0)} seconds, ${fpsOf(ms).toFixed(1)} fps on average, slowest picture ${at(sort(ms), 1)} ms`, report(rows) + engineLog());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
  a.download = 'splattershot-frame-report.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function toggle() {
  if (box) {
    clearInterval(timer);
    save();
    box.remove(); box = null;
    return;
  }
  rows.length = pics.length = 0;
  timer = setInterval(() => picture(480, 270, 0.6).catch(() => {}), 2000);
  box = document.createElement('div');
  box.id = 'analyzer';
  box.innerHTML = '<h2>Frame analyzer</h2><div></div>';
  document.querySelector('#game').append(box);
  show();
}

globalThis.addEventListener?.('keydown', (e) => {
  if (e.code !== 'F4' || e.altKey) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) toggle();
}, true);
