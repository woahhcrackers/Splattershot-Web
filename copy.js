// fills opfs data/ (the folder the engine reads) from .nsp / .xci files or an already unpacked folder
import { blocks, crypt, unhex } from './lock.js';
import { unpack, parseKeys, chunks, nsoImage } from './nsp.js';

const made = new Map();
function dirFor(root, parts) {
  if (!parts.length) return root;
  const id = [root.name, ...parts].join('/');
  if (!made.has(id)) made.set(id, (async () => (await dirFor(root, parts.slice(0, -1))).getDirectoryHandle(parts.at(-1), { create: true }))());
  return made.get(id);
}
async function put(root, name, size, source, tick) {
  const parts = name.split('/');
  const h = await (await dirFor(root, parts.slice(0, -1))).getFileHandle(parts.at(-1), { create: true });
  const out = await h.createSyncAccessHandle().finally(() => h);
  try {
    // writes are sequential, so a full size means a finished file
    if (out.getSize() === size) return tick(size);
    out.truncate(0);
    let at = 0;
    for await (const b of source()) { out.write(b, { at }); at += b.length; tick(b.length); }
    if (at !== size) throw new Error(`${name}: got ${at} of ${size} bytes`);
  } finally { out.close(); }
}

// jobs: [{ name, size, file | url + nonce }]
onmessage = async ({ data: { jobs, key } }) => {
  try {
    const opfs = await navigator.storage.getDirectory();
    let done = 0, total = 0, last = 0;
    const tick = (n) => { done += n; if (Date.now() - last > 200) { last = Date.now(); postMessage({ done, total }); } };

    // a locked site's files are downloaded and unlocked first, then treated like picked ones
    if (key) {
      const packed = await opfs.getDirectoryHandle('packed', { create: true });
      total = jobs.reduce((s, j) => s + j.size, 0);
      for (const j of jobs) {
        await put(packed, j.name, j.size, async function* () {
          const r = await fetch(j.url);
          if (!r.ok) throw new Error(`${j.url}: ${r.status}`);
          let at = 0;
          for await (const b of blocks(r.body)) { yield await crypt(key, unhex(j.nonce), at, b); at += b.length; }
        }, tick);
        j.file = await (await packed.getFileHandle(j.name)).getFile();
      }
      done = 0;
    }

    let entries;
    const dumps = jobs.filter((j) => /\.(nsp|xci)$/i.test(j.name));
    if (dumps.length) {
      const read = (name) => jobs.find((j) => j.name.toLowerCase() === name)?.file.text() ?? '';
      const keys = parseKeys(await read('prod.keys'));
      entries = await unpack(dumps.map((j) => j.file), keys, parseKeys(await read('title.keys')));
      entries = entries.map((e) => ({ name: e.name, size: e.size, source: () => chunks(e) }));
    } else {
      entries = [];
      for (const j of jobs) {
        if (!j.name.startsWith('exefs/')) { entries.push({ name: j.name, size: j.size, source: () => blocks(j.file.stream()) }); continue; }
        // other dumpers leave the programs packed, the engine wants them as flat images
        const part = /^exefs\/(main|sdk)$/.exec(j.name)?.[1];
        if (!part || jobs.some((o) => o.name === `img/${part}.bin`)) continue;
        const img = nsoImage(new Uint8Array(await j.file.arrayBuffer()));
        entries.push({ name: `img/${part}.bin`, size: img.length, source: async function* () { yield img; } });
      }
    }
    for (const need of ['img/main.bin', 'img/sdk.bin'])
      if (!entries.some((e) => e.name === need)) throw new Error(`missing ${need}: pick the folder holding romfs and exefs (or img)`);
    if (!entries.some((e) => e.name.startsWith('romfs/'))) throw new Error('missing romfs: pick the folder that holds it');

    total = entries.reduce((s, e) => s + e.size, 0);
    const { quota, usage } = await navigator.storage.estimate();
    if (quota - usage < total) throw new Error(`Not enough browser storage: needs ${(total / 2 ** 30).toFixed(1)} GB.`);
    const data = await opfs.getDirectoryHandle('data', { create: true });
    // thousands of small files, so several go at once
    const queue = [...new Map(entries.map((e) => [e.name, e])).values()];
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let e; (e = queue.shift()); ) await put(data, e.name, e.size, e.source, tick).catch((x) => { queue.length = 0; throw x; });
    }));
    const list = new TextEncoder().encode(entries.map((e) => e.name + '\n').join(''));
    await data.removeEntry('sizes.txt').catch(() => {});
    await put(data, 'manifest.txt', list.length, async function* () { yield list; }, () => {});
    if (key) await opfs.removeEntry('packed', { recursive: true });
    if (entries.some((e) => e.name.startsWith('userdata/'))) await opfs.removeEntry('splattershot-save', { recursive: true }).catch(() => {});
    postMessage({ finished: true, size: total });
  } catch (e) { postMessage({ error: e.message }); }
};
