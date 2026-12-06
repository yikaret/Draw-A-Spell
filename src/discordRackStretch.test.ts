import { describe, expect, it } from 'vitest';
import {
  disableUnitUntilNextTurn, moveUnitTo, neighborsFor, startGameForTest, triggerRackStretch, unitArrayAtRegion,
  withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';

function setup(power: number) {
  const avatar = (id: string, strength: number): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: strength, life: 20,
  });
  const game = startGameForTest({ avatars: { 1: { card: avatar('p1', 1) }, 2: { card: avatar('p2', power) } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  Object.assign(game, { turn: 1, turnNumber: 5, phase: 'Main' });
  for (const [y, row] of game.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, name: 'Test Ground', type: 'Site', controller: 1, elements: ['Earth'], isWater: false };
  }
  const target = game.avatars[2];
  const bearer: Token = { id: 'rack-bearer', kind: 'Token', name: 'Ogre Goons', player: 1, power: 3,
    x: target.x, y: target.y, region: 'surface', element: 'Fire', damage: 0, tapped: false, carrying: ['rack'] };
  game.board[bearer.y][bearer.x].units.push(bearer);
  const rack: Artifact = { id: 'rack', kind: 'Artifact', name: 'The Rack', owner: 1, player: 1, x: bearer.x, y: bearer.y,
    region: 'surface', carriedBy: bearer.id };
  game.artifacts.push(rack);
  return { game, bearer, target };
}

const unitIds = (game: Game, x: number, y: number) => unitArrayAtRegion(game, x, y, 'surface').map(unit => unit.id);

describe('The Rack enters a legal new location without moving', () => {
  it.each(['high power', 'silenced Hollows', 'low power'] as const)(
    'respects Gnome Hollows for The Rack (%s)', async condition => {
      const { game, bearer, target } = setup(condition === 'low power' ? 2 : 3);
      const { x, y } = target;
      const hollows = game.board[y][x - 1].site!;
      hollows.name = 'Gnome Hollows';
      if (condition === 'silenced Hollows') Object.assign(hollows, { _sinterfeeSilenced: true });
      game.board[y][x + 1].site!.name = 'Troll Bridge';
      const allowed = condition !== 'high power';

      await withModalQueueForTest(request => {
        if (request.kind !== 'single' || request.title !== 'The Rack') throw new Error(request.title);
        expect(request.options.some(option => option.value === `${x - 1},${y}`)).toBe(allowed);
        request.resolve(`${x + (allowed ? -1 : 1)},${y}`);
      }, () => triggerRackStretch(game, bearer, target));

      expect(target).toMatchObject({ x, y, life: allowed ? 18 : 15 });
      expect(unitIds(game, x, y)).toContain(target.id);
      if (allowed) expect(unitIds(game, x - 1, y)).toContain(target.id);
      else {
        expect(unitIds(game, x - 1, y)).not.toContain(target.id);
        expect(unitIds(game, x + 1, y)).toContain(target.id);
        expect(game.log).toContain('Troll Bridge strikes Sorcerer for 3.');
      }
      expect(game.log.some(line => /^Sorcerer moves/.test(line))).toBe(false);
    },
  );

  it('does not treat the stretch as traversing a Perilous Bridge border', async () => {
    const { game, bearer, target } = setup(3);
    const x = target.x;
    expect(moveUnitTo(game, target, x, 1, 'surface')).toBe(true);
    game.board[1][x].site!.name = 'Perilous Bridge';
    expect(neighborsFor(target, game, { maxSteps: 1 }).some(option => option.x === x && option.y === 0)).toBe(false);

    await withModalQueueForTest(request => {
      if (request.kind !== 'single' || request.title !== 'The Rack') throw new Error(request.title);
      expect(request.options.some(option => option.value === `${x},0`)).toBe(true);
      request.resolve(`${x},0`);
    }, () => triggerRackStretch(game, bearer, target));

    expect(target).toMatchObject({ x, y: 1, life: 18 });
    expect(unitIds(game, x, 0)).toContain(target.id);
  });

  it.each(['active', 'disabled', 'dog cannot enter'] as const)(
    'dispatches Cerberus’s teleport from a Rack entry (%s)', async condition => {
      const { game, bearer, target } = setup(2);
      const { x, y } = target;
      const dog: Token = { id: 'dog', kind: 'Token', player: target.player, name: 'Cerberus in Chains', power: 5,
        x, y, region: 'surface', element: 'Fire', damage: 0, tapped: false, carrying: [] };
      game.board[y][x].units.push(dog);
      if (condition === 'disabled') expect(disableUnitUntilNextTurn(game, dog, 1, 'Freeze')).toBe(true);
      if (condition === 'dog cannot enter') game.board[y][x + 1].site!.name = 'Gnome Hollows';

      await withModalQueueForTest(request => {
        if (request.kind !== 'single' || request.title !== 'The Rack') throw new Error(request.title);
        expect(request.options.some(option => option.value === `${x + 1},${y}`)).toBe(true);
        request.resolve(`${x + 1},${y}`);
      }, () => triggerRackStretch(game, bearer, target));

      const followed = condition === 'active';
      expect(target).toMatchObject({ x, y, life: 18 });
      expect(unitIds(game, x + 1, y)).toContain(target.id);
      expect(dog).toMatchObject({ x: followed ? x + 1 : x, y, tapped: false });
      expect(game.log.includes('Cerberus in Chains teleports to stay by its master.')).toBe(followed);
    },
  );
});
