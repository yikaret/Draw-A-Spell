import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const assetsDir = fileURLToPath(new URL('../public/assets/', import.meta.url));
const originalRoot = '/assets/Images';

/** Check the published inventory before regeneration can shrink it to a sparse checkout. */
export async function verifyArtworkSource({
  manifestPath = path.join(assetsDir, 'image-pack-manifest.json'),
  sourceDir = path.join(assetsDir, 'Images'),
  minimumCount = 1000,
} = {}) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (manifest?.root !== originalRoot || !Array.isArray(manifest.files) ||
      manifest.fileCount !== manifest.files.length || manifest.fileCount < minimumCount) {
    throw new Error('The artwork manifest is incomplete. Restore the full published image-pack-manifest.json before preparing the CDN.');
  }

  const seen = new Set();
  const originals = manifest.files.map(entry => {
    const asset = entry?.path;
    const relative = typeof asset === 'string' && asset.startsWith(`${originalRoot}/`)
      ? asset.slice(originalRoot.length + 1) : '';
    if (!relative || relative.includes('\\') || relative.split('/').some(part => !part || part === '.' || part === '..') ||
        seen.has(relative)) {
      throw new Error('The artwork manifest contains a duplicate or invalid original path. Restore the full published manifest.');
    }
    seen.add(relative);
    return relative;
  });

  const missing = (await Promise.all(originals.map(async relative => {
    try {
      const original = await stat(path.join(sourceDir, relative));
      return original.isFile() && original.size > 0 ? null : relative;
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return relative;
      throw error;
    }
  }))).filter(Boolean);

  if (missing.length) {
    throw new Error(`Artwork source is incomplete (${missing.length} of ${originals.length} originals missing or empty, e.g. ${missing.slice(0, 3).join(', ')}). Use a full artwork checkout for the CDN; for a game-only update, run npm run cf:pages:deploy.`);
  }
  return originals.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const count = await verifyArtworkSource();
    const override = process.env.CF_CARD_ASSET_SOURCE?.trim();
    if (override) await verifyArtworkSource({ sourceDir: path.resolve(override) });
    console.log(`Cloudflare artwork source verified: ${count} originals.`);
  } catch (error) {
    console.error(`Cannot prepare Cloudflare artwork: ${error.message}`);
    process.exitCode = 1;
  }
}
