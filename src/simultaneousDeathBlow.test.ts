import { describe, expect, it, vi } from 'vitest';
import {
  damageUnit, fight, startGameForTest, withSimultaneousDamage,
  type Card, type Game, type Token,
} from './App';
import { createCPU } from './ai/aiRuntime';
import { SorceryRulesAdapter } from './ai/sorceryRulesAdapter';
import type { RulesAdapter } from './ai/rulesAdapter';
import { gameOverForWinner } from './rules/gameOutcome';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1; game.turnNumber = 7; game.phase = 'Main';
  (game as any)._cpuPlayerIds = [1, 2];
  for (const row of game.board) for (const cell of row) cell.units = [];
  game.board[2][2].site = { id: 'arena', type: 'Site', name: 'Valley', controller: 1, elements: ['Earth'], isWater: false };
  for (const avatar of Object.values(game.avatars)) {
    avatar.x = 2; avatar.y = 2; avatar.region = 'surface'; avatar.life = 0; avatar.deathsDoor = true;
    game.board[2][2].units.push(avatar);
  }
  game.protectedDD = { 1: false, 2: false };
  return game;
}

describe('November 2026 simultaneous Death Blows', () => {
  it('defers terminal outcomes until a simultaneous damage event is complete and declares a draw for both Death Blows', () => {
    const game = setup();
    withSimultaneousDamage(game, () => {
      damageUnit(game, game.avatars[1], 1, { isDamage: true });
      expect(game.winner).toBeNull();
      damageUnit(game, game.avatars[2], 1, { isDamage: true });
      expect(game.winner).toBeNull();
    });
    expect(game.winner).toBe('draw');
    expect(game.log.filter(line => line.includes('game is a draw'))).toHaveLength(1);
    expect(game.log.some(line => /Player [12] wins/.test(line))).toBe(false);
  });

  it('draws a normal Avatar-vs-Avatar strike exchange at Death’s Door', () => {
    const game = setup();
    fight(game, game.avatars[1], [game.avatars[2]], true);
    expect(game.winner, game.log.join('\n')).toBe('draw');
  });

  it.each([1, 2] as const)('lets Player %s win with first strike before a normal counterstrike can cause a second Death Blow', firstStriker => {
    const game = setup();
    (game as any)._strikeFirstThisTurn = { [firstStriker]: game.turnNumber };
    fight(game, game.avatars[1], [game.avatars[2]], true);
    expect(game.winner).toBe(firstStriker);
    expect(game.log.some(line => line.includes('game is a draw'))).toBe(false);
  });

  it('draws when both Avatars strike first simultaneously', () => {
    const game = setup();
    (game as any)._strikeFirstThisTurn = { 1: game.turnNumber, 2: game.turnNumber };
    fight(game, game.avatars[1], [game.avatars[2]], true);
    expect(game.winner, game.log.join('\n')).toBe('draw');
  });

  it('does not count the protected turn at Death’s Door as an actual Death Blow', () => {
    const game = setup(); game.protectedDD[1] = true;
    withSimultaneousDamage(game, () => {
      damageUnit(game, game.avatars[1], 1, { isDamage: true });
      damageUnit(game, game.avatars[2], 1, { isDamage: true });
    });
    expect(game.winner).toBe(1);
  });

  it('does not count damage prevented by Ward as an actual Death Blow', () => {
    const game = setup(); (game.avatars[1] as any)._ward = 1;
    withSimultaneousDamage(game, () => {
      damageUnit(game, game.avatars[1], 1, { isDamage: true });
      damageUnit(game, game.avatars[2], 1, { isDamage: true });
    });
    expect(game.winner).toBe(1);
    expect((game.avatars[1] as any)._ward ?? 0).toBe(0);
  });

  it('does not count zero damage as an actual Death Blow', () => {
    const game = setup();
    withSimultaneousDamage(game, () => {
      damageUnit(game, game.avatars[1], 0, { isDamage: true });
      damageUnit(game, game.avatars[2], 0, { isDamage: true });
    });
    expect(game.winner).toBeNull();
    expect(game.protectedDD).toEqual({ 1: false, 2: false });
  });

  it('keeps sequential Death Blows separate and never overwrites the first ordinary winner', () => {
    const game = setup();
    damageUnit(game, game.avatars[1], 1, { isDamage: true });
    expect(game.winner).toBe(2);
    damageUnit(game, game.avatars[2], 1, { isDamage: true });
    expect(game.winner).toBe(2);
    expect(game.log.some(line => line.includes('game is a draw'))).toBe(false);
  });

  it('shares the same pending Avatar outcome across nested simultaneous scopes and flushes minion deaths', () => {
    const game = setup();
    const minion: Token = { id: 'unit', kind: 'Token', name: 'Test unit', player: 1, element: 'Earth', x: 2, y: 2, region: 'surface', power: 1, damage: 0, carrying: [], tapped: false };
    game.board[2][2].units.push(minion);
    withSimultaneousDamage(game, () => {
      damageUnit(game, minion, 1, { isDamage: true });
      damageUnit(game, game.avatars[1], 1, { isDamage: true });
      withSimultaneousDamage(game, () => damageUnit(game, game.avatars[2], 1, { isDamage: true }));
    });
    expect(game.winner).toBe('draw');
    expect(game.board[2][2].units.some(unit => unit.id === minion.id)).toBe(false);
    expect(game.log.filter(line => line.includes('game is a draw'))).toHaveLength(1);
  });

  it('retains a terminal draw through JSON game sync and never fabricates a winning player in AI views', () => {
    const game = setup(); game.winner = 'draw';
    const restored = JSON.parse(JSON.stringify(game)) as Game;
    expect(restored.winner).toBe('draw'); expect(Boolean(restored.winner)).toBe(true);
    expect(gameOverForWinner(restored.winner)).toEqual({ reason: 'Game drawn' });
    expect(gameOverForWinner(2)).toEqual({ winner: '2', reason: 'Game concluded' });
    expect(gameOverForWinner(null)).toBeUndefined();
    const adapter = new SorceryRulesAdapter();
    const state = adapter.fromEngine(restored);
    expect(state.gameOver).toEqual({ reason: 'Game drawn' });
    expect(adapter.getLegalActions(state, '1')).toEqual([]);
    const getLegalActions = vi.fn(() => []);
    const cpu = createCPU({ getLegalActions, simulate: state => state, isTerminalAction: () => false, isMyTurn: () => true } as RulesAdapter, '1');
    expect(cpu.takeOneAction(state)).toEqual({ state, action: null });
    expect(cpu.chooseReaction(state)).toBeNull(); expect(getLegalActions).not.toHaveBeenCalled();
  });
});
