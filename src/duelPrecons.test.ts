import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PRECONS, PRECON_COLLECTIONS, parseLine } from '../decks/decks';
import { buildPreconDeck, fetchLocalPool, startGameWithConfig, type Card } from './App';

let pool: Card[];
beforeAll(async () => {
  const source = readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', async () => new Response(source, { status: 200 }));
  try { pool = await fetchLocalPool(); } finally { vi.unstubAllGlobals(); }
});

describe('Frost Mage vs. Lavamancer starter decks', () => {
  it.each(['Frost Mage', 'Lavamancer'] as const)('loads every %s card into the correct pile', name => {
    const list = [...PRECONS[name], ...PRECON_COLLECTIONS[name]].map(row => parseLine(row).name);
    const catalog = new Set(pool.map(card => card.name));
    expect(list.filter(card => !catalog.has(card)), 'every deck entry should resolve to a catalog card').toEqual([]);
    const deck = buildPreconDeck(name, pool);
    expect(deck.avatar).toMatchObject({ name, kind: 'Avatar' });
    expect(deck.atlas).toHaveLength(30);
    expect(deck.atlas.every(card => card.kind === 'Site')).toBe(true);
    expect(deck.spellbook).toHaveLength(60);
    expect(deck.spellbook.some(card => card.kind === 'Site' || card.kind === 'Avatar')).toBe(false);
    expect(deck.collection).toHaveLength(10);
    const ids = [deck.avatar!, ...deck.atlas, ...deck.spellbook, ...deck.collection!].map(card => card.id);
    expect(new Set(ids).size).toBe(101);
  });

  it('retains product quantities and the current Fireball and Polar Bears print rules', () => {
    const lava = buildPreconDeck('Lavamancer', pool);
    const frost = buildPreconDeck('Frost Mage', pool);
    const fireballs = lava.spellbook.filter(card => card.name === 'Fireball');
    expect(fireballs).toHaveLength(3);
    fireballs.forEach(card => expect(card).toMatchObject({ kind: 'Spell', cost: 4, setName: 'Frost Mage vs. Lavamancer' }));
    const bears = frost.spellbook.filter(card => card.name === 'Polar Bears');
    expect(bears).toHaveLength(4);
    bears.forEach(card => expect(card).toMatchObject({ kind: 'Unit', cost: 3, power: 3 }));
    expect(lava.atlas.filter(card => card.name === 'Landslide')).toHaveLength(3);
    expect(lava.collection?.filter(card => card.name === 'Hellhounds')).toHaveLength(2);
    expect(frost.atlas.filter(card => card.name === 'Winter River')).toHaveLength(4);
    expect(frost.collection).toContainEqual(expect.objectContaining({ name: 'Arc Lightning' }));
  });

  it('starts the boxed matchup without drawing a Collection card into either opening hand', () => {
    const frost = buildPreconDeck('Frost Mage', pool);
    const lava = buildPreconDeck('Lavamancer', pool);
    const game = startGameWithConfig({
      avatars: { 1: { card: frost.avatar! }, 2: { card: lava.avatar! } },
      decks: { 1: frost, 2: lava },
    }, 'cpu', { skipMulligan: true });
    expect([game.avatars[1].avatarCode, game.avatars[2].avatarCode]).toEqual(['FROST_MAGE', 'LAVAMANCER']);
    for (const pid of [1, 2] as const) {
      expect(game.decks[pid].atlas.length + game.handAtlas[pid].length).toBe(30);
      expect(game.decks[pid].spellbook.length + game.handSpells[pid].length).toBe(60);
      expect(game.decks[pid].collection).toHaveLength(10);
    }
  });
});
