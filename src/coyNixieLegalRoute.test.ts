import { describe, expect, it } from 'vitest';
import { resolveCoyNixieLure, startGameForTest, withModalQueueForTest, type Card, type Game, type Token } from './App';

function board(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20 });
  const g = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3;
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { id: `s${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Earth'], isWater: false };
  }));
  g.board[2][2].site!.name = 'Perilous Bridge';
  return g;
}

function minion(g: Game, name: string, x: number, y: number, player: 1 | 2, extra: Partial<Token> = {}): Token {
  const unit: Token = { name, id: name, kind: 'Token', x, y, player, tapped: false, damage: 0,
    region: 'surface', power: 3, element: 'Earth', carrying: [], ...extra };
  g.board[y][x].units.push(unit);
  return unit;
}

function giant(g: Game, x: number, y: number): Token {
  const unit = minion(g, 'Mountain Giant', x, y, 2, { size2x2: true });
  const footprint = [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]
    .map(([tx, ty]) => ({ x: tx, y: ty, region: 'surface' as const }));
  Object.assign(unit, { _multiTileLocations: footprint });
  for (const loc of footprint.slice(1)) g.board[loc.y][loc.x].units.push(unit);
  return unit;
}

describe('Coy Nixie’s shortest legal route', () => {
  it('offers both equal detours around the closed edge, and executes only one step', async () => {
    const g = board();
    const nixie = minion(g, 'Coy Nixie', 2, 2, 1);
    const enemy = minion(g, 'Ground enemy', 2, 1, 2, { movementPlus: 2 });
    await withModalQueueForTest(request => {
      if (request.kind !== 'single' || request.title !== 'Coy Nixie — Step Toward') throw new Error('Expected detour choice');
      expect(request.options.map(option => option.value)).toEqual([
        { x: 3, y: 1, region: 'surface' }, { x: 1, y: 1, region: 'surface' },
      ]);
      request.resolve(request.options[0].value);
    }, async () => expect(await resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).toBe(true));
    expect(enemy).toMatchObject({ x: 3, y: 1, tapped: true });
    expect(g.log).toContain('Ground enemy detours toward Coy Nixie — this step starts a shortest legal route.');
  });

  it('excludes a longer detour even when its first step is legal', async () => {
    const g = board();
    g.board[2][1].site = null;
    const nixie = minion(g, 'Coy Nixie', 2, 2, 1);
    const enemy = minion(g, 'Ground enemy', 2, 1, 2);
    await withModalQueueForTest(() => { throw new Error('Only one shortest first step should be available'); },
      async () => expect(await resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).toBe(true));
    expect(enemy).toMatchObject({ x: 3, y: 1, tapped: true });
  });

  it('keeps the enemy in place and taps it if no route reaches Nixie', async () => {
    const g = board();
    for (let x = 0; x < g.width; x++) if (x !== 2) g.board[2][x].site = null;
    const nixie = minion(g, 'Coy Nixie', 2, 2, 1);
    const enemy = minion(g, 'Ground enemy', 2, 1, 2);
    await expect(resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).resolves.toBe(true);
    expect(enemy).toMatchObject({ x: 2, y: 1, tapped: true });
    expect(g.log).toContain('Coy Nixie — Ground enemy has no legal route toward her, so the lure does not move it.');
  });

  it('does not treat the enemy’s own step as an enemy movement effect', async () => {
    const g = board();
    g.board[2][2].site!.name = 'Steppe';
    const nixie = minion(g, 'Coy Nixie', 2, 2, 1);
    const enemy = minion(g, 'Iron Man Talus', 2, 1, 2);
    await expect(resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).resolves.toBe(true);
    expect(enemy).toMatchObject({ x: 2, y: 2, tapped: true });
    expect(g.log).toContain('Iron Man Talus steps toward Coy Nixie.');
  });

  it('does not move an oversized minion that already shares Coy Nixie’s location', async () => {
    const g = board();
    const nixie = minion(g, 'Coy Nixie', 2, 2, 1);
    const enemy = giant(g, 1, 1);
    await expect(resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).resolves.toBe(true);
    expect(enemy).toMatchObject({ x: 1, y: 1, tapped: true });
    expect(g.log).not.toContainEqual(expect.stringContaining('no legal route'));
  });

  it('can reach Coy Nixie on the board edge with the edge of a giant’s footprint', async () => {
    const g = board();
    const nixie = minion(g, 'Coy Nixie', 4, 2, 1);
    const enemy = giant(g, 2, 1);
    await expect(resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).resolves.toBe(true);
    expect(enemy).toMatchObject({ x: 3, y: 1, tapped: true });
    expect(g.board[2][4].units).toContain(enemy);
  });
});
