// service worker: serves the engine's data/ requests out of opfs, and adds coop/coep for static hosts
async function stored(request, path) {
  let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('data');
  const parts = path.split('/').map(decodeURIComponent).filter(Boolean);
  for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
  let file = await (await dir.getFileHandle(parts.at(-1))).getFile();
  const range = /bytes=(\d+)-(\d*)/.exec(request.headers.get('Range') ?? '');
  const from = range ? +range[1] : 0, to = range?.[2] ? Math.min(+range[2] + 1, file.size) : file.size;
  const headers = { 'Accept-Ranges': 'bytes', 'Content-Type': 'application/octet-stream', 'Content-Length': String(Math.max(0, to - from)) };
  if (range) headers['Content-Range'] = `bytes ${from}-${to - 1}/${file.size}`;
  return new Response(request.method === 'HEAD' ? null : file.slice(from, to), { status: range ? 206 : 200, headers });
}

// chrome swaps texture components itself, so its shaders have other names and a pack of their own
const packFor = async (url) => (!/Firefox\//.test(navigator.userAgent) && (await navigator.gpu?.requestAdapter())?.features.has('texture-component-swizzle') ? url.replace(/shaders-\d/, 'shaders-c') : url);
// a pack lies on the server in 20 mb pieces, listed in a .json next to it. o.hold keeps the service worker alive until the last one
async function wholePack(url, o = {}) {
  url = await packFor(url);
  const opt = { ...o, cache: 'no-cache' }, list = await fetch(url.replace(/pack$/, 'json'), { cache: 'no-cache' });
  if (!list.ok) return fetch(url + '.bin', opt).then((r) => (r.ok ? r : fetch(url, opt)));
  const { id, size, parts } = await list.json();
  const headers = { ETag: `"${id}"`, 'Content-Length': String(size), 'Content-Type': 'application/octet-stream' };
  if (o.method === 'HEAD') return new Response(null, { headers });
  const { readable, writable } = new TransformStream();
  const all = (async () => {
    for (const p of parts) {
      const r = await fetch(new URL(p, url), { priority: o.priority, signal: o.signal });
      if (!r.ok) throw new Error(`${p}: ${r.status}`);
      await r.body.pipeTo(writable, { preventClose: true });
    }
    await writable.close();
  })().catch((e) => writable.abort(e).catch(() => {}));
  o.hold?.(all);
  return new Response(readable, { headers });
}
if (typeof window === 'undefined') {
  addEventListener('install', () => skipWaiting());
  addEventListener('activate', (e) => e.waitUntil(clients.claim()));
  addEventListener('fetch', (e) => {
    if (e.request.cache === 'only-if-cached' && e.request.mode !== 'same-origin') return;
    if (/\.wasm(\.bin)?($|\?)/.test(e.request.url)) return;
    const data = new URL('data/', registration.scope).href;
    if (e.request.url.startsWith(data)) {
      return e.respondWith(stored(e.request, e.request.url.slice(data.length)).catch(() => new Response(null, { status: 404 })));
    }
    // cloudflare tells browsers to keep files for four hours, and an old script does not fit a new engine
    const { mode, cache, destination, url } = e.request;
    // the engine's threads load the script the page has just asked for, one after another
    const thread = destination === 'worker' && url.endsWith('/splattershot.js');
    const own = mode !== 'navigate' && cache === 'default' && !thread && url.startsWith(registration.scope);
    const pack = own && url.endsWith('.pack');
    const get = () => fetch(e.request, own ? { cache: 'no-cache' } : {});
    const got = pack ? wholePack(url, { method: e.request.method, hold: (p) => e.waitUntil(p) }).then((r) => (r.ok ? r : get())) : get();
    e.respondWith(got.then((r) => {
      if (!r.status) return r;
      const h = new Headers(r.headers);
      h.set('Cross-Origin-Opener-Policy', 'same-origin');
      h.set('Cross-Origin-Embedder-Policy', 'require-corp');
      return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
    }));
  });
} else if (navigator.serviceWorker) {
  navigator.serviceWorker.register(document.currentScript.src)
    .then(() => navigator.serviceWorker.ready)
    .then(() => { if (!crossOriginIsolated && !sessionStorage.coi) { sessionStorage.coi = 1; location.reload(); } });
}
