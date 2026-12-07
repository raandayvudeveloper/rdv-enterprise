import { mkdir, readdir, copyFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = dirname(here);
const rootDir = dirname(appDir);
const publicDir = join(rootDir, 'public');
const wwwDir = join(appDir, 'www');

async function main() {
  await rm(wwwDir, { recursive: true, force: true });
  await mkdir(wwwDir, { recursive: true });
  const entries = await readdir(publicDir, { withFileTypes: true });
  const copied = [];
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    await copyFile(join(publicDir, ent.name), join(wwwDir, ent.name));
    copied.push(ent.name);
  }
  console.log(JSON.stringify({ ok: true, webDir: wwwDir, filesCopied: copied.sort() }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
