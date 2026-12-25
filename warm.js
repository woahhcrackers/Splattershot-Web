// firefox compiles one pipeline at a time, about a minute for the plaza on a first visit. the driver keeps what this page
// compiles while the menu is open, and the game then gets it in a few ms. warm-0.bin is what the first areas draw, warm-2.bin
// the places added later, warm-1.bin everything else (the squids in the square wear something new every visit), warm-3.bin 18 subway
// stations and seven hero levels, warm-4.bin the other stations, warm-5.bin the online stages, warm-6.bin the campaign and salmon run, warm-7.bin the rest. all come from a private build
// warm-c.bin is all of it for chrome, whose shaders are other ones
const FIREFOX = /Firefox\//.test(navigator.userAgent), FILES = FIREFOX ? ['warm-0.bin', 'warm-2.bin', 'warm-5.bin', 'warm-1.bin', 'warm-3.bin', 'warm-4.bin', 'warm-6.bin', 'warm-7.bin'] : ['warm-c.bin'], DONE = 'splattershot.warm';
const LANES = FIREFOX ? 1 : 8;   // chrome builds several at once
const keyOf = (f) => (f === FILES[0] ? DONE : `${DONE}.${f}`);

// the list is 70 MB of text and the browser keeps it for the whole game, so a worker holds it and ends when play starts
let stop = false, worker, last;
const save = () => { if (last) localStorage.setItem(keyOf(last.file), JSON.stringify([last.id, last.from])); last = null; };
export const stopWarm = () => {
  if (worker) console.log(`[warm] ${last?.file ?? ''} stopped by play`);
  stop = true; worker?.terminate(); worker = null; save();
};
export async function warm(tell, again) {
  if (!navigator.gpu || (stop && !again)) return;
  worker = new Worker(new URL('warm.js', import.meta.url), { type: 'module' });
  worker.onerror = (e) => { console.warn('warm', e.message); worker?.terminate(); worker = null; };
  worker.onmessage = ({ data: d }) => {
    if (!worker) return;
    if (d.log) console.log(d.log);
    if (d.forgotten) for (const f of FILES) localStorage.removeItem(keyOf(f));
    if (d.file) { last = d; tell(d.done, d.all); if (d.from === 'all') save(); }
    if (d.end) { worker.terminate(); worker = null; over = true; }
  };
  worker.postMessage({ again, had: FILES.map((f) => JSON.parse(localStorage.getItem(keyOf(f)) ?? '[]')) });
}

// most people press play long before the lists are through, so they go on while nobody touches a still screen
let over = false, still = 0, touched = 0;
export const touch = () => { touched = performance.now(); still = 0; if (worker && stop) stopWarm(); };
export const scene = (draws) => {
  still = draws < 150 ? still + 1 : 0;
  if (!still && worker && stop) stopWarm();
  if (still > 3 && !worker && !over && performance.now() - touched > 15000) warm(() => {}, true);
};
if (typeof document === 'undefined') onmessage = ({ data }) => warmAll(data.had, data.again).catch((e) => postMessage({ log: `[warm] ${e}` })).then(() => postMessage({ end: true }));

// a driver update or a cleaned disk empties the driver's cache and nothing tells the page. one shader it has compiled before
// then takes as long as its twin that nobody has seen
async function build(gpu, seed) {
  const lines = Array.from({ length: 400 }, (_, i) => `v = fract(sin(v.yzwx * ${1 + i * 0.37} + v) * ${seed + i}.5); if (v.x > 0.${100 + i}) { v += cos(v.zwxy * ${i + 2}.25); }`);
  const module = gpu.createShaderModule({ code: `@vertex fn a(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i), 0, 0, 1); }
@fragment fn b(@builtin(position) p: vec4f) -> @location(0) vec4f { var v = p; ${lines.join('\n')} return v; }` });
  const t = performance.now();
  await gpu.createRenderPipelineAsync({ layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format: 'rgba8unorm' }] } });
  return performance.now() - t;
}
async function forgotten() {
  const gpu = await (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })).requestDevice();
  const fresh = await build(gpu, 1000 + Math.floor(Math.random() * 1e6)), known = await build(gpu, 7);
  gpu.destroy();
  postMessage({ log: `[warm] a new shader ${fresh.toFixed(0)} ms, the known one ${known.toFixed(0)} ms` });
  return known > fresh * 0.6;
}

async function warmAll(had, again) {
  if (!FIREFOX && !(await navigator.gpu.requestAdapter())?.features.has('texture-component-swizzle')) return;
  if (!again && await forgotten()) { postMessage({ forgotten: true }); had = FILES.map(() => []); }
  for (let i = 0; i < FILES.length; i++) await warmFile(FILES[i], ...had[i]).catch(() => warmFile(FILES[i], ...had[i]));   // a download breaks off now and then
}

async function warmFile(file, had, from) {
  const r = await fetch(file, { priority: 'low' });
  const id = r.headers.get('ETag') ?? r.headers.get('Last-Modified') ?? r.headers.get('Content-Length');
  if (!r.ok || !id || (had === id && from === 'all')) return r.body?.cancel();
  const list = JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text());
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return;
  const requiredLimits = {};
  for (const [k, v] of Object.entries(list.device.requiredLimits)) if (typeof v === 'number' && k in adapter.limits) requiredLimits[k] = FIREFOX ? /^min/.test(k) ? Math.max(v, adapter.limits[k]) : Math.min(v, adapter.limits[k]) : adapter.limits[k];   // chrome keeps shaders per kind of device, the game asks for all of it
  const gpu = await adapter.requestDevice({ requiredFeatures: list.device.requiredFeatures.filter((f) => adapter.features.has(f)), requiredLimits });
  const groups = list.groups.map((g) => gpu.createBindGroupLayout(g));
  const layouts = list.layouts.map((l) => gpu.createPipelineLayout({ bindGroupLayouts: l.map((g) => (g === null ? null : groups[g])) }));
  let failed = 0, i = had === id ? from : 0, done = i;
  await Promise.all(Array.from({ length: LANES }, async () => { while (i < list.pipes.length) {
    const p = list.pipes[i++], code = (s) => ({ ...s, module: gpu.createShaderModule({ code: list.codes[s.module] }) });
    await gpu.createRenderPipelineAsync({ ...p, layout: layouts[p.layout], vertex: code(p.vertex), ...(p.fragment && { fragment: code(p.fragment) }) }).catch(() => failed++);
    postMessage({ file, id, done: ++done, all: list.pipes.length, from: Math.max(0, i - LANES) });
  } }));
  postMessage({ file, id, done, all: done, from: 'all', log: `[warm] ${file} done, ${failed} failed` });
  gpu.destroy();
}
