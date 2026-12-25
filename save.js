// finds the Splatoon 2 save among picked files: a lone save.dat, or a folder from an emulator, a Switch save manager or Splattershot on PC
const SIZE = 0x88d90, VERSION = 8;
const at = (f) => f.webkitRelativePath || f.name;

export async function checkSave(file) {
  if (file.size < 16) return false;
  const h = new DataView(await file.slice(0, 16).arrayBuffer()), v = h.getUint32(0, true);
  return h.getUint32(4, true) === 0 && h.getUint32(12, true) === 0 && (v === VERSION ? file.size === SIZE : v > 0 && v < VERSION && file.size > 0x10000 && file.size < SIZE * 2);
}

export async function findSave(files) {
  const all = files.length === 1 ? files : files.filter((f) => /^save\.dat$/i.test(f.name));
  const paths = new Set(all.map(at));
  // ryujinx: 0 is the finished save, 1 the one being written and only used when 0 is missing, _ a half made copy
  const use = all.filter((f) => !/(^|\/)_\/[^/]+$/.test(at(f)) && !(/(^|\/)1\/[^/]+$/.test(at(f)) && paths.has(at(f).replace(/1(\/[^/]+)$/, '0$1'))));
  const good = [];
  for (const f of use) if (await checkSave(f)) good.push(f);
  if (!good.length) throw new Error(files.length === 1 ? 'That is not a Splatoon 2 save. Pick its save.dat; unpack a .zip first.' : 'No Splatoon 2 save in that folder.');
  return good.sort((a, b) => b.lastModified - a.lastModified)[0];
}

const folder = async (opfs, create) => (await opfs.getDirectoryHandle('splattershot-save', { create })).getDirectoryHandle('save', { create });
export const currentSave = (opfs) => folder(opfs, false).then((d) => d.getFileHandle('save.dat')).then((h) => h.getFile()).then((f) => (f.size ? f : null), () => null);
export async function storeSave(opfs, file) {
  const bytes = await file.arrayBuffer();
  const w = await (await (await folder(opfs, true)).getFileHandle('save.dat', { create: true })).createWritable();
  await w.write(bytes);
  await w.close();
}
