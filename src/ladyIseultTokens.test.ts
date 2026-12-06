import { describe, expect, it } from 'vitest';
import {
  activateAvatarSpecialForTest, damageUnit, disableUnitUntilNextTurn, startGameForTest,
  type Card, type Game, type Token,
} from './App';

function setup() {
  const avatar = (name: string): Extract<Card, { kind: 'Avatar' }> => ({
    id: name, kind: 'Avatar', name, code: name === 'Druid' ? 'DRUID' : 'SORCERER', element: 'Earth', power: 1, life: 20,
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('Druid') }, 2: { card: avatar('Sorcerer') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  const { x, y } = game.avatars[1];
  game.board[y][x].site = { id: 'village', type: 'Site', name: 'Humble Village', controller: 1, elements: ['Earth'], isWater: false };
  activateAvatarSpecialForTest(game, 1);
  const bruin = game.board[y][x].units.find(u => u.name === 'Bruin')!;
  const lady = unit(game, 'Lady Iseult', x, y);
  return { game, lady, bruin, cell: game.board[y][x] };
}

function unit(game: Game, name: string, x: number, y: number): Token {
  const card: Extract<Card, { kind: 'Unit' }> = {
    id: name + '-card', kind: 'Unit', name, element: 'Earth', cost: 1, threshold: {}, power: 1, spellcaster: false,
  };
  const token: Token & { _srcCard: Card } = {
    id: name, name, kind: 'Token', player: 1, element: 'Earth', x, y, region: 'surface',
    power: 1, tapped: false, carrying: [], _srcCard: card,
  };
  game.board[y][x].units.push(token);
  return token;
}

describe('Lady Iseult replaces the death before token departure rules apply', () => {
  it('banishes Bruin instead of killing him or returning him as a playable card', () => {
    const { game, bruin, cell } = setup();
    expect(bruin).toBeDefined();
    damageUnit(game, bruin, 4);
    expect(cell.units).not.toContain(bruin);
    expect(game.queue.some(event => event.type === 'UNIT_DIED' && event.unitId === bruin.id)).toBe(false);
    expect(game.handSpells[1]).toEqual([]);
    expect(game.cemetery[1]).toEqual([]);
    expect(game.log[0]).toMatch(/Bruin .*banished/);
  });

  it('still returns an actual minion card to hand', () => {
    const { game, cell, lady } = setup();
    const ally = unit(game, 'Field Laborers', lady.x, lady.y);
    damageUnit(game, ally, 1);
    expect(cell.units).not.toContain(ally);
    expect(game.handSpells[1]).toEqual([expect.objectContaining({ name: 'Field Laborers' })]);
    expect(game.queue.some(event => event.type === 'UNIT_DIED' && event.unitId === ally.id)).toBe(false);
  });

  it('does not protect Bruin with a disabled Lady Iseult', () => {
    const { game, lady, bruin } = setup();
    disableUnitUntilNextTurn(game, lady, 2, 'Test');
    damageUnit(game, bruin, 4);
    expect(game.queue.some(event => event.type === 'UNIT_DIED' && event.unitId === bruin.id)).toBe(true);
  });
});
