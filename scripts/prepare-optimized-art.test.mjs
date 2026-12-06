import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { prepareOptimizedArt } from './prepare-optimized-art.mjs';

const roots = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });
async function setup() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sorcery-optimized-art-')); roots.push(root);
  const publicDir = path.join(root, 'public'); const images = path.join(publicDir, 'assets/Images');
  await mkdir(images, { recursive: true });
  const source = await sharp({ create: { width: 100, height: 140, channels: 4, background: '#174334' } }).png().toBuffer();
  await writeFile(path.join(images, 'bet-example-b-s.png'), source);
  await writeFile(path.join(images, 'bet-example-b-f.png'), source);
  return { publicDir, manifestPath: path.join(root, 'manifest.json'), images };
}
describe('optimized artwork preparation', () => {
  it('preserves originals, skips foils, and records hashed WebP variants with unchanged ratios', async () => {
    const options = await setup(); const m = await prepareOptimizedArt(options);
    expect(Object.keys(m.paths)).toEqual(['/assets/Images/bet-example-b-s.png']);
    const variant = m.paths['/assets/Images/bet-example-b-s.png'];
    expect(variant).toMatch(/\/assets\/optimized\/bet-example-b-s-[a-f0-9]{16}\.webp$/);
    const meta = await sharp(await readFile(path.join(options.publicDir, variant.slice(1)))).metadata();
    expect(meta.format).toBe('webp'); expect(meta.width / meta.height).toBeCloseTo(100 / 140);
    expect((await stat(path.join(options.images, 'bet-example-b-s.png'))).size).toBeGreaterThan(0);
  });
  it('is stable across unchanged runs and regenerates missing variants', async () => {
    const options = await setup(); const a = await prepareOptimizedArt(options);
    const before = await stat(options.manifestPath);
    expect(await prepareOptimizedArt(options)).toEqual(a);
    expect((await stat(options.manifestPath)).mtimeMs).toBe(before.mtimeMs);
    await rm(path.join(options.publicDir, a.paths['/assets/Images/bet-example-b-s.png'].slice(1)));
    expect(await prepareOptimizedArt(options)).toEqual(a);
  });
  it('changes the URL when same-sized source artwork is replaced', async () => {
    const options = await setup(); const a = await prepareOptimizedArt(options);
    await sharp({ create: { width: 100, height: 140, channels: 4, background: '#d87534' } }).png().toFile(path.join(options.images, 'bet-example-b-s.png'));
    const b = await prepareOptimizedArt(options);
    expect(b.paths).not.toEqual(a.paths); expect(b.version).not.toBe(a.version);
  });
});
