// puts the port's credits on the title card and under the logos, in the player's own copy as it is served
const CARD_TEXT = {
  T_Msg_04: { text: 'WOAHHCRACKERS AND SLQNT PRESENTS', box: [1200, 70], font: [36, 53] },
  T_Msg_05: { text: 'SPLATTERSHOT\nSPLATOON 2 WEB', box: [1000, 220], font: [60, 88.2] },
};

// pane: [picture height before, after], tex: pictures that get the line. the line goes in each one's unused bottom rows
const logo = (panes, ...tex) => ({ panes, tex });
const EDITS = {
  Tut_TutorialPicture_00: { text: CARD_TEXT },
  Plz_Title_00: logo({ P_Logo_00: [193, 240] }, 'Logo_00^w'),
  Plz_Title_01: logo({ P_Logo_00: [193, 240], P_Logo_01: [279, 324] }, 'Logo_00^w', 'LogoSpecial^w'),
  Msn_Clear_00: logo({ P_Logo_00: [139, 168] }, 'MissionLogo_00^w'),
};
const editFor = (path) => EDITS[/^romfs\/Layout\/(\w+)\.Nin_NX_NVN\.szs$/.exec(path)?.[1]];

// switch textures are stored in tiles, this is where byte x of row y lands
function swizzled(x, y, gobsWide, blockGobs) {
  const rows = 8 * blockGobs;
  return Math.floor(y / rows) * 512 * blockGobs * gobsWide + (x >> 6) * 512 * blockGobs + ((y % rows) >> 3) * 512
    + ((x & 63) >> 5) * 256 + ((y & 7) >> 1) * 64 + ((x & 31) >> 4) * 32 + (y & 1) * 16 + (x & 15);
}

function underline(d, names) {
  const out = d.slice(), v = new DataView(out.buffer), at = (o) => Number(v.getBigUint64(o, true));
  for (let i = 0; i < v.getUint32(0x24, true); i++) {
    const o = at(at(0x28) + i * 8), name = at(o + 0x60);
    if (!names.includes(new TextDecoder().decode(out.subarray(name + 2, name + 2 + v.getUint16(name, true))))) continue;
    const w = v.getUint32(o + 0x24, true), h = v.getUint32(o + 0x28, true), line = LOGO_TEXT[w];
    const blocks = Uint8Array.from(atob(line.data), (c) => c.charCodeAt(0));
    const data = at(at(o + 0x70)), gobsWide = Math.ceil((w / 4) * 16 / 64), blockGobs = 1 << v.getUint32(o + 0x34, true), first = Math.ceil(h / 4);
    for (let y = 0; y < line.h / 4; y++)
      for (let x = 0; x < w / 4; x++) {
        const to = swizzled(x * 16, first + y, gobsWide, blockGobs);
        if (to + 16 > v.getUint32(o + 0x50, true)) throw new Error('no room under the logo');
        out.set(blocks.subarray((y * (w / 4) + x) * 16, (y * (w / 4) + x + 1) * 16), data + to);
      }
    v.setUint32(o + 0x28, first * 4 + line.h, true);
  }
  return out;
}

function retitle(d, edit) {
  const tag = String.fromCharCode(...d.subarray(0, 4)), v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const join = (parts) => {
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
    return out;
  };
  if (tag === 'Yaz0') {
    const out = new Uint8Array(v.getUint32(4));
    for (let i = 16, o = 0, code = 0, bit = 0; o < out.length; code <<= 1, bit--) {
      if (!bit) { code = d[i++]; bit = 8; }
      if (code & 0x80) { out[o++] = d[i++]; continue; }
      const a = d[i++], b = d[i++], back = (((a & 15) << 8) | b) + 1;
      for (let n = a >> 4 ? (a >> 4) + 2 : d[i++] + 18; n > 0; n--, o++) out[o] = out[o - back];
    }
    // stored back with no compression, any reader takes that
    const plain = retitle(out, edit), packed = new Uint8Array(16 + plain.length + Math.ceil(plain.length / 8));
    packed.set(d.subarray(0, 16));
    new DataView(packed.buffer).setUint32(4, plain.length);
    for (let i = 0, o = 16; i < plain.length; i += 8) { packed[o++] = 0xff; const c = plain.subarray(i, i + 8); packed.set(c, o); o += c.length; }
    return packed;
  }
  if (tag === 'SARC') {
    const dataAt = v.getUint32(12, true), count = v.getUint16(0x1a, true), head = d.slice(0, dataAt), h = new DataView(head.buffer), parts = [head];
    let end = 0;
    const nodes = Array.from({ length: count }, (_, i) => 0x20 + i * 16).sort((a, b) => v.getUint32(a + 8, true) - v.getUint32(b + 8, true));
    for (const n of nodes) {
      const from = dataAt + v.getUint32(n + 8, true), body = retitle(d.subarray(from, dataAt + v.getUint32(n + 12, true)), edit);
      // keep each file at least as aligned as it was
      const align = Math.min(from & -from, 0x2000), at = Math.ceil((dataAt + end) / align) * align - dataAt;
      parts.push(new Uint8Array(at - end), body);
      h.setUint32(n + 8, at, true);
      end = at + body.length;
      h.setUint32(n + 12, end, true);
    }
    h.setUint32(8, dataAt + end, true);
    return join(parts);
  }
  if (tag === 'BNTX' && edit.tex) return underline(d, edit.tex);
  if (tag !== 'FLYT') return d;
  const parts = [d.slice(0, v.getUint16(6, true))];
  for (let o = parts[0].length; o < d.length; o += v.getUint32(o + 4, true)) {
    let s = d.subarray(o, o + v.getUint32(o + 4, true));
    const kind = String.fromCharCode(...s.subarray(0, 4)), name = String.fromCharCode(...s.subarray(12, 36)).split('\0')[0];
    const grow = kind === 'pic1' && edit.panes?.[name], want = kind === 'txt1' && edit.text?.[name];
    if (grow) {
      s = s.slice();
      const p = new DataView(s.buffer), tall = p.getFloat32(0x50, true), more = tall * (grow[1] / grow[0] - 1);
      // grow downwards so the logo itself stays where it was
      p.setFloat32(0x50, tall + more, true);
      p.setFloat32(0x30, p.getFloat32(0x30, true) - (more / 2) * p.getFloat32(0x48, true), true);
    }
    if (want) {
      const textAt = v.getUint32(o + 0x64, true), bytes = (want.text.length + 1) * 2;
      const next = new Uint8Array(textAt + Math.ceil(bytes / 4) * 4), w = new DataView(next.buffer);
      next.set(s.subarray(0, textAt));
      [...want.text].forEach((c, i) => w.setUint16(textAt + i * 2, c.charCodeAt(0), true));
      w.setUint32(4, next.length, true);
      w.setUint16(0x54, bytes, true);
      w.setUint16(0x56, bytes, true);
      want.box.forEach((x, i) => w.setFloat32(0x4c + i * 4, x, true));
      want.font.forEach((x, i) => w.setFloat32(0x70 + i * 4, x, true));
      s = next;
    }
    parts.push(s);
  }
  const out = join(parts);
  new DataView(out.buffer).setUint32(12, out.length, true);
  return out;
}
