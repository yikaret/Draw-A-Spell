import { describe, expect, it } from 'vitest';
import { runSpell } from './abilities/spells';
import { startGameForTest, withModalQueueForTest, type Card, type Token } from './App';

const unit = (id: string, name: string, subTypes: string[]): Extract<Card, { kind: 'Unit' }> => ({
  id, name, kind: 'Unit', element: 'Earth', rarity: 'Ordinary', subTypes,
  cost: 2, power: 2, threshold: {}, spellcaster: undefined,
});

function fixture() {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', power: 1, life: 20 });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  const source = unit('source', 'Ordinary Mortal', ['Mortal']);
  const host: Token & { _srcCard: typeof source } = {
    id: 'host', name: source.name, kind: 'Token', element: 'Earth', player: 1,
    x: 1, y: 1, region: 'surface', tapped: false, power: 2, damage: 0, carrying: [],
    summonedThisTurn: false, subTypes: ['Mortal'], _srcCard: source,
  };
  const cell = game.board[host.y][host.x];
  cell.site = { id: 'site', name: 'Site', type: 'Site', controller: 1, elements: [], isWater: false };
  cell.units.push(host);
  return { game, host, cell };
}

describe('optional effects of already-cast Magic', () => {
  it.each([false, true])('Knighthood asks with one eligible card (accept: %s)', async accept => {
    const { game, host, cell } = fixture();
    const knight = unit('knight', 'Penitent Knight', ['Knight', 'Mortal']);
    game.handSpells[1] = [knight];
    let asked = false;
    const resolved = await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the summon choice');
      asked = true;
      expect(request.title).toBe('Knighthood');
      expect(request.pid).toBe(1);
      expect(request.allowCancel).toBe(true);
      expect(request.options).toHaveLength(1);
      expect(game.handSpells[1]).toEqual([knight]);
      expect(cell.units).toEqual([host]);
      request.resolve(accept ? 0 : null);
    }, () => runSpell(game, 1, { name: 'Knighthood' }, { kind: 'immediate' }));
    expect(resolved).toBe(true);
    expect(asked).toBe(true);
    expect(cell.units.some(piece => piece.name === knight.name)).toBe(accept);
    expect(game.handSpells[1]).toEqual(accept ? [] : [knight]);
  });

  it.each([false, true])('Shapeshift asks with one new form and bottoms the other revealed cards (accept: %s)', async accept => {
    const { game, host } = fixture();
    const form = unit('form', 'Test Beast', ['Beast']);
    const otherSpells: Card[] = Array.from({ length: 5 }, (_, i) => ({
      kind: 'Spell', name: 'Lightning Bolt', spellCode: 'LIGHTNING_BOLT', id: `spell-${i}`,
      cost: 2, element: 'Air', threshold: {},
    }));
    game.decks[1].spellbook = [form, ...otherSpells];
    let asked = false;
    const resolved = await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the new form choice');
      asked = true;
      expect(request.title).toBe('Shapeshift');
      expect(request.pid).toBe(1);
      expect(request.cancelLabel).toBe('Keep current form');
      expect(game.decks[1].spellbook[0]).toBe(form);
      request.resolve(accept ? 0 : null);
    }, () => runSpell(game, 1, { name: 'Shapeshift' }, { kind: 'click', x: host.x, y: host.y }));
    expect(resolved).toBe(true);
    expect(asked).toBe(true);
    expect(host.name).toBe(accept ? form.name : 'Ordinary Mortal');
    expect(game.decks[1].spellbook[0]).toBe(otherSpells[4]);
    expect(game.decks[1].spellbook).toHaveLength(accept ? 5 : 6);
    expect(game.decks[1].spellbook.includes(form)).toBe(!accept);
  });
});
