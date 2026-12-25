import { analyzerLine } from './analyzer.js';
import { wispList } from './config.js';
import { derive, unhex } from './lock.js';
import { engineEnv, initSettings } from './settings.js';
import { splattershotInput } from './input.js';
import { signIn, writeFiles } from './online.js';
import { currentSave, findSave, storeSave } from './save.js';
import { scene, stopWarm, touch, warm } from './warm.js';

const $ = (q) => document.querySelector(q);
const show = (id) => {
  fail('');
  document.querySelectorAll('.panel').forEach((s) => (s.hidden = s.id !== id));
  document.querySelectorAll('[data-panel]').forEach((b) => b.setAttribute('aria-expanded', b.dataset.panel === id));
};
const say = (t) => ($('#status').textContent = t);
const fail = (t) => ($('#err').textContent = t);
const gb = (n) => (n / 2 ** 30).toFixed(1) + ' GB';
let opfs, engine, done = {};

async function readDone() {
  try { return JSON.parse(await (await (await opfs.getFileHandle('done.json')).getFile()).text()); } catch { return {}; }
}
async function writeDone(v) {
  const w = await (await opfs.getFileHandle('done.json', { create: true })).createWritable();
  await w.write(JSON.stringify((done = v)));
  await w.close();
}
async function wipe() {
  for (const d of ['data', 'packed']) await opfs.removeEntry(d, { recursive: true }).catch(() => {});
  await opfs.removeEntry('done.json').catch(() => {});
  done = {};
}

async function copy(jobs, key) {
  // not awaited: firefox shows a prompt and the copy would sit behind it
  navigator.storage.persist?.();
  const w = new Worker('copy.js', { type: 'module' }), p = $('#prog');
  p.hidden = false;
  say('Reading your files…');
  // speed over the last 20s, small files crawl and big ones fly
  let seen = [];
  const eta = ({ done, total }) => {
    const now = Date.now();
    if (done < seen.at(-1)?.[1]) seen = [];
    seen.push([now, done]);
    while (now - seen[0][0] > 20000) seen.shift();
    const [t, d] = seen[0];
    if (now - t < 3000 || done <= d) return '';
    const s = Math.round(((total - done) * (now - t)) / (done - d) / 1000);
    return ` · about ${Math.floor(s / 60)}m ${s % 60}s left`;
  };
  try {
    return await new Promise((ok, no) => {
      w.onerror = () => no(new Error('copy worker failed to start'));
      w.onmessage = ({ data: d }) => {
        if (d.error) no(new Error(d.error));
        else if (d.finished) ok(d.size);
        else { p.value = d.done; p.max = d.total; say(`Unpacking… ${gb(d.done)} of ${gb(d.total)}${eta(d)}`); }
      };
      w.postMessage({ jobs, key });
    });
  } finally { w.terminate(); p.hidden = true; }
}

const picked = (k) => [...$('#' + k).files];
function refresh() {
  const have = done.ready === true;
  const waiting = ['base', 'update', 'keys'].filter((k) => !picked(k).length);
  const dlc = picked('dlc').length;
  say(have ? `Saved (${gb(done.size)})` : waiting.length === 0 ? `Ready to install${dlc ? ` with ${dlc} DLC` : ''}.` : waiting.length < 3 || dlc ? `Still needed: ${waiting.join(', ')}` : 'Nothing saved yet.');
  $('#menu-play').disabled = !have;
  // started early so Play rarely waits for it
  if (have && navigator.serviceWorker?.controller) { sizes(); engineEarly(); }
  for (const k of ['base', 'update', 'dlc', 'keys']) $(`[data-pick=${k}]`).classList.toggle('got', picked(k).length > 0);
  // dlc is optional
  $('#install').disabled = waiting.length > 0;
}
const asJob = (file) => ({ name: file.name, size: file.size, file });
async function take(jobs) {
  fail('');
  engineEarly();
  document.querySelectorAll('#setup button, .menu button').forEach((b) => (b.disabled = true));
  try {
    await wipe();
    const size = await copy(jobs);
    await writeDone({ from: 'user', ready: true, size });
  } catch (e) { fail(e.message); }
  document.querySelectorAll('#setup button, .menu button').forEach((b) => (b.disabled = false));
  for (const k of ['base', 'update', 'dlc', 'keys', 'folder']) $('#' + k).value = '';
  refresh();
}
document.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => $('#' + b.dataset.pick).click()));
for (const k of ['base', 'update', 'dlc', 'keys']) $('#' + k).onchange = refresh;
$('#install').onclick = () => take(['base', 'update', 'dlc', 'keys'].flatMap(picked).map(asJob));
$('#folder').onchange = () => {
  // keeps img/, exefs/, romfs/ and aoc/ whatever folder above them was picked
  const jobs = picked('folder').map((file) => ({ file, size: file.size, name: file.webkitRelativePath.match(/(?:^|\/)((?:img|exefs|romfs|aoc)\/.*)$/)?.[1] })).filter((j) => j.name);
  take(jobs);
};
for (const id of ['savefile', 'savefolder']) $('#' + id).onchange = async () => {
  const files = picked(id);
  $('#' + id).value = '';
  if (!files.length) return;
  fail('');
  try {
    const save = await findSave(files);
    // a running game would write its own progress over the new save
    if ((await navigator.locks.query()).held.some((l) => l.name === 'splattershot-game')) throw new Error('The game is open in another tab. Close it, then import again.');
    const old = await currentSave(opfs);
    if (old) {
      const box = $('#replace');
      box.returnValue = '';
      box.showModal();
      await new Promise((ok) => box.addEventListener('close', ok, { once: true }));
      if (box.returnValue !== 'yes') return;
      const href = URL.createObjectURL(new Blob([await old.arrayBuffer()]));
      Object.assign(document.createElement('a'), { href, download: 'save.dat' }).click();
      setTimeout(() => URL.revokeObjectURL(href), 60000);
    }
    await storeSave(opfs, save);
    say(`Save imported (${save.webkitRelativePath || save.name}, dated ${new Date(save.lastModified).toLocaleString()}).`);
  } catch (e) { fail(e.message); }
};
$('#menu-play').onclick = () => show('play');
document.querySelectorAll('[data-panel]').forEach((b) => (b.onclick = () => show(b.dataset.panel)));
$('#menu-settings').onclick = initSettings(() => engine);
$('#menu-wipe').onclick = () => { $('#confirm').returnValue = ''; $('#confirm').showModal(); };
$('#confirm').onclose = async () => {
  if ($('#confirm').returnValue !== 'yes' || !opfs) return;
  fail('');
  await wipe();
  location.reload();
};
document.querySelectorAll('.opt').forEach((b) => (b.onclick = () => launch(b.dataset.online)));

function unlock(host) {
  show('unlock');
  say('This site has the game files already.');
  $('[data-panel=setup]').hidden = true;
  $('#unlockForm').onsubmit = async (e) => {
    e.preventDefault();
    fail('');
    $('#go').disabled = true;
    try {
      const { key, check } = await derive($('#pass').value, unhex(host.salt));
      if (check !== host.check) throw new Error('Wrong passphrase.');
      // keeps half-copied files from this same lock so a reload resumes
      if (done.id !== host.salt) { await wipe(); await writeDone({ from: 'host', id: host.salt, ready: false }); }
      const url = (f) => new URL('for_ubg/gamedata/' + f, location.href).href;
      const size = await copy(host.files.map((f) => ({ name: f.name, size: f.size, nonce: f.nonce, url: url(f.stored) })), key);
      await writeDone({ from: 'host', id: host.salt, ready: true, size });
      launch('');
    } catch (x) { fail(x.message); $('#go').disabled = false; }
  };
}

// the engine would ask for these one request at a time (a minute of boot), so list them all once
let sized;
const sizes = () => (sized ??= (async () => {
  const data = await opfs.getDirectoryHandle('data');
  if (await data.getFileHandle('sizes.txt').then((h) => h.getFile()).then((f) => f.size, () => 0)) return;
  const names = (await (await (await data.getFileHandle('manifest.txt')).getFile()).text()).split('\n').filter(Boolean);
  const dirs = new Map();
  const walk = async (name) => {
    const parts = name.split('/');
    let d = data, p = '';
    for (const part of parts.slice(0, -1)) {
      p += part + '/';
      if (!dirs.has(p)) dirs.set(p, d.getDirectoryHandle(part));
      d = await dirs.get(p);
    }
    return d.getFileHandle(parts.at(-1));
  };
  const out = [];
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let n; (n = names.pop()); ) {
      out.push(`${(await (await walk(n)).getFile()).size} ${n}\n`);
    }
  }));
  const w = await (await data.getFileHandle('sizes.txt', { create: true })).createWritable();
  await w.write(out.join(''));
  await w.close();
})().catch((e) => { sized = null; console.warn('sizes', e); }));

// cloudflare caches .bin files and nothing else we have that is big. servers that do not know the name get the plain one
async function big(name, o) {
  const r = await fetch(name + '.bin', { cache: 'no-cache', ...o });
  return r.ok ? r : fetch(name, { cache: 'no-cache', ...o });
}

let code;
const engineCode = () => (code ??= (async () => {
  const r = await big('splattershot.wasm');
  if (!r.ok) throw new Error(`the server answered ${r.status}`);
  return /^application\/wasm/.test(r.headers.get('Content-Type')) ? WebAssembly.compileStreaming(r) : WebAssembly.compile(await r.arrayBuffer());
})().catch((e) => { code = null; throw e; }));
const engineEarly = () => { if (navigator.serviceWorker?.controller && crossOriginIsolated) engineCode().catch(() => {}); };

function readsBack() {
  const asked = new URLSearchParams(location.search).get('ship');
  if (asked) return asked === '1';
  return /Firefox\//.test(navigator.userAgent);
}

// frames arrive as raw pixels from the render worker, drawn on a second canvas over the input one
// willReadFrequently keeps it off firefox's gpu thread, which webgpu needs all of: pasting there took 5 ms a frame
function showSentPictures(view) {
  const screen2d = view.getContext('2d', { alpha: false, willReadFrequently: true });
  let next;
  const paint = () => {
    const { frame, w, h, worker } = next;
    next = null;
    screen2d.putImageData(new ImageData(new Uint8ClampedArray(frame), w, h), 0, 0);
    view.hidden = false;
    worker.postMessage({ back: frame, late: 0 }, [frame]);
  };
  window.Worker = class extends Worker {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', ({ data: d }) => {
        if (!d?.frame) return;
        if (next) this.postMessage({ back: next.frame, late: 1 }, [next.frame]);
        else requestAnimationFrame(paint);
        next = { ...d, worker: this };
      });
    }
  };
}

let starting;
const launch = (online) => (starting ??= start(online).finally(() => (starting = null)));
async function start(online) {
  fail('');
  if (!navigator.serviceWorker?.controller || !crossOriginIsolated) return fail('Reload the page once, then press Play again.');
  if (!(await fetch('splattershot.js', { method: 'HEAD' })).ok) return fail('Your files are saved, but the game engine is not built yet.');
  const gpu = await navigator.gpu?.requestAdapter();
  if (!gpu) return fail('This browser has no WebGPU. See dom.webgpu.enabled in about:config.');
  // fingerprint protection fakes the bare-minimum gpu, and the game just draws black on that
  if (gpu.limits.maxSampledTexturesPerShaderStage <= 16) return fail('Your browser is hiding your GPU. Turn off privacy.resistFingerprinting in about:config.');
  let net;
  if (online) {
    say('Signing in…');
    try { net = await signIn(online); } catch (e) { say(`Saved (${gb(done.size)})`); return fail(e.message); }
  }
  await sizes();
  say('Loading the game engine…');
  let compiled;
  try { compiled = await engineCode(); } catch (e) { return fail(`The game engine did not load: ${e.message}`); } finally { say(`Saved (${gb(done.size)})`); }
  early.abort();   // the engine loads the pack itself if it is not here yet
  $('#ui').hidden = true; $('#game').hidden = false;
  setTimeout(stopWarm, 20000);   // in case the line below never comes
  for (const e of ['keydown', 'mousemove', 'mousedown']) addEventListener(e, touch, true);
  const log = (t) => {
    const perf = /^\[dawn\] perf #.* (\d+) draws/.exec(t);
    if (perf) scene(+perf[1]);
    if (analyzerLine(t)) return;
    if (t.includes('[dawn] precompiling')) stopWarm();   // the game builds its own from here, until then the driver would sit idle
    console.log(t);
    if (!t.includes('[dawn] device lost')) return;
    $('#game').hidden = true; $('#ui').hidden = false;
    fail(/memory/i.test(t) ? 'Your graphics card ran out of memory. Close other games and programs, then reload the page.' : 'The browser lost the graphics card. Reload the page to play on.');
  };
  navigator.locks.request('splattershot-game', { mode: 'shared' }, () => new Promise(() => {}));
  const s = document.createElement('script');
  s.src = 'splattershot.js';
  const ship = readsBack();
  if (ship) showSentPictures($('#view'));
  s.onload = async () => {
    try {
      engine = await new Promise((ok, no) => window.createSplattershot({ canvas: $('#canvas'), print: log, printErr: log, preRun: [(m) => Object.assign(m.ENV, engineEnv(), { SPLATTERSHOT_ONLINE: online, SPLATTERSHOT_BROWSER: navigator.userAgent.slice(0, 500), SPLATTERSHOT_SHIP_FRAMES: ship ? '1' : '0' }, net?.env)],
        instantiateWasm(imports, use) { WebAssembly.instantiate(compiled, imports).then((i) => use(i, compiled), no); return {}; },
        shaderWait(left) { $('#wait').hidden = !left; $('#wait b').textContent = left; },
        // the engine's file system only exists from here, and main() has not run yet
        onRuntimeInitialized() { if (net) writeFiles(this.FS, net.files); } }).then(ok, no));
    } catch (e) {
      $('#game').hidden = true; $('#ui').hidden = false;
      return fail(e instanceof RangeError || typeof e === 'string' ? 'The browser could not set aside memory for the game. Close other tabs and programs, then reload the page.' : `The game engine did not start: ${e.message}`);
    }
    splattershotInput(engine, $('#canvas'), touch);
  };
  document.head.append(s);
}

async function offerPack() {
  say('Packing the shaders…');
  const { packCache } = await import('./pack.js');
  const p = await packCache(opfs);
  if (!p) return say('No shaders to pack yet. Play first, then open this page again.');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(p.blob), download: p.name, textContent: p.name });
  say(`${p.count} programs, ${(p.blob.size / 2 ** 20).toFixed(1)} MB. Put this file next to splattershot.js: `);
  $('#status').append(a);
  a.click();
}

// left where site_fetch in spirv.c looks first, with the same id in front. firefox does not cache a file this big
const early = new AbortController();
async function earlyPack() {
  const dir = await opfs.getDirectoryHandle('splattershot-cache', { create: true }), name = `shaders-${/^win/i.test(navigator.platform) ? 4 : 0}.pack`;
  const size = (n) => dir.getFileHandle(n).then((h) => h.getFile()).then((f) => f.size, () => 0);
  if (await size('shaders.id') || await size(name)) return;
  const from = new URL(name, location.href).href, head = await wholePack(from, { method: 'HEAD' }), r = await wholePack(from, { priority: 'low', signal: early.signal });
  if (!head.ok || !r.ok) return;
  let id = 5381;
  for (const c of ['etag', 'last-modified', 'content-length'].map((n) => head.headers.get(n)).join()) id = (Math.imul(id, 33) ^ c.charCodeAt(0)) >>> 0;
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(Uint32Array.of(id));
  await r.body.pipeTo(w, { signal: early.signal });
}

async function wisps() {
  const r = await fetch('for_ubg/wisp.txt', { cache: 'no-store' });
  const list = r.ok ? wispList(await r.text()) : [];
  window.COBALT_WISP_URLS = [];
  if (window.CobaltIframe) Object.assign(window.CobaltIframe, { wispUrl: list[0] ?? '', wispUrls: list });
}

(async () => {
  if (!window.isSecureContext) return say('Open this page over https (or from localhost).');
  try {
    opfs = await navigator.storage.getDirectory();
    done = await readDone();
    if (new URLSearchParams(location.search).get('pack') === '1') return await offerPack();
    earlyPack().catch(() => {});
    warm((n, all) => { $('#warm').hidden = n === all; $('#warm').textContent = `Preparing graphics for a faster first start: ${n} of ${all}. You can play any time.`; }).catch((e) => console.warn('warm', e));
    await wisps();
    const r = await fetch('for_ubg/gamedata/files.json', { cache: 'no-store' });
    if (r.ok) {
      const host = await r.json();
      if (done.id === host.salt && done.ready) { show('unlock'); $('#unlockForm').hidden = true; say('Your game files are here.'); return launch(''); }
      return unlock(host);
    }
    refresh();
    show(done.ready === true ? 'play' : 'setup');
  } catch (e) { fail(e.message); }
})();
