import { describe, expect, it, vi } from 'vitest';
import {
  beginTurnForTest, endStartDraw, endTurnForTest, processDiscordStartChoices, resolveNimbusJinnActivation,
  startGameForTest, withLiveGameProviderForTest, withModalQueueForTest,
  type Card, type Game, type Site, type Token,
} from './App';

type Prompt = Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
type Single = Extract<Prompt, { kind: 'single' }>;
const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', power: 1, life: 20,
});

function game(): Game {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main';
  g.turn = 1;
  g.turnNumber = 3;
  g.firstTurnSiteLock = { 1: false, 2: false };
  return g;
}

function putSite(g: Game, x: number, y: number): Site {
  return g.board[y][x].site = { id: `s:${x}:${y}`, name: 'Humble Village', type: 'Site', controller: 1, isWater: false, elements: ['Earth'] };
}

function putUnit(g: Game, name: string, x: number, y: number, changes: Partial<Token> = {}): Token {
  const t: Token = {
    id: name, name, kind: 'Token', player: 1, element: 'Air', x, y, region: 'surface', tapped: false,
    carrying: [], summonedThisTurn: false, power: 8, damage: 0, ...changes,
  };
  g.board[y][x].units.push(t);
  return t;
}

const spell = (name: string): Extract<Card, { kind: 'Spell' }> => ({
  id: name, name, kind: 'Spell', element: 'Fire', threshold: {}, cost: 1,
});

function withPrompts(g: Game, run: (prompts: Single[]) => void | Promise<void>): Promise<void> {
  const prompts: Single[] = [];
  return withLiveGameProviderForTest(g, () => withModalQueueForTest(prompt => {
    if (prompt.kind === 'single') prompts.push(prompt);
    else throw new Error(`Unexpected ${prompt.kind} prompt: ${prompt.title}`);
  }, () => run(prompts)));
}

describe('Random effects wait for the player determining the outcome', () => {
  it.each(['Headless Haunt', 'Hauntless Head'])('%s waits in Start before teleporting or allowing a draw', async name => {
    const g = game();
    putSite(g, 1, 1);
    putSite(g, 2, 1);
    const haunt = putUnit(g, name, 1, 1, { voidwalk: true });
    putUnit(g, 'Black Cat', 2, 1, { player: 2 });
    g.decks[1].spellbook.push(spell('Start draw'));
    await withPrompts(g, async prompts => {
      beginTurnForTest(g);
      await vi.waitFor(() => expect(prompts.length).toBe(1));
      expect(prompts[0]).toMatchObject({ title: 'Black Cat', pid: 2 });
      expect(haunt.x).toBe(1);
      expect(g.phase).toBe('Start');
      endStartDraw(g, 1, 'spells');
      expect(g.handSpells[1]).toEqual([]);
      const destination = 1 * g.width + 2;
      prompts[0].resolve(destination);
      await vi.waitFor(() => expect(haunt.x).toBe(2));
      endStartDraw(g, 1, 'spells');
      expect(g.handSpells[1].map(card => card.name)).toContain('Start draw');
    });
  });

  it('Unseelie Court asks players to choose from their own spells, not to roll', async () => {
    const g = game();
    putSite(g, 1, 1);
    putUnit(g, 'Unseelie Court', 1, 1, { subTypes: ['Faerie'] });
    putUnit(g, 'Black Cat', 1, 1, { player: 2 });
    g.handSpells[1] = [spell('first A'), spell('first B'), { id: 'site', name: 'Site in mixed hand', kind: 'Site', elements: ['Fire'] }];
    g.handSpells[2] = [spell('second A'), spell('second B')];
    await withPrompts(g, async prompts => {
      const pending = processDiscordStartChoices(g, 1);
      expect(prompts[0]).toMatchObject({ title: 'Unseelie Court', pid: 1 });
      expect(prompts[0].options.map(option => option.label)).toEqual(['first A', 'first B']);
      prompts[0].resolve('first B');
      await vi.waitFor(() => expect(prompts[1]).toMatchObject({ title: 'Unseelie Court', pid: 2 }));
      expect(g.cemetery[1]).toEqual([]);
      expect(prompts[1].options.map(option => option.label)).toEqual(['second A', 'second B']);
      prompts[1].resolve('second B');
      await pending;
      expect(g.cemetery[1].map(card => card.name)).toEqual(['first B']);
      expect(g.cemetery[2].map(card => card.name)).toEqual(['second B']);
      expect(g.handSpells[1].map(card => card.name)).toContain('Site in mixed hand');
    });
  });

  it('Nimbus Jinn pays a spell but no site and waits before damaging the chosen victim', async () => {
    const g = game();
    putSite(g, 1, 1);
    putSite(g, 2, 1);
    const jinn = putUnit(g, 'Nimbus Jinn', 1, 1);
    const one = putUnit(g, 'First target', 1, 1, { player: 2 });
    const two = putUnit(g, 'Second target', 1, 1, { player: 2 });
    putUnit(g, 'Black Cat', 2, 1, { player: 2 });
    g.handSpells[1] = [spell('Cost'), { id: 'illegal', name: 'Site in mixed hand', kind: 'Site', elements: ['Fire'] }];
    expect(await resolveNimbusJinnActivation(g, 1, jinn.id, 'illegal')).toBe(false);
    await withPrompts(g, async prompts => {
      const pending = resolveNimbusJinnActivation(g, 1, jinn.id, 'Cost');
      expect(prompts[0]).toMatchObject({ title: 'Black Cat', pid: 2 });
      expect(prompts[0].options.map(option => option.label)).toEqual(['First target (P2)', 'Second target (P2)']);
      expect(g.cemetery[1].map(card => card.name)).toEqual(['Cost']);
      expect([one.damage, two.damage]).toEqual([0, 0]);
      endTurnForTest(g);
      expect(g.turn).toBe(1);
      prompts[0].resolve(1);
      expect(await pending).toBe(true);
      expect([one.damage, two.damage]).toEqual([0, 3]);
    });
  });

  it('Thunderstorm waits for the roll and then its move before handing off the turn', async () => {
    const g = game();
    putSite(g, 0, 0);
    putSite(g, 1, 1);
    putSite(g, 4, 1);
    const first = putUnit(g, 'First victim', 0, 0, { player: 2 });
    const second = putUnit(g, 'Second victim', 1, 1, { player: 2, damage: 1 });
    putUnit(g, 'Black Cat', 4, 1, { player: 2 });
    const storm: Game['auras'][number] = {
      id: 'storm', kind: 'Aura', name: 'Thunderstorm', player: 1, element: 'Air', cost: 4, threshold: {},
      shape: '2x2', anchor: { x: 0, y: 0 },
    };
    g.auras.push(storm);
    await withPrompts(g, async prompts => {
      endTurnForTest(g);
      expect(g.phase).toBe('End');
      expect(prompts[0]).toMatchObject({ title: 'Black Cat', pid: 2 });
      expect([first.damage, second.damage]).toEqual([0, 1]);
      endTurnForTest(g);
      expect(prompts).toHaveLength(1);
      prompts[0].resolve(1);
      await vi.waitFor(() => expect(prompts[1]).toMatchObject({ title: 'Thunderstorm', pid: 1 }));
      expect([first.damage, second.damage]).toEqual([0, 4]);
      expect(g.turn).toBe(1);
      prompts[1].resolve('E');
      await vi.waitFor(() => expect(g.turn).toBe(2));
      expect(storm.anchor).toEqual({ x: 1, y: 0 });
      expect(storm).toHaveProperty('_stormRemaining', 2);
      expect(prompts).toHaveLength(2);
    });
  });
});
