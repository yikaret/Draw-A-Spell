import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = path.join(root, 'src/data/newCards.preview.json');

// --local uses already inspected source images; without it, fetch the recorded
// public primary source (or explicitly recorded creator/gallery mirror).
const localOnly = process.argv.includes('--local');
const onlyIndex = process.argv.indexOf('--only');
const onlyNames = onlyIndex < 0 ? null : new Set((process.argv[onlyIndex + 1] ?? '').split('|').filter(Boolean));
if (onlyNames?.size === 0) throw new Error('--only requires pipe-separated card names');
const data = JSON.parse(await readFile(dataPath, 'utf8'));
const manifest = { asOf: data.asOf, set: data.set, format: 'jpeg', cards: [] };
const manifestPath = path.join(root, 'public/assets/preview-card-art.manifest.json');
const artCards = [...data.cards, ...data.reprints].filter(card => card.definition.imagePath);
if (onlyNames) {
  const previous = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.cards = previous.cards.filter(card => !onlyNames.has(card.name) && artCards.some(entry => entry.definition.name === card.name));
  for (const name of onlyNames) if (!artCards.some(card => card.definition.name === name)) throw new Error(`No publishable artwork for ${name}`);
}

for (const card of artCards.filter(card => !onlyNames || onlyNames.has(card.definition.name))) {
  const input = localOnly
    ? await readFile(card.localSourceImage)
    : Buffer.from(await (async () => {
        const response = await fetch(card.sourceImageUrl);
        if (!response.ok) throw new Error(`${card.definition.name}: HTTP ${response.status}`);
        return response.arrayBuffer();
      })());
  if (!localOnly && card.localSourceImage) {
    await writeFile(card.localSourceImage, input);
  }
  const output = path.join(root, 'public', card.definition.imagePath.replace(/^\//, ''));
  await mkdir(path.dirname(output), { recursive: true });
  const sourceMeta = await sharp(input).metadata();
  // Existing Site image components rotate portrait-stored faces clockwise.
  // Normalize landscape source faces counterclockwise first to avoid clipping.
  const normal = sharp(input).rotate(card.sourceOrientation === 'landscape' ? 270 : 0);
  const result = await normal.resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 84, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  await writeFile(output, result.data);
  manifest.cards.push({
    name: card.definition.name,
    optimizedPath: card.definition.imagePath,
    sourceUrl: card.sourceUrl,
    sourceImageUrl: card.sourceImageUrl,
    sourceOrientation: card.sourceOrientation,
    normalizedRotation: card.sourceOrientation === 'landscape' ? 270 : 0,
    sourceSize: { width: sourceMeta.width, height: sourceMeta.height },
    optimizedSize: { width: result.info.width, height: result.info.height },
    bytes: result.data.length,
    sha256: createHash('sha256').update(result.data).digest('hex'),
  });
}

manifest.cards.sort((a, b) => a.name.localeCompare(b.name));
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Prepared ${manifest.cards.length} preview images (${manifest.cards.reduce((sum, card) => sum + card.bytes, 0)} bytes).`);
