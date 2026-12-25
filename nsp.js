// reads the player's own .nsp and .xci files in the browser and lists what the engine needs, like tools/extract does on pc
const CHUNK = 4 << 20;
const hex = (s) => Uint8Array.from(s.match(/../g), (b) => parseInt(b, 16));
const hexOf = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const bytes = async (blob, at, n) => new Uint8Array(await blob.slice(at, at + n).arrayBuffer());
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u32 = (b, o) => view(b).getUint32(o, true);
const u64 = (b, o) => Number(view(b).getBigUint64(o, true));
const text = (b) => new TextDecoder().decode(b);

export function parseKeys(...texts) {
  const keys = {};
  for (const m of texts.join('\n').matchAll(/^\s*([0-9a-z_]+)\s*=\s*([0-9a-f]+)\s*$/gim)) keys[m[1].toLowerCase()] = hex(m[2]);
  return keys;
}

// webcrypto has no ecb, but one cbc block with a zero iv is the same thing
const zero = new Uint8Array(16);
const cbcKey = (k) => crypto.subtle.importKey('raw', k, 'AES-CBC', false, ['encrypt', 'decrypt']);
const cbc = async (op, k, iv, data) => new Uint8Array(await crypto.subtle[op]({ name: 'AES-CBC', iv }, k, data));
const encBlock = async (k, b) => (await cbc('encrypt', k, zero, b)).slice(0, 16);
async function decBlock(k, b) {
  const pad = await cbc('encrypt', k, b, new Uint8Array(0));
  return cbc('decrypt', k, zero, new Uint8Array([...b, ...pad]));
}
async function ecbDecrypt(key, data) {
  const k = await cbcKey(key), out = new Uint8Array(data.length);
  for (let o = 0; o < data.length; o += 16) out.set(await decBlock(k, data.slice(o, o + 16)), o);
  return out;
}
// nintendo's xts: 0x200 byte sectors, big endian sector number
async function xtsDecrypt(key, data) {
  const k1 = await cbcKey(key.slice(0, 16)), k2 = await cbcKey(key.slice(16, 32)), out = new Uint8Array(data.length);
  for (let s = 0; s * 512 < data.length; s++) {
    const n = new Uint8Array(16);
    view(n).setUint32(12, s);
    const t = await encBlock(k2, n);
    for (let o = s * 512; o < (s + 1) * 512; o += 16) {
      const p = await decBlock(k1, t.map((x, i) => data[o + i] ^ x));
      out.set(p.map((x, i) => x ^ t[i]), o);
      let carry = 0;
      for (let i = 0; i < 16; i++) { const v = (t[i] << 1) | carry; carry = v >> 8; t[i] = v; }
      if (carry) t[0] ^= 0x87;
    }
  }
  return out;
}

// a cartridge's HFS0 is the same list with a hash after each entry
async function pfs0(read, magic = 'PFS0') {
  const h = await read(0, 16), row = magic === 'HFS0' ? 64 : 24;
  if (text(h.slice(0, 4)) !== magic) throw new Error('not a readable .nsp or .xci');
  const n = u32(h, 4), strings = u32(h, 8), head = await read(16, n * row + strings), base = 16 + head.length;
  return Array.from({ length: n }, (_, i) => {
    const name = head.slice(n * row + u32(head, i * row + 16));
    return { name: text(name.slice(0, name.indexOf(0))), at: base + u64(head, i * row), size: u64(head, i * row + 8) };
  });
}

// the ncas and tickets of a dump, told apart by content and not by file name
export async function contents(blob) {
  // some dumpers put the 0x1000 byte key area in front of the cartridge image
  for (const start of [0, 0x1000]) {
    const h = await bytes(blob, start + 0x100, 0x40);
    if (h.length < 0x40 || text(h.slice(0, 4)) !== 'HEAD') continue;
    const list = async (at) => (await pfs0((o, n) => bytes(blob, at + o, n), 'HFS0')).map((f) => ({ ...f, at: at + f.at }));
    const secure = (await list(start + u64(h, 0x30))).find((f) => f.name === 'secure');
    if (!secure) throw new Error('this .xci has no secure partition');
    return list(secure.at);
  }
  return pfs0((o, n) => bytes(blob, o, n));
}

// aes-ctr over one nca section; offsets are from the section start, gen overrides the counter's middle word
function ctr(blob, ncaAt, secAt, key, fsh) {
  return async (off, len, gen) => {
    const abs = secAt + off, from = abs - (abs % 16), data = await bytes(blob, ncaAt + from, abs - from + len);
    if (data.length !== abs - from + len) throw new Error('file is cut short');
    if (!key) return data.subarray(abs - from);
    const iv = new Uint8Array(16), v = view(iv);
    v.setUint32(0, u32(fsh, 0x144));
    v.setUint32(4, gen ?? u32(fsh, 0x140));
    v.setBigUint64(8, BigInt(from / 16));
    const plain = await crypto.subtle.decrypt({ name: 'AES-CTR', counter: iv, length: 64 }, key, data);
    return new Uint8Array(plain, abs - from);
  };
}

// nintendo's bucket tree: one index block, then blocks of entries
async function table(read, at, size, stride, parse) {
  const raw = await read(at, size), sets = u32(raw, 4), out = [];
  for (let s = 1; s <= sets; s++) {
    const o = s * 0x4000;
    for (let i = 0; i < u32(raw, o + 4); i++) out.push(parse(raw, o + 16 + i * stride));
  }
  return { entries: out, end: u64(raw, 8) };
}
// splits a read across the entries that cover it
function ranged(entries, end, one) {
  return async (off, len) => {
    const out = new Uint8Array(len), pieces = [];
    let lo = 0, hi = entries.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (entries[m].at <= off) lo = m; else hi = m - 1; }
    for (let i = lo, done = 0; done < len; i++) {
      const e = entries[i], next = entries[i + 1]?.at ?? end, at = off + done;
      const n = Math.min(len - done, next - at);
      if (!(n > 0)) throw new Error('read outside the patch tables');
      const to = done;
      pieces.push(one(e, at, n).then((b) => out.set(b, to)));
      done += n;
    }
    await Promise.all(pieces);
    return out;
  };
}

async function openNca(blob, file, keys, titleKeys) {
  if (!keys.header_key) throw new Error('prod.keys has no header_key');
  const h = await xtsDecrypt(keys.header_key, await bytes(blob, file.at, 0xc00));
  if (text(h.slice(0x200, 0x204)) !== 'NCA3') throw new Error('cannot read the game (wrong prod.keys?)');
  const gen = Math.max(h[0x206], h[0x220], 1) - 1, suffix = gen.toString(16).padStart(2, '0');
  const rights = hexOf(h.slice(0x230, 0x240));
  const sectionKey = async () => {
    let raw;
    if (/^0+$/.test(rights)) {
      const kek = keys[`key_area_key_${['application', 'ocean', 'system'][h[0x207]]}_${suffix}`];
      if (!kek) throw new Error(`prod.keys is too old (missing generation ${suffix})`);
      raw = (await ecbDecrypt(kek, h.slice(0x300, 0x340))).slice(32, 48);
    } else {
      const kek = keys[`titlekek_${suffix}`], wrapped = titleKeys[rights];
      if (!kek || !wrapped) throw new Error('missing title key (add title.keys)');
      raw = await ecbDecrypt(kek, wrapped);
    }
    return crypto.subtle.importKey('raw', raw, 'AES-CTR', false, ['decrypt']);
  };
  const sections = [0, 1, 2, 3].map((i) => {
    const start = u32(h, 0x240 + i * 16) * 0x200;
    return start && { at: start, fsh: h.slice(0x400 + i * 0x200, 0x600 + i * 0x200) };
  });
  return {
    type: h[0x205], id: hexOf(h.slice(0x210, 0x218).reverse()).toUpperCase(), sections,
    patch: sections.some((s) => s && s.fsh[4] === 4),
    async open(i, base) {
      const { at, fsh } = sections[i];
      if (u64(fsh, 0x188) || u64(fsh, 0x150)) throw new Error('compressed or sparse game files are not supported');
      const key = fsh[4] === 1 ? null : await sectionKey();
      let read = ctr(blob, file.at, at, key, fsh);
      if (fsh[4] === 4) {
        // an update: part of its data is its own, the rest is borrowed from the base game
        const ex = await table(read, u64(fsh, 0x120), u64(fsh, 0x128), 16, (b, o) => ({ at: u64(b, o), gen: u32(b, o + 12) }));
        const plain = read, exEnd = u64(fsh, 0x120);
        ex.entries.push({ at: exEnd, gen: u32(fsh, 0x140) });
        const own = ranged(ex.entries, Infinity, (e, o, n) => plain(o, n, e.gen));
        const map = await table(own, u64(fsh, 0x100), u64(fsh, 0x108), 20, (b, o) => ({ at: u64(b, o), from: u64(b, o + 8), patch: u32(b, o + 16) }));
        if (!base) throw new Error('the update needs the base game');
        read = ranged(map.entries, map.end, (e, o, n) => (e.patch ? own : base)(e.from + (o - e.at), n));
      } else if (fsh[4] !== 1 && fsh[4] !== 3) throw new Error(`unknown encryption ${fsh[4]}`);
      // skip the hash layers in front of the real data
      const data = fsh[3] === 3 ? u64(fsh, 0x90) : u64(fsh, 0x30 + (u32(fsh, 0x2c) - 1) * 16);
      return { raw: read, data: (o, n) => read(data + o, n) };
    },
  };
}

async function romfs(read, prefix) {
  const h = await read(0, 0x50), dirs = await read(u64(h, 0x18), u64(h, 0x20)), files = await read(u64(h, 0x38), u64(h, 0x40)), base = u64(h, 0x48);
  const out = [], none = 0xffffffff, name = (t, o, head) => text(t.slice(o + head, o + head + u32(t, o + head - 4)));
  const walk = (d, path) => {
    for (let f = u32(dirs, d + 12); f !== none; f = u32(files, f + 4)) {
      const at = base + u64(files, f + 8), size = u64(files, f + 16);
      out.push({ name: path + name(files, f, 32), size, read: (o, n) => read(at + o, n) });
    }
    for (let c = u32(dirs, d + 8); c !== none; c = u32(dirs, c + 4)) walk(c, path + name(dirs, c, 24) + '/');
  };
  walk(0, prefix);
  return out;
}

function lz4(src, size) {
  const out = new Uint8Array(size);
  const more = (n) => { if (n === 15) { let b; do { b = src[i++]; n += b; } while (b === 255); } return n; };
  let i = 0, o = 0;
  while (i < src.length) {
    const token = src[i++], lit = more(token >> 4);
    out.set(src.subarray(i, i + lit), o); i += lit; o += lit;
    if (i >= src.length) break;
    const back = src[i] | (src[i + 1] << 8); i += 2;
    for (let n = more(token & 15) + 4; n > 0; n--, o++) out[o] = out[o - back];
  }
  if (o !== size) throw new Error('bad compressed program');
  return out;
}
// the engine loads each program as one flat memory image
export function nsoImage(nso) {
  if (text(nso.slice(0, 4)) !== 'NSO0') throw new Error('not an NSO');
  const flags = u32(nso, 12);
  const segs = [0, 1, 2].map((i) => {
    const from = u32(nso, 0x10 + i * 16), to = u32(nso, 0x14 + i * 16), size = u32(nso, 0x18 + i * 16);
    const raw = nso.subarray(from, from + u32(nso, 0x60 + i * 4));
    return { to, data: flags & (1 << i) ? lz4(raw, size) : raw };
  });
  const out = new Uint8Array(Math.max(...segs.map((s) => s.to + s.data.length)));
  for (const s of segs) out.set(s.data, s.to);
  return out;
}

// blobs: base, update and dlc .nsp or .xci files. returns [{ name, size, read(offset, length) }] in the data/ folder layout
export async function unpack(blobs, keys, titleKeys = {}) {
  const wrapped = { ...titleKeys }, ncas = [];
  for (const blob of blobs) {
    const list = await contents(blob);
    for (const t of list.filter((f) => f.name.endsWith('.tik'))) {
      const b = await bytes(blob, t.at, 0x2b0);
      wrapped[hexOf(b.slice(0x2a0, 0x2b0))] = b.slice(0x180, 0x190);
    }
    for (const f of list.filter((f) => f.name.endsWith('.nca'))) ncas.push(await openNca(blob, f, keys, wrapped));
  }
  const programs = ncas.filter((n) => n.type === 0);
  const base = programs.find((n) => !n.patch);
  const patch = programs.filter((n) => n.patch).at(-1);
  if (!base) throw new Error('add the base game (.nsp or .xci)');
  if (!patch) throw new Error('add the update (.nsp or .xci)');

  const out = [];
  const exefs = await (patch ?? base).open(0);
  for (const f of await pfs0(exefs.data)) {
    if (f.name !== 'main' && f.name !== 'sdk') continue;
    const img = nsoImage(await exefs.data(f.at, f.size));
    out.push({ name: `img/${f.name}.bin`, size: img.length, read: async (o, n) => img.subarray(o, o + n) });
  }
  const under = (await base.open(1)).raw;
  out.push(...(await romfs((await patch.open(1, under)).data, 'romfs/')));
  const addOns = (BigInt('0x' + base.id) & ~0x1fffn) | 0x1000n;
  for (const d of ncas.filter((n) => (n.type === 4 || n.type === 5) && (BigInt('0x' + n.id) & ~0xfffn) === addOns))
    out.push(...(await romfs((await d.open(0)).data, `aoc/${d.id}/romfs/`)));
  return out;
}

export async function* chunks(entry) {
  for (let o = 0; o < entry.size; o += CHUNK) yield await entry.read(o, Math.min(CHUNK, entry.size - o));
}
