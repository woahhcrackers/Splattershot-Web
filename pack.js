const INDEX = 0x31504b53, SITE = 0x314b5053, HEAD = 16, ENTRY = 24;
const TEXT = 0, PROGRAMS = 1, PIPES = 2;

const u64 = (n) => BigInt.asUintN(64, n);
function checksum(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  let h = 0xcbf29ce484222325n ^ BigInt(b.length), i = 0;
  for (; i + 8 <= b.length; i += 8) { h = u64((h ^ v.getBigUint64(i, true)) * 0x100000001b3n); h ^= h >> 29n; }
  for (; i < b.length; i++) h = u64((h ^ BigInt(b[i])) * 0x100000001b3n);
  return h;
}
const deflate = async (b) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

export async function pack({ index, texts, programs, pipes }) {
  const v = new DataView(index.buffer, index.byteOffset, index.length);
  if (index.length < HEAD || v.getUint32(0, true) !== INDEX || v.getUint32(4, true) !== ENTRY) return null;
  const build = v.getBigUint64(8, true), found = new Map();
  for (let at = HEAD; at + ENTRY <= index.length; at += ENTRY) {
    const off = v.getUint32(at + 16, true), len = v.getUint32(at + 20, true);
    if (!len) found.delete(v.getBigUint64(at, true));
    else if (off + len <= texts.length) found.set(v.getBigUint64(at, true), [v.getBigUint64(at + 8, true), texts.subarray(off, off + len)]);
  }
  const parts = [[0n, PROGRAMS, programs], [0n, PIPES, pipes]];
  for (const [key, [sum, data]] of found) if (checksum(data) === sum) parts.push([key ^ build, TEXT, data]);
  if (parts.length === 2) return null;
  const head = new DataView(new ArrayBuffer(HEAD + parts.length * ENTRY)), out = [head];
  head.setUint32(0, SITE, true); head.setUint32(4, parts.length, true); head.setBigUint64(8, build, true);
  let at = HEAD, size = head.byteLength;
  for (const [key, kind, data] of parts) {
    const z = await deflate(data);
    head.setBigUint64(at, key, true);
    [kind, size, z.length, data.length].forEach((n, i) => head.setUint32(at + 8 + i * 4, n, true));
    out.push(z); at += ENTRY; size += z.length;
  }
  return { name: `shaders-${build & 7n}.pack`, count: parts.length - 2, blob: new Blob(out) };
}

export async function packCache(root) {
  const dir = await root.getDirectoryHandle('splattershot-cache').catch(() => null);
  const read = async (name) => new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer());
  const files = dir && await Promise.all(['programs.idx', 'programs.pak', 'dawn_programs.bin', 'dawn_pipes.bin'].map(read)).catch((e) => { if (e.name !== 'NotFoundError') throw e; });
  return files ? pack({ index: files[0], texts: files[1], programs: files[2], pipes: files[3] }) : null;
}
