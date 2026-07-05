import { createHash } from 'node:crypto';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imagesDir = path.join(rootDir, 'public', 'assets', 'Images');
const manifestPath = path.join(rootDir, 'public', 'assets', 'image-pack-manifest.json');

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(fullPath)));
      continue;
    }
    if (!entry.isFile()) continue;
    files.push(fullPath);
  }
  return files;
}

const filesOnDisk = (await walk(imagesDir)).sort((a, b) => a.localeCompare(b));
const files = [];
let totalBytes = 0;
const hash = createHash('sha1');

for (const fullPath of filesOnDisk) {
  const info = await stat(fullPath);
  const relFromPublic = path.relative(path.join(rootDir, 'public'), fullPath).split(path.sep).join('/');
  const assetPath = `/${relFromPublic}`;
  const size = Number(info.size) || 0;
  totalBytes += size;
  files.push({ path: assetPath, size });
  hash.update(`${assetPath}:${size}\n`);
}

const manifest = {
  version: hash.digest('hex'),
  generatedAt: new Date().toISOString(),
  root: '/assets/Images',
  fileCount: files.length,
  totalBytes,
  files,
};

await mkdir(path.dirname(manifestPath), { recursive: true });
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`Wrote ${manifestPath} with ${files.length} image entries (${totalBytes} bytes).`);
