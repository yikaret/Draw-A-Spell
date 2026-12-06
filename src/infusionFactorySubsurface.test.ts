import { describe, expect, it } from 'vitest';
import {
  applyFloodplainFlood,
  moveUnitTo,
  startGameForTest,
  syncInfusionFactoryAutomata,
  unitAbilityValueNow,
  type Artifact,
  type Card,
  type Game,
  type Region,
} from './App';
import { runSpell } from './abilities/spells';

function setup(wetFactory = false, wetNeighbor = wetFactory): Game {
  const card: Extract<Card, { kind: 'Avatar' }> = {
    id: 'sorcerer', kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
  };
  const g = startGameForTest({
    avatars: { 1: { card }, 2: { card } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = {
      id: `site-${x}-${y}`, type: 'Site', controller: 1, elements: ['Earth'], isWater: false,
      name: x === 1 && y === 1 ? 'Infusion Factory' : 'Firm Ground',
    };
  }
  // Exercise effective Water from a flood, not only a printed Water affinity.
  if (wetFactory) g.board[1][1].site!.floodedByPid = 1;
  if (wetNeighbor) g.board[1][2].site!.floodedByPid = 1;
  g.turnNumber = 5;
  return g;
}

function artifact(g: Game, name: string, x: number, y: number, region: Region, enteredTurn = 4): Artifact {
  const id = `physical-${g.artifacts.length + 1}`;
  const art: Artifact = { id, kind: 'Artifact', name, owner: 1, player: null, x, y, region, carriedBy: null };
  Object.assign(art, { _srcCard: { id, kind: 'ArtifactCard', name, cost: 1 }, _enteredTurn: enteredTurn });
  g.artifacts.push(art);
  g.board[y][x].artifacts.push(art);
  return art;
}

const bodies = (g: Game) => g.board.flat().flatMap(cell => cell.units).filter(unit => unit.kind === 'Token');

describe('Infusion Factory adjacency through its own subsurface', () => {
  it.each([
    [false, 1, 'underground', 'burrowing'],
    [false, 2, 'underground', 'burrowing'],
    [true, 1, 'underwater', 'submerge'],
    [true, 2, 'underwater', 'submerge'],
  ] as const)('uses the site’s own region and bearer abilities (%s, x=%i, %s)', (wet, x, region, ability) => {
    const g = setup(wet);
    const vestments = artifact(g, 'All-terrain Vestments', x, 1, region);

    expect(syncInfusionFactoryAutomata(g)).toBe(true);
    const [body] = bodies(g);
    expect(bodies(g)).toHaveLength(1);
    expect(body).toMatchObject({ name: 'All-terrain Vestments Automaton', x, y: 1, region, power: 2 });
    expect(unitAbilityValueNow(g, body, ability)).toBe(1);
    expect(g.artifacts).toEqual([vestments]);
    expect(g.board[1][x].artifacts).toEqual([]);
    expect(g.log).toContainEqual(expect.stringContaining(`it shares the Infusion Factory's ${region} region`));
    expect(syncInfusionFactoryAutomata(g)).toBe(false);
  });

  it.each([
    [true, false, 2, 1, 'underground'],
    [false, true, 2, 1, 'underwater'],
    [false, false, 2, 2, 'underground'],
    [false, false, 0, 1, 'void'],
  ] as const)('never crosses a regional boundary or a diagonal (%s, %s, %i, %i, %s)', (wetFactory, wetNeighbor, x, y, region) => {
    const g = setup(wetFactory, wetNeighbor);
    if (region === 'void') g.board[y][x].site = null;
    const tools = artifact(g, 'Wiccan Tools', x, y, region);

    expect(syncInfusionFactoryAutomata(g)).toBe(false);
    expect(bodies(g)).toEqual([]);
    expect(g.artifacts).toEqual([tools]);
    expect(g.board[y][x].artifacts).toEqual([tools]);
    expect(g.cemetery[1]).toEqual([]);
  });

  it.each([
    ['Bury', 'BURY', false, false, 'underground', true],
    ['Drown', 'DROWN', true, true, 'underwater', true],
    ['Bury', 'BURY', true, false, 'underground', false],
    ['Drown', 'DROWN', false, true, 'underwater', false],
  ] as const)('%s settles animation before habitat checks (%s, %s, %s, %s, dies=%s)', async (name, spellCode, wetFactory, wetNeighbor, region, dies) => {
    const g = setup(wetFactory, wetNeighbor);
    const tools = artifact(g, 'Wiccan Tools', 2, 1, 'surface');
    syncInfusionFactoryAutomata(g);
    const [body] = bodies(g);
    expect(body?.name).toBe('Wiccan Tools Automaton');

    expect(await runSpell(g, 1, { name, spellCode }, { kind: 'click', x: 2, y: 1 })).toBe(true);
    expect(bodies(g)).toEqual([]);
    expect(syncInfusionFactoryAutomata(g)).toBe(false);
    if (dies) {
      expect(g.artifacts).toEqual([]);
      expect(g.board[1][2].artifacts).toEqual([]);
      expect(g.cemetery[1]).toEqual([expect.objectContaining({ id: tools.id, kind: 'ArtifactCard', name: tools.name })]);
      expect(g.log).toContainEqual(expect.stringContaining(`cannot survive ${region}`));
    } else {
      expect(g.artifacts).toEqual([tools]);
      expect(g.board[1][2].artifacts).toEqual([tools]);
      expect(tools).toMatchObject({ x: 2, y: 1, region, carriedBy: null });
      expect(g.cemetery[1]).toEqual([]);
      expect(g.log).toContainEqual(expect.stringContaining(`no active factory is adjacent in its ${region} region, so it reverts to an artifact`));
      expect(g.log).not.toContainEqual(expect.stringContaining('cannot survive'));
    }
  });

  it('preserves the original body and tapped, wounded, and entry state while a safe Automaton moves', () => {
    const g = setup();
    const vestments = artifact(g, 'All-terrain Vestments', 1, 1, 'underground', g.turnNumber);
    syncInfusionFactoryAutomata(g);
    const [body] = bodies(g);
    Object.assign(body, { tapped: true, damage: 1 });

    expect(moveUnitTo(g, body, 2, 1, 'underground', { teleport: true })).toBe(true);
    syncInfusionFactoryAutomata(g);
    expect(bodies(g)).toEqual([body]);
    expect(body).toMatchObject({ x: 2, y: 1, region: 'underground', damage: 1, tapped: true, summonedThisTurn: true });
    expect(g.board[1][2].artifacts).toEqual([]);
    expect(g.artifacts).toEqual([vestments]);
    expect(g.cemetery[1]).toEqual([]);
  });

  it('reconciles the new underwater region on the same action that floods the neighboring site', () => {
    const g = setup(true, false);
    const floodplain = g.board[1][3].site!;
    floodplain.name = 'Floodplain';
    const vestments = artifact(g, 'All-terrain Vestments', 2, 1, 'underground');
    expect(syncInfusionFactoryAutomata(g)).toBe(false);
    expect(bodies(g)).toEqual([]);

    expect(applyFloodplainFlood(g, 1, { x: 3, y: 1 }, { x: 2, y: 1 })).toBe(true);
    expect(vestments.region).toBe('underwater');
    expect(bodies(g)).toEqual([expect.objectContaining({ name: 'All-terrain Vestments Automaton', region: 'underwater' })]);
    expect(g.cemetery[1]).toEqual([]);
  });
});
