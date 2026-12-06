import { describe, expect, it } from 'vitest';
import {
  endTurnForTest,
  resolveMesterStoorWormSweep,
  startGameForTest,
  withModalQueueForTest,
  type Card,
  type Game,
  type Token,
} from './App';

type UnitCard = Extract<Card, { kind: 'Unit' }>;
function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.phase = 'Main';
  game.turn = 1;
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `s-${x}-${y}`, type: 'Site', name: 'Pond', controller: 1, elements: ['Water'], isWater: true };
  }
  return game;
}

function minion(game: Game, name: string, x: number, y: number, options: Partial<Token> = {}): Token {
  const token: Token & { _srcCard?: UnitCard } = {
    id: name, kind: 'Token', player: 2, name, x, y, region: 'surface', element: 'Water',
    tapped: false, carrying: [], damage: 0, power: 5, ...options,
  };
  token._srcCard = { id: `card-${name}`, kind: 'Unit', name, element: 'Water',
    cost: 5, threshold: {}, power: token.power, submerge: token.submerge, spellcaster: token.spellcaster };
  game.board[y][x].units.push(token);
  return token;
}

describe('Mester Stoor Worm', () => {
  it.each([
    { dir: 'N', origin: [2, 3], tiles: [[1, 2], [2, 2], [3, 2], [2, 1]], beyond: [2, 0] },
    { dir: 'S', origin: [2, 0], tiles: [[1, 1], [2, 1], [3, 1], [2, 2]], beyond: [2, 3] },
    { dir: 'E', origin: [0, 1], tiles: [[1, 0], [1, 1], [1, 2], [2, 1]], beyond: [3, 1] },
    { dir: 'W', origin: [4, 1], tiles: [[3, 0], [3, 1], [3, 2], [2, 1]], beyond: [1, 1] },
  ] as const)('uses the printed grid facing $dir, not a straight line', ({ dir, origin, tiles, beyond }) => {
    const game = setup();
    const worm = minion(game, 'Mester Stoor Worm', origin[0], origin[1], { player: 1 });
    const targets = tiles.map(([x, y], index) => minion(game, `victim-${index}`, x, y, { player: index === 0 ? 1 : 2 }));
    const overshoot = minion(game, 'beyond', beyond[0], beyond[1]);
    const underwater = minion(game, 'underwater', tiles[0][0], tiles[0][1], { region: 'underwater', submerge: true });
    const sameLocation = minion(game, 'origin', origin[0], origin[1]);
    expect(resolveMesterStoorWormSweep(game, 1, worm.id, dir)).toBe(true);
    expect(worm.tapped).toBe(true);
    for (const target of targets) {
      expect(target.damage).toBe(1);
      expect(game.board[target.y][target.x].units).not.toContain(target);
    }
    for (const survivor of [overshoot, underwater, sameLocation]) {
      expect(survivor.damage).toBe(0);
      expect(game.board[survivor.y][survivor.x].units).toContain(survivor);
    }
    expect(resolveMesterStoorWormSweep(game, 1, worm.id, dir)).toBe(false);
  });

  it('clips the board edge and respects Ward, Lethal, and ordinary Avatar damage', () => {
    const game = setup();
    const worm = minion(game, 'Mester Stoor Worm', 0, 1, { player: 1 });
    const hydra = minion(game, 'Seirawan Hydra', 1, 0);
    const warded = minion(game, 'Warded', 0, 0) as Token & { _ward?: number };
    warded._ward = 1;
    const avatar = game.avatars[2];
    game.board[avatar.y][avatar.x].units = game.board[avatar.y][avatar.x].units.filter(unit => unit !== avatar);
    Object.assign(avatar, { x: 1, y: 0, region: 'surface' });
    game.board[0][1].units.push(avatar);
    expect(resolveMesterStoorWormSweep(game, 1, worm.id, 'N')).toBe(true);
    expect(game.board[0][1].units).not.toContain(hydra);
    expect(game.board[0][0].units).toContain(warded);
    expect(warded._ward ?? 0).toBe(0);
    expect(avatar.life).toBe(19);
  });
});

describe('Thin Ice', () => {
  it('forces all qualifying minions underwater without granting Submerge', () => {
    const game = setup();
    game.board[1][1].site!.name = 'Thin Ice';
    const recruit = minion(game, 'Surface Recruit', 1, 1, { power: 3 });
    const diver = minion(game, 'Regular Diver', 1, 1, { power: 2, submerge: true, player: 1 });
    endTurnForTest(game);
    expect(game.board[1][1].units).not.toContain(recruit);
    expect(recruit.submerge).not.toBe(true);
    expect(game.cemetery[2].map(card => card.name)).toContain(recruit.name);
    expect(game.board[1][1].units).toContain(diver);
    expect(diver.region).toBe('underwater');
  });

  it('does not kill a minion if Iceberg prevents the move', () => {
    const game = setup();
    game.board[1][1].site!.name = 'Thin Ice';
    game.board[1][2].site!.name = 'Iceberg';
    const recruit = minion(game, 'Surface Recruit', 1, 1);
    endTurnForTest(game);
    expect(game.board[1][1].units).toContain(recruit);
    expect(recruit.region).toBe('surface');
    expect(recruit.submerge).not.toBe(true);
    expect(game.cemetery[2]).toHaveLength(0);
  });

  it('uses the average attack and defense for a minion with split power', () => {
    const game = setup();
    game.board[1][1].site!.name = 'Thin Ice';
    const recruit = minion(game, 'Split Power Minion', 1, 1, { power: undefined, atk: 3, def: 7 });
    endTurnForTest(game);
    expect(game.board[1][1].units).not.toContain(recruit);
    expect(game.cemetery[2].map(card => card.name)).toContain(recruit.name);
  });

  it('rounds each split power down before adding the total', () => {
    const game = setup();
    game.board[1][1].site!.name = 'Thin Ice';
    const pair = [minion(game, 'First Split Power Minion', 1, 1, { power: undefined, atk: 3, def: 2 }),
      minion(game, 'Second Split Power Minion', 1, 1, { power: undefined, atk: 3, def: 2 })];
    endTurnForTest(game);
    expect(game.board[1][1].units).toEqual(expect.arrayContaining(pair));
    expect(game.log.some(line => line.includes('Thin Ice cracks'))).toBe(false);
  });

  it('checks power at resolution after Questing Beast moves away', async () => {
    const game = setup();
    game.board[1][1].site!.name = 'Thin Ice';
    const recruit = minion(game, 'Surface Recruit', 1, 1, { power: 2 });
    const beast = minion(game, 'Questing Beast', 1, 1, { player: 1 });
    await withModalQueueForTest(request => {
      if (request.kind === 'single' && request.title === 'Questing Beast') {
        request.resolve(request.options.find(option => option.label === 'Tile 2 [surface]')?.value ?? null);
      }
    }, async () => {
      endTurnForTest(game);
      await new Promise<void>(resolve => setImmediate(resolve));
    });
    expect(beast.y).toBe(0);
    expect(game.board[1][1].units).toContain(recruit);
    expect(recruit.region).toBe('surface');
    expect(game.log.some(line => line.includes('Thin Ice cracks'))).toBe(false);
  });
});
