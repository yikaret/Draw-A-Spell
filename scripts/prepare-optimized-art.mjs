import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const settings = { width: 720, height: 720, quality: 72, effort: 4 };
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

async function filesBelow(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.filter(e => !e.name.startsWith('.')).map(async entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? filesBelow(file) : entry.isFile() ? [file] : [];
  }));
  return nested.flat();
}

// MANUAL GUIDE: npm run generate:art:optimized reads original images and
// creates WebP copies plus a lookup table for the app. Change conversion
// settings above or the original art, not the generated paths by hand.
export async function prepareOptimizedArt({
  publicDir = path.join(root, 'public'),
  manifestPath = path.join(publicDir, 'assets/optimized-artwork.manifest.json'),
  mappingPath,
  concurrency = 4,
} = {}) {
  const imageDir = path.join(publicDir, 'assets/Images');
  const sourceFiles = (await filesBelow(imageDir))
    .filter(file => /\.(png|jpe?g|webp)$/i.test(file) && !/[-_]f\.[^.]+$/i.test(file));
  for (const back of ['Sorcery_Atlas.png', 'Sorcery_Spellbook.png']) {
    const file = path.join(publicDir, 'assets', back);
    try { if ((await stat(file)).isFile()) sourceFiles.push(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  sourceFiles.sort();
  let previous;
  try { previous = JSON.parse(await readFile(manifestPath, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const reusable = JSON.stringify(previous?.settings) === JSON.stringify(settings);
  const paths = {};
  const files = {};
  let next = 0;
  let encoded = 0;
  await mkdir(path.join(publicDir, 'assets/optimized'), { recursive: true });

  async function worker() {
    while (next < sourceFiles.length) {
      const file = sourceFiles[next++];
      const sourcePath = '/' + path.relative(publicDir, file).split(path.sep).join('/');
      const input = await readFile(file);
      const sourceSha256 = sha256(input);
      const old = reusable ? previous?.files?.[sourcePath] : null;
      if (old?.sourceSha256 === sourceSha256 && previous.paths?.[sourcePath]) {
        const target = path.join(publicDir, previous.paths[sourcePath].slice(1));
        try {
          const existing = await readFile(target);
          if (existing.length === old.bytes && sha256(existing) === old.sha256) {
            paths[sourcePath] = previous.paths[sourcePath];
            files[sourcePath] = old;
            continue;
          }
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      const result = await sharp(input).resize({ width: settings.width, height: settings.height, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: settings.quality, effort: settings.effort }).toBuffer({ resolveWithObject: true });
      const digest = sha256(result.data);
      const base = path.basename(file, path.extname(file)).replace(/[^a-zA-Z0-9_-]/g, '_');
      const optimizedPath = `/assets/optimized/${base}-${digest.slice(0, 16)}.webp`;
      await writeFile(path.join(publicDir, optimizedPath.slice(1)), result.data);
      paths[sourcePath] = optimizedPath;
      files[sourcePath] = { sourceSha256, sourceBytes: input.length, bytes: result.data.length,
        width: result.info.width, height: result.info.height, sha256: digest };
      encoded += 1;
      if (encoded % 200 === 0) console.log(`Optimized ${encoded} new card images…`);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, Math.floor(concurrency))) }, worker));
  const sortedPaths = Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b)));
  const sortedFiles = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  const version = sha256(JSON.stringify(sortedPaths));
  const manifest = { version, settings, paths: sortedPaths, files: sortedFiles };
  const json = JSON.stringify(manifest, null, 2) + '\n';
  await mkdir(path.dirname(manifestPath), { recursive: true });
  if (JSON.stringify(previous) !== JSON.stringify(manifest)) await writeFile(manifestPath, json);
  if (mappingPath) {
    const mapping = JSON.stringify({ version, paths: sortedPaths }, null, 2) + '\n';
    let oldMapping;
    try { oldMapping = await readFile(mappingPath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (oldMapping !== mapping) {
      await mkdir(path.dirname(mappingPath), { recursive: true });
      await writeFile(mappingPath, mapping);
    }
  }
  const sourceBytes = Object.values(files).reduce((n, f) => n + f.sourceBytes, 0);
  const bytes = Object.values(files).reduce((n, f) => n + f.bytes, 0);
  console.log(`Optimized artwork: ${sourceFiles.length} faces, ${encoded} encoded; ${sourceBytes} → ${bytes} bytes.`);
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepareOptimizedArt({ mappingPath: path.join(root, 'src/data/optimizedArtwork.json') })
    .catch(error => { console.error(error); process.exitCode = 1; });
}
