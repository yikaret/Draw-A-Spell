import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateArtPackManifest } from './generate-art-pack-manifest.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = path.join(rootDir, 'public', 'assets');
const outputDir = path.join(rootDir, '.cf-pages-assets');
const outputAssetsDir = path.join(outputDir, 'assets');
const sourceImagesDir = path.join(sourceDir, 'Images');
const configuredCardSource = `${process.env.CF_CARD_ASSET_SOURCE ?? ''}`.trim();
const optimizedCardSource = configuredCardSource
  ? path.resolve(rootDir, configuredCardSource)
  : '';

const headers = `/assets/Images/*
  Cache-Control: public, max-age=31536000, immutable

/assets/optimized/*
  Cache-Control: public, max-age=31536000, immutable

/assets/image-pack-manifest.json
  Cache-Control: no-cache, max-age=0, must-revalidate

/assets/preview-card-art.manifest.json
  Cache-Control: no-cache, max-age=0, must-revalidate

/assets/optimized-artwork.manifest.json
  Cache-Control: no-cache, max-age=0, must-revalidate
`;

async function removeNamedFiles(dir, fileName) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await removeNamedFiles(entryPath, fileName);
    } else if (entry.isFile() && entry.name === fileName) {
      await rm(entryPath, { force: true });
    }
  }
}

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });
await cp(sourceDir, outputAssetsDir, {
  recursive: true,
  filter: (sourcePath) => {
    if (path.basename(sourcePath) === '.DS_Store') return false;
    if (!optimizedCardSource) return true;
    return sourcePath !== sourceImagesDir && !sourcePath.startsWith(`${sourceImagesDir}${path.sep}`);
  },
});

if (optimizedCardSource) {
  const outputImagesDir = path.join(outputAssetsDir, 'Images');
  await mkdir(outputImagesDir, { recursive: true });
  await cp(optimizedCardSource, outputImagesDir, {
    recursive: true,
    filter: (sourcePath) => path.basename(sourcePath) !== '.DS_Store',
  });
  const manifest = await generateArtPackManifest({
    sourceImagesDir: outputImagesDir,
    outputManifestPath: path.join(outputAssetsDir, 'image-pack-manifest.json'),
  });
  if (manifest.fileCount < 1000) {
    throw new Error(`Optimized card source is unexpectedly incomplete (${manifest.fileCount} files).`);
  }
  console.log(`Using optimized card assets from ${optimizedCardSource}`);
}
await removeNamedFiles(outputAssetsDir, '.DS_Store');
await writeFile(path.join(outputDir, '_headers'), headers, 'utf8');

console.log(`Prepared Cloudflare asset deploy at ${path.relative(rootDir, outputDir)}`);
