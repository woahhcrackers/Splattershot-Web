#!/usr/bin/env node
// usage: node lock_gamedata.mjs <base.nsp|xci> <update.nsp|xci> [dlc.nsp|xci ...] <prod.keys> [title.keys]
import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { blocks, crypt, derive } from './lock.js';

const out = process.env.OUT || join(dirname(fileURLToPath(import.meta.url)), 'for_ubg', 'gamedata');
const files = process.argv.slice(2);
const die = (m) => { console.error(m); process.exit(1); };
if (!files.length) die('usage: node lock_gamedata.mjs <game, update, dlc and key files...>');
if (new Set(files.map((f) => basename(f))).size !== files.length) die('two files share a name, rename one');

const ask = () => new Promise((ok) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl.question('Passphrase (hidden, 12+ characters): ', (a) => { rl.close(); console.log(); ok(a); });
  rl._writeToOutput = () => {};
});
const pass = process.env.PASSPHRASE || await ask();
if (pass.length < 12) die('passphrase needs 12 characters or more');

const hex = (b) => Buffer.from(b).toString('hex');
const salt = crypto.getRandomValues(new Uint8Array(16));
const { key, check } = await derive(pass, salt);
await mkdir(out, { recursive: true });
for (const f of await readdir(out)) if (f === 'files.json' || f.endsWith('.locked')) await rm(join(out, f));

const list = [];
for (const [i, path] of files.entries()) {
  const { size } = await stat(path);
  const nonce = crypto.getRandomValues(new Uint8Array(8));
  const stored = `${i}.locked`;
  const dst = await open(join(out, stored), 'w');
  let at = 0;
  for await (const b of blocks(createReadStream(path, { highWaterMark: 1 << 20 }))) {
    await dst.write(await crypt(key, nonce, at, b));
    at += b.length;
  }
  await dst.close();
  list.push({ name: basename(path), stored, size, nonce: hex(nonce) });
  console.log(`locked ${basename(path)}`);
}
await writeFile(join(out, 'files.json'), JSON.stringify({ salt: hex(salt), check, files: list }, null, 1));
console.log(`done: ${out}`);
