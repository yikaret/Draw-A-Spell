import { describe, expect, it } from 'vitest';
import { AggroProfile, ControlProfile, RampProfile } from '../profiles';
import { chooseTacticalLine, type TacticalModel, type TacticalOutcome, type TacticalSide } from './tacticalSearch';

// Deliberately tiny transition graphs, not alternate implementations of card
// rules. They let us verify the search policy independently of the live bridge.
interface Position {
  self?: Record<string, string | null>;
  opponent?: Record<string, string | null>;
  next?: string;
  score?: number;
  outcome?: TacticalOutcome;
}
type Table = Record<string, Position>;
function fixture(table: Table) {
  const calls: string[] = [];
  const enumerate = (s: string, side: TacticalSide) => Object.keys(table[s][side] ?? {});
  const model: TacticalModel<string, string> = {
    pass: 'Pass',
    isPass: (a) => a === 'Pass',
    key: (a) => a,
    actions: enumerate,
    step: (s, a, side) => {
      calls.push([s, side, a].join(':'));
      return table[s][side]?.[a] ?? null;
    },
    handoff: (s) => {
      calls.push(s + ':handoff');
      return table[s].next ?? null;
    },
    outcome: (s) => table[s].outcome ?? null,
    evaluate: (s) => table[s].score ?? 0,
  };
  return { model, calls };
}

describe('bounded tactical decisions', () => {
  it('finds an ordered two-action win and picks only the first command for execution', () => {
    const { model } = fixture({
      start: { self: { Attack: 'spent', 'Remove blocker': 'open' }, next: 'quiet' },
      spent: { next: 'quiet' },
      open: { self: { Attack: 'won' }, next: 'quiet' },
      quiet: { score: 12_000 }, won: { outcome: 'win' },
    });
    expect(chooseTacticalLine('start', model)).toMatchObject({
      action: 'Remove blocker', line: ['Remove blocker', 'Attack'], outcome: 'win',
      baseline: { outcome: null, score: 12_000 }, reply: null,
    });
  });

  it('never confuses reaching zero life or scoring very highly with a terminal win', () => {
    const { model } = fixture({
      start: { self: { 'Put on Door': 'protected', 'Confirmed blow': 'won' } },
      protected: { score: 1_000_000_000 }, won: { outcome: 'win' },
    });
    const result = chooseTacticalLine('start', model, { maxNodes: 2 });
    expect(result).toMatchObject({ action: 'Confirmed blow', outcome: 'win', baseline: null, stats: { nodes: 2 } });
  });

  it('faces public replies after passing, one action, or a two-action line; never rewards an unsafe last action', () => {
    const { model, calls } = fixture({
      start: { self: { 'Open lane': 'open', 'Prepare guard': 'prep' }, next: 'vs baseline' },
      open: { next: 'vs open' },
      prep: { self: { 'Place guard': 'covered', 'Attack instead': 'greedy' }, next: 'vs prep' },
      covered: { next: 'vs covered' }, greedy: { next: 'vs greedy' },
      'vs baseline': { score: 20, opponent: { Counter: 'lost' } },
      'vs open': { score: 100, opponent: { 'Ignore lane': 'rich', Counter: 'lost' } },
      'vs prep': { score: 30, opponent: { Counter: 'lost' } },
      'vs greedy': { score: 999, opponent: { Counter: 'lost' } },
      'vs covered': { score: 4, opponent: { Counter: 'survived', Sacrifice: 'rich' } },
      survived: { score: -2 }, rich: { score: 1_000 }, lost: { outcome: 'loss' },
    });
    const plan = chooseTacticalLine('start', model);
    expect(plan).toMatchObject({
      action: 'Prepare guard', line: ['Prepare guard', 'Place guard'], score: -2,
      outcome: null, reply: 'Counter', baseline: { outcome: 'loss', reply: 'Counter' },
    });
    for (const s of ['start', 'open', 'prep', 'covered', 'greedy']) expect(calls).toContain(s + ':handoff');
    expect(plan?.stats.nodes).toBe(calls.length);
  });

  it('lets the opponent decline a self-destructive reply instead of imagining a forced win', () => {
    const { model } = fixture({
      start: { self: { 'Bad offer': 'offer', Develop: 'develop' }, next: 'equal' },
      offer: { next: 'may decline' }, develop: { next: 'advantage' },
      'may decline': { score: 1, opponent: { Accept: 'win' } },
      advantage: { score: 2 }, equal: {}, win: { outcome: 'win' },
    });
    expect(chooseTacticalLine('start', model)).toMatchObject({ action: 'Develop', outcome: null, reply: null });
  });

  it('can choose pass instead of a very tempting exposure to a verified fatal reply', () => {
    const { model } = fixture({
      start: { self: { Charge: 'exposed' }, next: 'safe' },
      exposed: { next: 'reply' }, reply: { score: 1_000_000, opponent: { 'Death blow': 'loss' } },
      safe: { score: -1_000_000 }, loss: { outcome: 'loss' },
    });
    expect(chooseTacticalLine('start', model)?.action).toBe('Pass');
  });

  it('requires actual resolution; unknown reactions, mandatory choices, and stale actions are not wins', () => {
    const { model } = fixture({
      start: { self: { Stale: null, Interrupt: 'prompt', Exposure: 'unreadable', Develop: 'good' }, next: 'quiet' },
      prompt: { score: 8_000 }, unreadable: { next: 'may react' },
      'may react': { score: 9_000, opponent: { 'Unknown resolution': null } },
      good: { next: 'edge' }, edge: { score: 1 }, quiet: {},
    });
    expect(chooseTacticalLine('start', model)).toMatchObject({ action: 'Develop', stats: { incomplete: 3 } });
    expect(chooseTacticalLine('start', fixture({ start: { self: { Choice: null }, next: 'quiet' }, quiet: {} }).model)).toBeNull();
  });

  it('a witnessed loss cannot be hidden by an unknown alternate reply', () => {
    const { model } = fixture({
      start: { self: { Block: 'safe' }, next: 'reply' }, safe: { next: 'barely' }, barely: { score: -1_000 },
      reply: { opponent: { Interrupt: null, Lethal: 'lost' } }, lost: { outcome: 'loss' },
    });
    expect(chooseTacticalLine('start', model)).toMatchObject({ action: 'Block', baseline: { outcome: 'loss', reply: 'Lethal' } });
  });

  it('prefers a verified draw to a verified loss and skips a game that already ended', () => {
    const { model } = fixture({
      start: { self: { Draw: 'tied' }, next: 'lost' }, tied: { outcome: 'draw' }, lost: { outcome: 'loss' },
    });
    expect(chooseTacticalLine('start', model)).toMatchObject({ action: 'Draw', outcome: 'draw' });
    expect(chooseTacticalLine('tied', model)).toBeNull();
  });

  it.each([
    [AggroProfile, 'Pressure'], [ControlProfile, 'Trade'], [RampProfile, 'Develop'],
  ] as const)('retains the active $0.id profile when no terminal decision overrides it', (profile, pick) => {
    const w = profile.weights;
    const { model } = fixture({
      start: { self: { Pressure: 'attack', Trade: 'trade', Develop: 'develop' }, next: 'equal' },
      attack: { next: 'pressure value' }, trade: { next: 'board value' }, develop: { next: 'mana value' },
      'pressure value': { score: w.siteDamageThisTurn }, 'board value': { score: w.boardPowerLead },
      'mana value': { score: w.thresholdProgress }, equal: {},
    });
    expect(chooseTacticalLine('start', model)?.action).toBe(pick);
  });

  it('deduplicates candidates, honors supplied root order on ties, and does not call step for Pass', () => {
    const { model, calls } = fixture({
      start: { self: { First: 'a', Second: 'b' }, next: 'equal' }, a: { next: 'equal' }, b: { next: 'equal' }, equal: {},
    });
    const actions = model.actions;
    model.actions = (s, side) => s === 'start' ? ['Pass', 'First', 'First', 'Second', 'Pass'] : actions(s, side);
    expect(chooseTacticalLine('start', model)?.action).toBe('First');
    expect(calls.filter(s => s === 'start:self:First')).toHaveLength(1);
    expect(calls.some(s => s.endsWith(':Pass'))).toBe(false);
  });

  it('is deterministic, never exceeds the ceiling, and does not evaluate only half of a root round', () => {
    const graph: Table = {
      start: { self: { First: 'a', Second: 'b' }, next: 'equal' },
      a: { self: { Follow: 'finish' }, next: 'equal' }, b: { self: { Follow: 'finish' }, next: 'equal' },
      finish: { next: 'rich' }, rich: { score: 9 }, equal: {},
    };
    for (const budget of [0, 1, 2, 5, 11, 15, 80]) {
      const first = fixture(graph), second = fixture(graph);
      const one = chooseTacticalLine('start', first.model, { maxNodes: budget });
      const two = chooseTacticalLine('start', second.model, { maxNodes: budget });
      expect(one).toEqual(two); expect(first.calls).toEqual(second.calls);
      expect(first.calls.length).toBeLessThanOrEqual(budget);
      expect(first.calls.includes('a:self:Follow')).toBe(first.calls.includes('b:self:Follow'));
    }
    expect(chooseTacticalLine('start', fixture(graph).model, { maxNodes: 5 })).toBeNull();
    expect(chooseTacticalLine('start', fixture(graph).model, { maxNodes: 11 })).toMatchObject({ stats: { truncated: true } });
  });
});
