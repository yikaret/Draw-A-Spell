import { describe, expect, it } from 'vitest';
import { decklistNameKey, formatCollectionAsImportList, formatDeckAsImportList, parseDecklistText } from './decklistText';
// @ts-expect-error The private deck library serves this JS module directly to the browser.
import { collectionForDrawASpell } from '../../../worker/decks/public/decklist-copy.js';

const imposterCollection = ['Witch', 'Necromancer', 'Interrogator', 'Druid', 'Archimago',
  'Sorcerer', 'Animist', 'Battlemage', 'Ironclad', 'Elementalist'];
const imposterList = ['1 Imposter', '2 Gothic Tower', '3 Zap!', '',
  ...imposterCollection.map((name) => 'Collection: 1 ' + name)].join('\r\n');
const names = (list: string[]) => list.map((name) => ({ name }));

describe('decklist clipboard and text import', () => {
  it('routes all ten Imposter Avatars to Collection without replacing Imposter', () => {
    const { rows, invalidRows } = parseDecklistText(imposterList);
    expect(invalidRows).toEqual([]);
    expect(rows.filter((row) => !row.zone).map((row) => row.name)).toEqual(['Imposter', 'Gothic Tower', 'Zap!']);
    expect(rows.filter((row) => row.zone === 'collection').map((row) => row.name)).toEqual(imposterCollection);
  });

  it('copies only the Collection but keeps the routing labels', () => {
    const copied = collectionForDrawASpell(imposterList);
    expect(copied).toBe(formatCollectionAsImportList(names(imposterCollection)));
    expect(parseDecklistText(copied).rows.every((row) => row.zone === 'collection')).toBe(true);
    expect(copied).not.toContain('Imposter');
  });

  it('manually routes unmarked legacy copies to Collection', () => {
    expect(parseDecklistText('1 Witch\n2 Druid', 'collection').rows).toEqual([
      { name: 'Witch', count: 1, zone: 'collection' }, { name: 'Druid', count: 2, zone: 'collection' },
    ]);
  });

  it('handles headings, one-row labels, and mixed quantity notation', () => {
    const text = 'Avatar: Imposter\n[Atlas]\n2× Gothic Tower\nCollection: 1 Druid\n4 Cornerstone\nCollection (2):\n• Witch × 2\n[Spellbook]\n3 Zap!';
    expect(parseDecklistText(text).rows.map(({ count, zone }) => [count, zone])).toEqual([
      [1, 'avatar'], [2, 'atlas'], [1, 'collection'], [4, 'atlas'], [2, 'collection'], [3, 'spellbook'],
    ]);
    expect(collectionForDrawASpell(text)).toBe('Collection: 1 Druid\nCollection: • Witch × 2');
  });

  it('round-trips Collection copies separately from main cards and preserves Dragonlord setup', () => {
    const text = formatDeckAsImportList({ avatar: { name: 'Dragonlord' }, spellbook: names(['Zap!']),
      collection: names(['Zap!', 'Zap!', 'Witch']), dragonlordSetAsideName: 'Moonsong' });
    expect(parseDecklistText(text)).toEqual({
      rows: [
        { name: 'Zap!', count: 1, zone: undefined }, { name: 'Dragonlord', count: 1, zone: undefined },
        { name: 'Zap!', count: 2, zone: 'collection' }, { name: 'Witch', count: 1, zone: 'collection' },
      ],
      invalidRows: [], setAsideName: 'Moonsong', invalidSetAside: false,
    });
  });

  it('rejects unsupported quantities and does not mistake a card name for one', () => {
    const result = parseDecklistText('13 Treasures of Britain\n1 Xian Temple\n0 Zap!\n1000000000 Zap!', 'auto',
      (name) => name === '13 Treasures of Britain');
    expect(result.rows.map(({ name }) => name)).toEqual(['13 Treasures of Britain', 'Xian Temple']);
    expect(result.invalidRows).toEqual(['0 Zap!', '1000000000 Zap!']);
    expect(decklistNameKey(' Merlin’s   Staff ')).toBe("merlin's staff");
  });
});
