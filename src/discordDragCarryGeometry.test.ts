import { describe, expect, it } from 'vitest';
import {
  isMinionDisabledHere, resolveGargantulaGenesis, resolveSnowball, startGameForTest, unitArrayAtRegion,
  type Artifact, type Card, type Game, type Token,
} from './App';

function realm(): Game {
  const sorcerer: Extract<Card, { kind: 'Avatar' }> = {
    id: 'avatar', kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1,
  };
  const g = startGameForTest({
    avatars: { 1: { card: sorcerer }, 2: { card: { ...sorcerer, id: 'opponent' } } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  Object.assign(g, { turn: 1, turnNumber: 5, phase: 'Main' });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site:${x},${y}`, name: 'Steppe', type: 'Site', controller: 1, elements: ['Earth'], isWater: false };
  }
  return g;
}

function minion(g: Game, name: string, x: number, y: number, traits: Partial<Token> = {}): Token {
  const unit: Token = {
    id: name, name, kind: 'Token', player: 1, x, y, region: 'surface', element: 'Earth',
    power: 6, atk: 6, def: 6, tapped: false, damage: 0, carrying: [], ...traits,
  };
  g.board[y][x].units.push(unit);
  return unit;
}

describe('Gargantula drag geometry', () => {
  it.each(['grounded bridge', 'airborne bridge', 'clear'] as const)('only cocoons once the chosen target arrives: %s', async condition => {
    const g = realm();
    if (condition !== 'clear') g.board[2][1].site!.name = 'Perilous Bridge';
    const spider = minion(g, 'Gargantula', 1, 1);
    const prey = minion(g, 'Spider prey', 1, 2, { player: 2, airborne: condition === 'airborne bridge' });
    const moved = condition !== 'grounded bridge';
    expect(await resolveGargantulaGenesis(g, spider.id, async (_pid, { options }) =>
      options.find(o => o.value === prey.id)?.value ?? null)).toBe(moved);
    expect(prey.y).toBe(moved ? 1 : 2);
    expect(isMinionDisabledHere(g, prey)).toBe(moved);
  });

  it('drags an oversized minion by its adjacent corner, not by snapping its anchor onto Gargantula', async () => {
    const g = realm();
    const spider = minion(g, 'Gargantula', 2, 1);
    const giant = minion(g, 'Mountain Giant', 1, 2, { player: 2, size2x2: true });
    expect(await resolveGargantulaGenesis(g, spider.id, async (_pid, { options }) =>
      options.find(o => o.value === giant.id)?.value ?? null)).toBe(true);
    expect(giant).toMatchObject({ x: 1, y: 1 });
    expect(unitArrayAtRegion(g, 2, 1, 'surface')).toContain(giant);
    expect(isMinionDisabledHere(g, giant)).toBe(true);
  });
});

describe('Snowball projectile and carried-unit geometry', () => {
  it.each([false, true])('rolls over the bridge and carries forward only the eligible units (bridge %s)', bridge => {
    const g = realm();
    if (bridge) g.board[2][1].site!.name = 'Perilous Bridge';
    const caster = minion(g, 'Wizard', 1, 0);
    const walker = minion(g, 'Ground passenger', 1, 0, { player: 2, stealth: true });
    const flier = minion(g, 'Airborne passenger', 1, 1, { player: 2, airborne: true });
    const end = minion(g, 'At the terminal location', 1, 3, { player: 2 });
    resolveSnowball(g, 1, caster, 'S');
    expect(walker).toMatchObject({ x: 1, y: bridge ? 1 : 3, damage: bridge ? 0 : 3 });
    expect(flier).toMatchObject({ x: 1, y: 3, damage: bridge ? 2 : 3 });
    expect(end.damage).toBe(bridge ? 2 : 3);
  });

  it('keeps an oversized unit aligned with the contact point for each carry step', () => {
    const g = realm();
    const caster = minion(g, 'Wizard', 4, 1);
    const giant = minion(g, 'Mountain Giant', 3, 1, { size2x2: true, player: 2 });
    const terminal = minion(g, 'At the terminal location', 4, 3, { player: 2 });
    resolveSnowball(g, 1, caster, 'S');
    // One south step moves the entire Giant to rows 2–3. The next would put
    // half the Giant off the board, so it stays; it still shares the final hit.
    expect(giant).toMatchObject({ x: 3, y: 2, damage: 2 });
    expect(terminal.damage).toBe(2);
    expect(unitArrayAtRegion(g, 4, 3, 'surface')).toContain(giant);
  });

  it.each([false, true])('can follow a true connected seam without looping forever (Globe %s)', globe => {
    const g = realm();
    const caster = minion(g, 'Wizard', 1, 3);
    const passenger = minion(g, 'Passenger across the realm', 1, 0, { player: 2 });
    if (globe) {
      const artifact: Artifact = {
        id: 'globe', name: 'Magellan Globe', kind: 'Artifact', x: 0, y: 1, region: 'surface',
        owner: 1, player: null, carriedBy: null,
      };
      g.artifacts.push(artifact);
      g.board[1][0].artifacts.push(artifact);
    }
    resolveSnowball(g, 1, caster, 'S');
    expect(passenger).toMatchObject({ x: 1, y: globe ? 3 : 0, damage: globe ? 1 : 0 });
    expect(caster.damage).toBe(globe ? 1 : 0);
  });

  it('does not count a passenger destroyed by an entry effect at the terminal location', () => {
    const g = realm();
    g.board[3][1].site!.name = 'Bottomless Pit';
    const caster = minion(g, 'Wizard', 1, 0);
    const passenger = minion(g, 'Falling passenger', 1, 0, { player: 2 });
    const witness = minion(g, 'Already at the terminal location', 1, 3, { player: 2, airborne: true });
    resolveSnowball(g, 1, caster, 'S');
    expect(unitArrayAtRegion(g, 1, 3, 'surface')).not.toContain(passenger);
    expect(witness.damage).toBe(1);
  });
});
