import { describe, expect, it } from 'vitest';
import type { Avatar, Card, Game, Site, Token } from '../App';
import { compareScenarioStates, scenarioLogSince } from './scenarioComparison';

function fixture(): Game {
  const avatar = (pid: 1 | 2): Avatar => ({
    id: `a${pid}`, kind: 'Avatar', name: 'Sorcerer', player: pid, element: 'Earth', power: 1,
    life: 20, x: pid - 1, y: 1, region: 'surface', tapped: false, carrying: [],
  });
  const board: Game['board'] = Array.from({ length: 2 }, () => Array.from({ length: 3 }, () => ({
    site: null, units: [], artifacts: [], auraIds: [],
  })));
  return {
    width: 3, height: 2, board, avatars: { 1: avatar(1), 2: avatar(2) },
    turn: 1, turnNumber: 3, phase: 'Main', winner: null, mana: { 1: 4, 2: 0 },
    handAtlas: { 1: [], 2: [] }, handSpells: { 1: [], 2: [] },
    cemetery: { 1: [], 2: [] }, banished: { 1: [], 2: [] },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
    auras: [], artifacts: [], log: [], queue: [], viewRegion: 'surface',
    protectedDD: { 1: false, 2: false }, mulliganAllowed: { 1: false, 2: false },
    mulliganUsed: { 1: false, 2: false }, firstTurnSiteLock: { 1: false, 2: false },
    spellsCastThisTurn: { 1: [], 2: [] }, unitsDiedThisTurn: { 1: [], 2: [] },
    deadFirePower: { 1: 0, 2: 0 }, fireballMode: { 1: false, 2: false },
  };
}

const atlasCard: Card = { id: 'green', name: 'Meadow', kind: 'Site', elements: ['Earth'] };
const site: Site = {
  id: 'site', name: 'Meadow', type: 'Site', controller: 1, elements: ['Earth'], isWater: false,
};
const token = (id: string, name: string): Token & { _ownerPid: 1 | 2 } => ({
  id, name, kind: 'Token', element: 'Earth', player: 1, _ownerPid: 1,
  x: 0, y: 0, region: 'surface', tapped: false, power: 3, carrying: [],
});

describe('compareScenarioStates', () => {
  it('reports turn, result, player stats, terrain, and zone count differences without changing snapshots', () => {
    const before = fixture();
    before.board[0][0].site = { ...site };
    before.decks[1].atlas.push(atlasCard);
    const after = structuredClone(before);
    after.turn = 2;
    after.turnNumber = 4;
    after.phase = 'Start';
    after.winner = 'draw';
    after.avatars[1].life = 0;
    after.avatars[1].deathsDoor = true;
    after.mana[1] = 1;
    Object.assign(after.board[0][0].site!, { controller: 2, isWater: true, floodedByPid: 2 });
    after.board[0][1].site = { ...site, id: 'a-new-site' };
    after.handAtlas[1].push(after.decks[1].atlas.pop()!);
    after.cemetery[1].push(atlasCard);
    after.banished[2].push(atlasCard);
    after.decks[2].spellbook.push(atlasCard);
    const originalBefore = structuredClone(before);
    const originalAfter = structuredClone(after);

    expect(compareScenarioStates(before, after)).toEqual([
      'Turn: 3 · P1 · Main → 4 · P2 · Start.',
      'Result: In progress → Draw.',
      'P1 life: 20 → 0.',
      'P1 mana: 4 → 1.',
      'P1 entered Death’s Door.',
      'Tile 1 site: Meadow (P1) → Meadow (P2, flooded).',
      'Tile 2 site: Void → Meadow (P1).',
      'P1 hand count: 0 → 1.',
      'P1 cemetery count: 0 → 1.',
      'P1 Atlas count: 1 → 0.',
      'P2 banished count: 0 → 1.',
      'P2 Spellbook count: 0 → 1.',
    ]);
    expect(before).toEqual(originalBefore);
    expect(after).toEqual(originalAfter);
    expect(compareScenarioStates(after, structuredClone(after))).toEqual([]);
  });

  it('compares control, ownership, movement, wound and tap state once per physical unit', () => {
    const before = fixture();
    const moving = token('1', 'Guard');
    before.board[0][0].units.push(moving, token('2', 'Departing minion'));
    before.board[1][0].units.push(moving);
    const after = structuredClone(before);
    const newGuard = after.board[0][0].units[0];
    Object.assign(newGuard, { x: 1, region: 'underground', damage: 2, tapped: true, player: 2, _ownerPid: 2 });
    after.board[0][0].units = [newGuard];
    after.board[0][1].units.push(newGuard, { ...token('3', 'New minion'), x: 1 });

    expect(compareScenarioStates(before, after)).toEqual([
      'Guard: Tile 1, surface → Tile 2, underground; control P1 → P2; owner P1 → P2; tapped; damage 0 → 2.',
      'Departing minion left Tile 1, surface (P1).',
      'New minion entered at Tile 2, surface (P1).',
    ]);
  });

  it('reports a replaced site copy even if its visible characteristics have not changed', () => {
    const before = fixture();
    before.board[0][0].site = { ...site };
    const after = structuredClone(before);
    after.board[0][0].site!.id = 'another-copy';
    expect(compareScenarioStates(before, after)).toEqual(['Tile 1: Meadow was replaced by another copy.']);
  });

  it('can report effective power, Airborne, and disabled alongside raw piece state', () => {
    const before = fixture();
    before.board[0][0].units.push(token('1', 'Caster'));
    const after = structuredClone(before);
    expect(compareScenarioStates(before, after, (state, unit) => ({
      power: (unit.power ?? 0) + (state === after ? 1 : 0),
      airborne: state === after,
      disabled: state === before,
    }))).toEqual(['Caster: power 3 → 4; gained Airborne; is no longer disabled.']);
  });
});

describe('scenarioLogSince', () => {
  it('returns only the prepended entries in chronological order, without discarding repeated messages', () => {
    const before = ['Attack', 'Ready'];
    const after = ['End turn', 'Attack', 'Attack', 'Ready'];
    expect(scenarioLogSince(before, after)).toEqual(['Attack', 'End turn']);
    expect(scenarioLogSince(after, after)).toEqual([]);
    expect(after).toEqual(['End turn', 'Attack', 'Attack', 'Ready']);
  });

  it('retains only new entries when older messages fall off the current log', () => {
    expect(scenarioLogSince(['old newest', 'old middle', 'old oldest'], ['newest', 'new', 'old newest']))
      .toEqual(['new', 'newest']);
  });

  it('uses a matching tail elsewhere when the baseline head is missing, or returns the new window if unrelated', () => {
    expect(scenarioLogSince(['original head', 'old middle', 'old oldest'], ['newest', 'old middle', 'old oldest']))
      .toEqual(['newest']);
    expect(scenarioLogSince(['original head', 'retained'], ['retained'])).toEqual([]);
    expect(scenarioLogSince(['unrelated'], ['visible newest', 'visible oldest'])).toEqual(['visible oldest', 'visible newest']);
    expect(scenarioLogSince(['no longer visible'], [])).toEqual([]);
  });
});
