import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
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

export async function generateArtPackManifest({
  sourceImagesDir = imagesDir,
  outputManifestPath = manifestPath,
  assetRoot = '/assets/Images',
} = {}) {
  const filesOnDisk = (await walk(sourceImagesDir)).sort((a, b) => a.localeCompare(b));
  const files = [];
  let totalBytes = 0;
  const hash = createHash('sha1');

  for (const fullPath of filesOnDisk) {
    const info = await stat(fullPath);
    const relativePath = path.relative(sourceImagesDir, fullPath).split(path.sep).join('/');
    const assetPath = `${assetRoot.replace(/\/$/, '')}/${relativePath}`;
    const size = Number(info.size) || 0;
    totalBytes += size;
    files.push({ path: assetPath, size });
    hash.update(`${assetPath}:${size}\n`);
  }

  const manifest = {
    version: hash.digest('hex'),
    generatedAt: new Date().toISOString(),
    root: assetRoot,
    fileCount: files.length,
    totalBytes,
    files,
  };

  // A rebuild is not an artwork update. Keep the manifest byte-for-byte stable
  // when its inventory is unchanged, avoiding spurious CDN uploads and diffs.
  try {
    const previous = JSON.parse(await readFile(outputManifestPath, 'utf8'));
    if (previous.version === manifest.version && previous.root === manifest.root &&
        previous.fileCount === manifest.fileCount && previous.totalBytes === manifest.totalBytes &&
        typeof previous.generatedAt === 'string' &&
        JSON.stringify(previous.files) === JSON.stringify(manifest.files)) {
      console.log(`Unchanged ${outputManifestPath} (${files.length} image entries).`);
      return previous;
    }
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }

  await mkdir(path.dirname(outputManifestPath), { recursive: true });
  await writeFile(outputManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${outputManifestPath} with ${files.length} image entries (${totalBytes} bytes).`);
  return manifest;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  await generateArtPackManifest();
}
