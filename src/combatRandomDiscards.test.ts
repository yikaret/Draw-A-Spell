import { describe, expect, it, vi } from 'vitest';
import {
  damageUnit, disableUnitUntilNextTurn, endTurnForTest, fight, handleUnitSummoned, judgeScenarioSettled,
  resolvePendingRandomDiscards, startGameForTest, withCpuResolutionContext, withLiveGameProviderForTest,
  withModalQueueForTest, withSimultaneousDamage, type Card, type Game, type Token,
} from './App';

const spell = (id: string): Extract<Card, { kind: 'Spell' }> =>
  ({ id, kind: 'Spell', name: id, element: 'Air', cost: 1, threshold: {} });
const site = (id: string): Extract<Card, { kind: 'Site' }> =>
  ({ id, kind: 'Site', name: id, elements: ['Water'] });

function setup() {
  const avatar: Extract<Card, { kind: 'Avatar' }> = {
    id: 'avatar', kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', power: 1, life: 20,
  };
  const g = startGameForTest({
    avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.handSpells[2] = [spell('private spell A'), spell('private spell B')];
  g.handAtlas[2] = [site('private site')];
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    g.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Air'], isWater: false };
  }
  return g;
}

function unit(g: Game, name: string, player: 1 | 2, id = name, power = 2, owner = player) {
  const card: Extract<Card, { kind: 'Unit' }> = {
    id: `card-${id}`, name, kind: 'Unit', element: 'Air', cost: 1, threshold: {}, power, spellcaster: false,
  };
  const token: Token & { _srcCard: typeof card; _ownerPid: 1 | 2 } = {
    name, id, kind: 'Token', player, x: 2, y: 1, region: 'surface', power,
    element: 'Air', carrying: [], tapped: false, damage: 0, _srcCard: card, _ownerPid: owner,
  };
  g.board[token.y][token.x].units.push(token);
  return token;
}

describe('combat and Deathrite random discards', () => {
  it('publishes the CPU strike before asking the human Cat controller, then discards the picked ID on the live clone', async () => {
    const g = setup();
    g.turn = 2;
    Object.assign(g, { _cpuPlayerIds: [2] });
    unit(g, 'Black Cat', 1);
    const men = unit(g, 'Men of Leng', 1);
    await withModalQueueForTest(request => { throw new Error(`Prompt before publication: ${request.title}`); },
      () => withCpuResolutionContext(g, () => damageUnit(g, g.avatars[2], 2, { sourceUnit: men, isRangedStrike: true })));
    expect(g.avatars[2].life).toBe(18);
    expect(g.cemetery[2]).toEqual([]);
    const published = structuredClone(g);
    await withLiveGameProviderForTest(published, () => withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the blind picker');
      expect(request.title).toBe('Black Cat');
      expect(request.pid).toBe(1);
      expect(request.options.map(option => option.label)).toEqual(['Spell 1', 'Spell 2', 'Site 1']);
      // A re-render with a reordered hand still maps the choice to spell B.
      published.handSpells[2].reverse();
      request.resolve(1);
    }, () => resolvePendingRandomDiscards(g)));
    expect(published.handSpells[2].map(card => card.id)).toEqual(['private spell A']);
    expect(published.cemetery[2].map(card => card.id)).toEqual(['private spell B']);
    expect(g.handSpells[2]).toHaveLength(2);
    expect(judgeScenarioSettled(published)).toBe(true);
  });

  it('resolves simultaneous Deathrites one at a time and delays both cemetery moves', async () => {
    const g = setup();
    const first = unit(g, 'Pookas', 1, 'first', 2, 2);
    const second = unit(g, 'Pookas', 1, 'second');
    unit(g, 'Black Cat', 1);
    const picks: Array<(index: number) => void> = [];
    await withModalQueueForTest(request => {
      if (request.kind === 'single') {
        expect(request.title).toBe('Black Cat');
        expect(request.options).toHaveLength(picks.length === 0 ? 3 : 2);
        picks.push(request.resolve);
      }
    }, async () => {
      withSimultaneousDamage(g, () => {
        damageUnit(g, first, 2);
        damageUnit(g, second, 2);
      });
      const settling = resolvePendingRandomDiscards(g);
      expect(picks).toHaveLength(1);
      expect(g.cemetery).toEqual({ 1: [], 2: [] });
      picks[0](2);
      await vi.waitFor(() => expect(picks).toHaveLength(2));
      expect(g.cemetery[2].map(card => card.id)).toEqual(['private site', 'card-first']);
      expect(g.cemetery[1]).toEqual([]);
      picks[1](0);
      await settling;
    });
    expect(g.cemetery[1].map(card => card.id)).toEqual(['card-second']);
    expect(g.cemetery[2].map(card => card.id)).toEqual(['private site', 'card-first', 'private spell A']);
    expect(g.handSpells[2].map(card => card.id)).toEqual(['private spell B']);
  });

  it('waits after first strike and resumes only the remaining strikes', async () => {
    const g = setup();
    const men = unit(g, 'Men of Leng', 1);
    unit(g, 'Black Cat', 1);
    Object.assign(g, { _strikeFirstThisTurn: { 1: g.turnNumber } });
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the blind picker');
      expect(men.damage).toBe(0);
      expect(judgeScenarioSettled(g)).toBe(false);
      request.resolve(0);
    }, async () => {
      fight(g, men, [g.avatars[2]], true);
      expect(g.avatars[2].life).toBe(18);
      expect(men.damage).toBe(0);
      const turn = g.turnNumber;
      endTurnForTest(g);
      expect(g.turnNumber).toBe(turn);
      await resolvePendingRandomDiscards(g);
    });
    expect(g.avatars[2].life).toBe(18);
    expect(men.damage).toBe(1);
    expect(g.handSpells[2]).toHaveLength(1);
  });

  it('triggers for a zero-damage strike and a pooled counterstrike, but not plain damage or a disabled source', () => {
    const g = setup();
    const men = unit(g, 'Men of Leng', 1);
    damageUnit(g, g.avatars[2], 1, { sourceUnit: men, isDamage: true });
    expect(g.cemetery[2]).toEqual([]);
    damageUnit(g, g.avatars[2], 0, { sourceUnit: men, isRangedStrike: false });
    expect(g.cemetery[2]).toHaveLength(1);
    disableUnitUntilNextTurn(g, men, 2, 'Test');
    damageUnit(g, g.avatars[2], 1, { sourceUnit: men, isRangedStrike: false });
    expect(g.cemetery[2]).toHaveLength(1);
    const defender = unit(g, 'Men of Leng', 1, 'second men');
    const other = unit(g, 'Other defender', 1);
    fight(g, g.avatars[2], [other, defender], true);
    expect(g.cemetery[2]).toHaveLength(2);
  });

  it('uses the same selection for Saintweald without removing the Pookas', async () => {
    const g = setup();
    const pookas = unit(g, 'Pookas', 1);
    unit(g, 'Black Cat', 1);
    g.board[pookas.y][pookas.x].site!.name = 'Saintweald';
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the blind picker');
      expect(request.title).toBe('Black Cat');
      request.resolve(2);
    }, async () => {
      await handleUnitSummoned(g, 1, pookas, pookas._srcCard);
      await resolvePendingRandomDiscards(g);
    });
    expect(g.board[pookas.y][pookas.x].units).toContain(pookas);
    expect(g.cemetery[1]).toEqual([]);
    expect(g.cemetery[2].map(card => card.id)).toEqual(['private site']);
  });
});
