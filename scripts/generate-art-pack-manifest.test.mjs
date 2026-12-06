import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { generateArtPackManifest } from './generate-art-pack-manifest.mjs';

const roots = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sorcery-art-manifest-')); roots.push(dir);
  return { sourceImagesDir: dir, outputManifestPath: path.join(dir, '..', path.basename(dir) + '.json') };
}
describe('stable native artwork manifest', () => {
  it('does not rewrite or redatetime an unchanged image inventory', async () => {
    const options = await setup();
    await writeFile(path.join(options.sourceImagesDir, 'card.png'), 'image');
    const first = await generateArtPackManifest(options);
    const before = await stat(options.outputManifestPath);
    expect(await generateArtPackManifest(options)).toEqual(first);
    expect((await stat(options.outputManifestPath)).mtimeMs).toBe(before.mtimeMs);
    await rm(options.outputManifestPath);
  });
  it('updates the inventory/version when an image is added', async () => {
    const options = await setup();
    const first = await generateArtPackManifest(options);
    await writeFile(path.join(options.sourceImagesDir, 'card.png'), 'image');
    const next = await generateArtPackManifest(options);
    expect(next.version).not.toBe(first.version);
    expect(next.fileCount).toBe(1);
    expect(next.files).toEqual([{ path: '/assets/Images/card.png', size: 5 }]);
    expect(JSON.parse(await readFile(options.outputManifestPath, 'utf8')).fileCount).toBe(1);
    await rm(options.outputManifestPath);
  });
  it('repairs a malformed previous manifest without trusting its timestamp', async () => {
    const options = await setup();
    await writeFile(options.outputManifestPath, 'broken json');
    const next = await generateArtPackManifest(options);
    expect(next.fileCount).toBe(0);
    expect(Number.isFinite(Date.parse(next.generatedAt))).toBe(true);
    await rm(options.outputManifestPath);
  });
});
