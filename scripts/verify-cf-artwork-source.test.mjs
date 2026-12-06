import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifyArtworkSource } from './verify-cf-artwork-source.mjs';

const roots = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

async function setup(paths = ['first.png', 'cards/second.webp']) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'drawaspell-artwork-source-'));
  roots.push(root);
  const manifestPath = path.join(root, 'image-pack-manifest.json');
  const sourceDir = path.join(root, 'Images');
  await mkdir(path.join(sourceDir, 'cards'), { recursive: true });
  await writeFile(manifestPath, JSON.stringify({
    root: '/assets/Images', fileCount: paths.length,
    files: paths.map(relative => ({ path: `/assets/Images/${relative}`, size: 3 })),
  }));
  return { manifestPath, sourceDir, minimumCount: 1 };
}

describe('Cloudflare artwork source preflight', () => {
  it('accepts a complete inventory, including originals changed intentionally in a release', async () => {
    const options = await setup();
    await writeFile(path.join(options.sourceDir, 'first.png'), 'newly updated artwork');
    await writeFile(path.join(options.sourceDir, 'cards/second.webp'), 'art');
    await expect(verifyArtworkSource(options)).resolves.toBe(2);
  });

  it('rejects a sparse checkout before allowing a CDN snapshot', async () => {
    const options = await setup();
    await writeFile(path.join(options.sourceDir, 'first.png'), 'art');
    await expect(verifyArtworkSource(options)).rejects.toThrow(/1 of 2 originals missing or empty.*cards\/second\.webp/);
  });

  it('does not treat empty or path-traversing entries as complete artwork', async () => {
    const emptyFile = await setup(['first.png']);
    await writeFile(path.join(emptyFile.sourceDir, 'first.png'), '');
    await expect(verifyArtworkSource(emptyFile)).rejects.toThrow(/1 of 1 originals missing or empty/);
    await expect(verifyArtworkSource(await setup(['../outside.png']))).rejects.toThrow(/invalid original path/);
  });

  it('rejects an empty or unexpectedly shrunken manifest', async () => {
    await expect(verifyArtworkSource(await setup([]))).rejects.toThrow(/manifest is incomplete/);
    await expect(verifyArtworkSource({ ...await setup(['first.png']), minimumCount: 2 })).rejects.toThrow(/manifest is incomplete/);
  });
});
