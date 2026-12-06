import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RELEASE_API = 'https://api.sorcerytcg.com/api/cards';
export const RELEASE_IMAGE_FOLDER = 'https://drive.google.com/embeddedfolderview?id=17IrJkRGmIU9fDSTU2JQEU9JlFzb5liLJ';
export const cardKey = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const elements = ['Air', 'Earth', 'Fire', 'Water'];
// Verified against the released public card faces; the API rules field omits
// these printed diagrams. Coordinates are relative to source, facing north.
export const RELEASE_DAMAGE_PATTERNS = {
  'Frost Breath': [
    { dx: 0, dy: -2, damage: 1 },
    { dx: -1, dy: -1, damage: 1 }, { dx: 0, dy: -1, damage: 2 }, { dx: 1, dy: -1, damage: 1 },
  ],
  'Rite of Eruption': [-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dx => ({ dx, dy, damage: dx === 0 && dy === 0 ? 5 : dx === 0 || dy === 0 ? 3 : 1 }))),
  'King Krakalak': [-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dx => ({ dx, dy, damage: dx === 0 && dy === 0 ? 5 : 3 }))),
};

/** Public folder HTML only. Never evaluate downloaded scripts or use the private CDN. */
export function readPublicImageIndex(html) {
  return new Map([...html.matchAll(/id="entry-([A-Za-z0-9_-]+)"[\s\S]*?<div class="flip-entry-title">([^<]+)<\/div>/g)]
    .map(match => [match[2], match[1]]));
}

export function releasedDefinition(card, printing) {
  const engine = card.engine;
  if (!card.name || !engine || !printing?.slug) throw new Error('Incomplete official card');
  const thresholds = Object.fromEntries(elements.map(element => [element.toLowerCase(), Math.max(0, engine[element.toLowerCase()] ?? 0)]).filter(([, count]) => count));
  const colors = engine.type === 'Site'
    ? elements.flatMap(element => Array.from({ length: thresholds[element.toLowerCase()] ?? 0 }, () => element))
    : engine.elements.filter(element => elements.includes(element));
  const primary = colors[0] ?? (card.name === 'Lavamancer' ? 'Fire' : 'Air');
  const apiSubTypes = [...engine.subtypes, ...engine.umbrellas];
  // Released printing 008-nanurluk-pd-s explicitly says "Spirit Beast".
  // Restore the omitted Beast subtype; this is not a ruling on "Bear".
  const subTypes = card.name === 'Nanurluk' ? [...new Set([...apiSubTypes, 'Beast'])] : apiSubTypes;
  return {
    // These two API transcriptions conflict with the released face. Preserve
    // the verified printed wording/rarity until an explicit ruling replaces it.
    name: card.name, type: engine.type, rarity: card.name === 'Runeling' ? 'Exceptional' : engine.rarity, element: primary,
    elements: colors.join(', ') || 'None', cost: engine.cost, attack: engine.attack,
    defence: engine.defense, life: engine.type === 'Avatar' ? engine.life : null,
    thresholds, subTypes,
    rulesText: card.name === 'Deep Snow' ? "Trap (1) → Tap minions at target adjacent site. They don't untap the next time they would." : engine.rules ?? '',
    setName: 'Frost Mage vs. Lavamancer', imageSlug: printing.slug,
    imagePath: `/assets/Images/${printing.slug}.png`,
  };
}

// MANUAL GUIDE: Import the official card definitions and artwork paths for
// release 008. This records card data, not playable effects. Review the
// set-specific checks before adapting the importer for a different release.
export function buildReleasedCatalog(cards, imageIndex, preview, asOf) {
  if (!Array.isArray(cards) || cards.length < 1100) throw new Error('Official API catalog is incomplete');
  const newKeys = new Set([...preview.cards.map(entry => entry.definition.name), ...preview.announcedOnly.map(entry => entry.name), ...preview.revealedPendingImplementation.map(entry => entry.name)].map(cardKey));
  if (newKeys.size !== 69) throw new Error('Expected 69 announced new cards');
  const entries = cards.flatMap(card => {
    const printing = card.printings?.find(entry => entry.set.code === '008' && entry.meta.finish === 'Standard');
    if (!printing) return [];
    const imageId = imageIndex.get(`${printing.slug}.png`);
    if (!imageId) throw new Error(`Official public image missing: ${printing.slug}`);
    const old = [...preview.cards, ...preview.reprints].find(entry => cardKey(entry.definition.name) === cardKey(card.name));
    const damagePattern = RELEASE_DAMAGE_PATTERNS[card.name] ?? old?.damagePattern;
    const definition = releasedDefinition(card, printing);
    const apiSubTypes = card.name === 'Nanurluk' ? [...card.engine.subtypes, ...card.engine.umbrellas] : [];
    return [{
      officialId: card.id, definition,
      ...(damagePattern ? { damagePattern } : {}),
      sourceUrl: RELEASE_API, sourceImageFolder: RELEASE_IMAGE_FOLDER,
      sourceImageUrl: `https://drive.google.com/uc?export=download&id=${imageId}`,
      printingSlug: printing.slug, releasedAt: printing.set.releasedAt,
      ...(['Deep Snow', 'Runeling'].includes(card.name) ? { sourceDiscrepancy: {
        apiRulesText: card.engine.rules, apiRarity: card.engine.rarity,
        resolution: card.name === 'Deep Snow'
          ? 'The released face says target adjacent site; retain targeting and Ward interaction pending an explicit ruling.'
          : 'The released face and printing slot are Exceptional; retain that rarity rather than the conflicting API Ordinary field.',
      } } : card.name === 'Nanurluk' && !apiSubTypes.includes('Beast') ? { sourceDiscrepancy: {
        apiSubTypes,
        resolution: 'Printing 008-nanurluk-pd-s says Spirit Beast; restore the printed Beast subtype omitted by the API.',
      } } : {}),
      newCard: newKeys.has(cardKey(card.name)),
    }];
  });
  const fresh = entries.filter(entry => entry.newCard);
  if (entries.length < 120 || fresh.length !== 69) throw new Error(`Incomplete released set: ${entries.length} faces, ${fresh.length} new cards`);
  return { asOf, set: 'Frost Mage vs. Lavamancer', setCode: '008', sourceUrl: RELEASE_API,
    imageSource: RELEASE_IMAGE_FOLDER, cards: fresh, reprints: entries.filter(entry => !entry.newCard) };
}

async function readSource(url, file) {
  if (file) return readFile(file, 'utf8');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

async function writeChanged(file, contents) {
  let previous;
  try { previous = await readFile(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (previous !== contents) await writeFile(file, contents);
}

async function main() {
  const args = process.argv.slice(2);
  const option = name => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  const asOf = option('--as-of') ?? new Date().toISOString().slice(0, 10);
  const raw = await readSource(RELEASE_API, option('--api'));
  const html = await readSource(RELEASE_IMAGE_FOLDER, option('--images'));
  const preview = JSON.parse(await readFile(path.join(root, 'src/data/newCards.preview.json'), 'utf8'));
  const catalog = buildReleasedCatalog(JSON.parse(raw), readPublicImageIndex(html), preview, asOf);
  // Build/validate the complete catalog before touching any repository file.
  if (args.includes('--download-art')) {
    const all = [...catalog.cards, ...catalog.reprints];
    await mkdir(path.join(root, 'public/assets/Images'), { recursive: true });
    let next = 0, done = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (next < all.length) {
        const entry = all[next++];
        const file = path.join(root, 'public', entry.definition.imagePath.slice(1));
        let bytes;
        try { bytes = await readFile(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (!bytes) {
          const response = await fetch(entry.sourceImageUrl);
          if (!response.ok) throw new Error(`${entry.definition.name}: image HTTP ${response.status}`);
          bytes = Buffer.from(await response.arrayBuffer());
        }
        const meta = await sharp(bytes).metadata();
        if (meta.format !== 'png' || !meta.width || meta.height < 500) throw new Error(`Invalid released art for ${entry.definition.name}`);
        // The official folder stores Sites portrait-rotated, matching the engine.
        if (entry.definition.type === 'Site' && meta.width > meta.height) throw new Error(`Unexpected Site orientation: ${entry.definition.name}`);
        await writeFile(file, bytes);
        done += 1;
        if (done % 20 === 0) console.log(`Verified ${done}/${all.length} released card images`);
      }
    }));
  }
  await writeChanged(path.join(root, 'src/data/releasedCards.json'), JSON.stringify(catalog, null, 2) + '\n');
  await writeChanged(path.join(root, 'public/cards.released.sources.json'), JSON.stringify({
    retrievedOn: asOf, source: RELEASE_API, sourceSha256: createHash('sha256').update(raw).digest('hex'),
    apiCards: JSON.parse(raw).length, setCode: '008', newCards: catalog.cards.length,
    reprints: catalog.reprints.length, imageFolder: RELEASE_IMAGE_FOLDER,
  }, null, 2) + '\n');
  console.log(`Recorded ${catalog.cards.length} new cards and ${catalog.reprints.length} reprints from the official released set.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error); process.exitCode = 1; });
