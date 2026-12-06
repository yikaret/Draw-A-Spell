import { describe, expect, it } from 'vitest';
import {
  activateRiverRapids, moveAlongBasicMovementPath, neighborsFor, runPlacedSiteGenesisForTest,
  settleTriggeredWork, startGameForTest, type Artifact, type Card, type Game, type Token,
} from './App';

function realm(): Game {
  const sorcerer: Extract<Card, { kind: 'Avatar' }> = {
    id: 'avatar', kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1,
  };
  const g = startGameForTest({
    avatars: { 1: { card: sorcerer }, 2: { card: { ...sorcerer, id: 'opponent' } } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  Object.assign(g, { turn: 1, turnNumber: 4, phase: 'Main' });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site:${x},${y}`, name: 'Valley', type: 'Site', controller: 1, elements: ['Earth'], isWater: false };
  }
  return g;
}

function unit(g: Game, name: string, x: number, y: number, extras: Partial<Token> = {}): Token {
  const minion: Token = {
    id: name, name, kind: 'Token', player: 1, x, y, region: 'surface', element: 'Earth',
    power: 3, tapped: false, damage: 0, carrying: [], ...extras,
  };
  g.board[y][x].units.push(minion);
  return minion;
}

function makeRiverRapids(g: Game) {
  Object.assign(g.board[1][1].site!, { name: 'River Rapids', isWater: true, elements: ['Water'] });
}

function reaches(g: Game, mover: Token, to: { x: number; y: number; region: Token['region'] }): boolean {
  return neighborsFor(mover, g, { maxSteps: 1, allowFreeSteps: false })
    .some(p => p.x === to.x && p.y === to.y && p.region === to.region);
}

describe('River Rapids forced push', () => {
  it.each([false, true])('keeps a surface minion in the region even if it has Voidwalk (%s)', async voidwalk => {
    const g = realm();
    makeRiverRapids(g);
    const mover = unit(g, 'Voided current passenger', 1, 1, { voidwalk });
    g.board[2][1].site = null;
    expect(await activateRiverRapids(g, 1, 1, 1, `${mover.id}:1,2,void`)).toBe(false);
    expect(mover).toMatchObject({ x: 1, y: 1, region: 'surface' });
    expect(g.board[1][1].units).toContain(mover);
    expect(g.banished[1]).toHaveLength(0);
    // An illegal destination doesn't consume once-per-turn use.
    expect(await activateRiverRapids(g, 1, 1, 1, `${mover.id}:0,1,surface`)).toBe(true);
    expect(mover).toMatchObject({ x: 0, y: 1, region: 'surface' });
  });

  it.each(['grounded', 'airborne', 'silenced bridge'] as const)('respects the same ground border rule: %s', async setting => {
    const g = realm();
    makeRiverRapids(g);
    g.board[2][1].site!.name = 'Perilous Bridge';
    const mover = unit(g, 'Bridge current passenger', 1, 1, { airborne: setting === 'airborne' });
    if (setting === 'silenced bridge') {
      g.board[3][1].site!.name = 'Leadworks';
      await settleTriggeredWork(g, () => runPlacedSiteGenesisForTest(g, 1, 1, 3, {
        kind: 'Site', id: 'leadworks', name: 'Leadworks', elements: ['Earth'],
      }));
    }
    expect(await activateRiverRapids(g, 1, 1, 1, `${mover.id}:1,2,surface`)).toBe(setting !== 'grounded');
    expect(mover.y).toBe(setting === 'grounded' ? 1 : 2);
  });

  it('can push an underwater minion to connected underwater, not the surface of that destination', async () => {
    const g = realm();
    makeRiverRapids(g);
    Object.assign(g.board[2][1].site!, { name: 'River Bend', isWater: true, elements: ['Water'] });
    const mover = unit(g, 'Submerged current passenger', 1, 1, { region: 'underwater', submerge: true });
    expect(await activateRiverRapids(g, 1, 1, 1, `${mover.id}:1,2,surface`)).toBe(false);
    expect(await activateRiverRapids(g, 1, 1, 1, `${mover.id}:1,2,underwater`)).toBe(true);
    expect(mover).toMatchObject({ x: 1, y: 2, region: 'underwater' });
  });

  it('needs a truly connected seam for a push, even when the same unit could take its own seam step', async () => {
    const g = realm();
    Object.assign(g.board[0][1].site!, { name: 'River Rapids', isWater: true, elements: ['Water'] });
    unit(g, 'Polar Explorers', 1, 0);
    const mover = unit(g, 'Seam current passenger', 1, 0);
    const dest = { x: 1, y: 3, region: 'surface' } as const;
    expect(reaches(g, mover, dest)).toBe(true);
    expect(await activateRiverRapids(g, 1, 1, 0, `${mover.id}:1,0,surface`)).toBe(false);
    expect(await activateRiverRapids(g, 1, 1, 0, `${mover.id}:1,3,surface`)).toBe(false);
    const globe: Artifact = {
      id: 'globe', kind: 'Artifact', name: 'Magellan Globe', owner: 1, player: null,
      x: 0, y: 1, region: 'surface', carriedBy: null,
    };
    g.artifacts.push(globe);
    g.board[1][0].artifacts.push(globe);
    expect(await activateRiverRapids(g, 1, 1, 0, `${mover.id}:1,3,surface`)).toBe(true);
    expect(mover).toMatchObject(dest);
  });
});

describe('Polar movement permission', () => {
  it('lets a same-location ally step immediately on a newly summoned Explorer, but no enemy or remote ally', () => {
    const g = realm();
    unit(g, 'Polar Explorers', 1, 0, { summonedThisTurn: true });
    const ally = unit(g, 'Same square ally', 1, 0);
    const remote = unit(g, 'Remote ally', 2, 0);
    const enemy = unit(g, 'Enemy', 1, 0, { player: 2 });
    const far = (u: Token) => ({ x: u.x, y: g.height - 1, region: u.region });
    expect([reaches(g, ally, far(ally)), reaches(g, remote, far(remote)), reaches(g, enemy, far(enemy))])
      .toEqual([true, false, false]);
    expect(moveAlongBasicMovementPath(g, ally, far(ally))).toMatchObject({ moved: true, reached: true });
    expect(g.board[g.height - 1][1].units).toContain(ally);
  });

  it('re-evaluates a Movement +1 route when the ally first reaches the Explorer', () => {
    const g = realm();
    unit(g, 'Polar Explorers', 1, 0);
    const ally = unit(g, 'Long route ally', 1, 1, { movementPlus: 1 });
    g.board[2][1].site = null; // No ordinary two-step route south.
    expect(moveAlongBasicMovementPath(g, ally, { x: 1, y: 3, region: 'surface' })).toMatchObject({ moved: true, reached: true });
  });

  it('requires the same region, and permits normal legal steps along a subterranean seam', () => {
    const g = realm();
    const explorer = unit(g, 'Polar Explorers', 1, 0, { region: 'underground', burrowing: true });
    const miner = unit(g, 'Ally below', 1, 0, { region: 'underground', burrowing: true });
    const surface = unit(g, 'Ally above', 1, 0);
    const below = { x: 1, y: 3, region: 'underground' } as const;
    expect(reaches(g, surface, { ...below, region: 'surface' })).toBe(false);
    expect(reaches(g, miner, below)).toBe(true);
    expect(moveAlongBasicMovementPath(g, explorer, below)).toMatchObject({ moved: true, reached: true });
    expect(reaches(g, miner, below)).toBe(false);
  });

  it.each(['Polar Bears', 'Polar Explorers', 'Ruler of Thul'])('removes seam movement from a silenced %s', name => {
    const g = realm();
    const mover = unit(g, name, 1, 0), ally = unit(g, 'Same location ally', 1, 0);
    const far = { x: 1, y: 3, region: 'surface' } as const;
    expect(reaches(g, mover, far)).toBe(true);
    expect(reaches(g, ally, far)).toBe(name !== 'Polar Bears');
    Object.assign(g, { _tempSilencedUnits: { [mover.id]: g.turnNumber + 1 } });
    expect(reaches(g, mover, far)).toBe(false);
    expect(reaches(g, ally, far)).toBe(false);
  });

  it('Thul grants movement globally to allies only, and Flat Realm Society shuts every seam grant', () => {
    const g = realm();
    unit(g, 'Ruler of Thul', 0, 1);
    unit(g, 'Polar Explorers', 1, 0, { player: 2 });
    const ally = unit(g, 'Thul ally', 1, 0), enemy = unit(g, 'Explorer ally', 1, 0, { player: 2 });
    const far = { x: 1, y: 3, region: 'surface' } as const;
    expect(reaches(g, ally, far)).toBe(true);
    expect(reaches(g, enemy, far)).toBe(true);
    expect(reaches(g, unit(g, 'Enemy elsewhere', 0, 0, { player: 2 }), { ...far, x: 0 })).toBe(false);
    unit(g, 'Flat Realm Society', 4, 2);
    expect(reaches(g, ally, far)).toBe(false);
    expect(reaches(g, enemy, far)).toBe(false);
  });
});
