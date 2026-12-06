import { access, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');
const distAssetsDir = path.join(distDir, 'assets');
const imageDirs = [
  path.join(distAssetsDir, 'Images'),
  path.join(distAssetsDir, 'images'),
  path.join(distAssetsDir, 'optimized'),
];

async function pathExists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function removeNamedFiles(dir, fileName) {
  if (!(await pathExists(dir))) return 0;
  const entries = await readdir(dir, { withFileTypes: true });
  let removed = 0;
  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removed += await removeNamedFiles(entryPath, fileName);
    } else if (entry.isFile() && entry.name === fileName) {
      await rm(entryPath, { force: true });
      removed += 1;
    }
  }
  return removed;
}

let removedDirs = 0;
for (const dir of imageDirs) {
  if (!(await pathExists(dir))) continue;
  await rm(dir, { recursive: true, force: true });
  removedDirs += 1;
}

const removedDsStore = await removeNamedFiles(distDir, '.DS_Store');

console.log(
  `Pruned ${removedDirs} mirrored image director${removedDirs === 1 ? 'y' : 'ies'} from dist/assets for Capacitor builds (${removedDsStore} .DS_Store files removed).`,
);
