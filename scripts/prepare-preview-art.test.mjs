import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(await readFile(path.join(root, 'src/data/newCards.preview.json'), 'utf8'));
const manifest = JSON.parse(await readFile(path.join(root, 'public/assets/preview-card-art.manifest.json'), 'utf8'));

test('only fully revealed cards have playable definitions', () => {
  assert.equal(data.cards.length, 26);
  assert.equal(data.announcedOnly.length, 42);
  assert.equal(data.revealedPendingImplementation.length, 1);
  const names = [...data.cards.map(c => c.definition.name), ...data.announcedOnly.map(c => c.name), ...data.revealedPendingImplementation.map(c => c.name)];
  assert.equal(new Set(names).size, 69);
  for (const card of data.announcedOnly) {
    assert.equal(card.definition, undefined);
    assert.equal(card.rulesText, undefined);
  }
  assert.equal(data.revealedPendingImplementation[0].name, 'Avalanche');
  assert.equal(data.revealedPendingImplementation[0].definition, undefined);
});

test('activated Avatar thresholds are not confused with threshold production', () => {
  const frost = data.cards.find(c => c.definition.name === 'Frost Mage');
  const lava = data.cards.find(c => c.definition.name === 'Lavamancer');
  assert.deepEqual(frost.abilityThresholds, { air: 2, water: 2 });
  assert.deepEqual(lava.abilityThresholds, { earth: 2, fire: 2 });
  assert.deepEqual(frost.definition.thresholds, {});
  assert.deepEqual(lava.definition.thresholds, {});
  assert.equal(frost.definition.element, 'Air');
  assert.equal(lava.definition.element, 'Fire');
  const supervolcano = data.cards.find(c => c.definition.name === 'Supervolcano');
  assert.deepEqual(supervolcano.definition.thresholds, { fire: 1 });
  assert.deepEqual(supervolcano.abilityThresholds, { fire: 3 });
});

test('multicolor previews retain a valid primary visual element', () => {
  for (const entry of data.cards) {
    if (!entry.definition.elements?.includes(',')) continue;
    assert(['Air', 'Earth', 'Fire', 'Water'].includes(entry.definition.element));
    assert(entry.definition.elements.includes(entry.definition.element));
  }
});

test('every optimized card face is local, portrait-normalized and hash-verified', async () => {
  const artCards = [...data.cards, ...data.reprints].filter(card => card.definition.imagePath);
  assert.equal(manifest.cards.length, artCards.length);
  assert.equal(data.cards.find(c => c.definition.name === 'Sulfur Vents').definition.imagePath, null);
  assert.match(data.cards.find(c => c.definition.name === 'Sulfur Vents').artStatus, /overlay/);
  for (const card of artCards) {
    const record = manifest.cards.find(c => c.name === card.definition.name);
    assert.equal(record.optimizedPath, card.definition.imagePath);
    const file = await readFile(path.join(root, 'public', record.optimizedPath.replace(/^\//, '')));
    const meta = await sharp(file).metadata();
    assert.equal(meta.format, 'jpeg');
    assert(meta.width < meta.height, card.definition.name);
    assert(meta.height <= 720, card.definition.name);
    assert.equal(createHash('sha256').update(file).digest('hex'), record.sha256);
    assert.equal(record.normalizedRotation, card.definition.type === 'Site' ? 270 : 0);
    assert.deepEqual(record.sourceSize, card.sourceImageSize);
  }
});

test('all preview data retains public provenance and a full-face crop', () => {
  for (const card of [...data.cards, ...data.reprints]) {
    assert.match(card.sourceUrl, /^https:\/\//);
    assert.match(card.sourceImageUrl, /^https:\/\//);
    assert.deepEqual(card.cropRect, {
      left: 0, top: 0, width: card.sourceImageSize.width, height: card.sourceImageSize.height,
    });
    assert(card.definition.rulesText.trim().length > 0);
  }
});
