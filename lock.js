export const CHUNK = 1 << 24;
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

export async function derive(pass, salt) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, raw, 512);
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-CTR', false, ['encrypt']);
  return { key, check: hex(bits.slice(32)) };
}

// ctr mode, so this both locks and unlocks; offset has to be a multiple of 16
export async function crypt(key, nonce, offset, bytes) {
  const counter = new Uint8Array(16);
  counter.set(nonce);
  new DataView(counter.buffer).setBigUint64(8, BigInt(offset / 16));
  return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 64 }, key, bytes));
}

// network streams hand out any size they like, this evens them out
export async function* blocks(stream, size = CHUNK) {
  const buf = new Uint8Array(size);
  let n = 0;
  for await (let part of stream) {
    while (part.length) {
      const take = Math.min(size - n, part.length);
      buf.set(part.subarray(0, take), n);
      part = part.subarray(take);
      if ((n += take) === size) { yield buf; n = 0; }
    }
  }
  if (n) yield buf.subarray(0, n);
}
