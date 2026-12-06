import { describe, expect, it } from 'vitest';
import {
  beginTurnForTest, endTurnForTest, isMinionDisabledHere, moveAlongBasicMovementPath, moveUnitTo, neighborsFor,
  processQuestingBeastAtEndOfTurn, processXeraphineKonrulAtEndOfTurn,
  startGameForTest, withLiveGameProviderForTest, withModalQueueForTest,
  type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1,
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  Object.assign(game, { turn: 1, turnNumber: 3, phase: 'Main', _cpuPlayerIds: [2], _lastCasterId: 'AVATAR' });
  return game;
}

function site(game: Game, x: number, y: number): void {
  game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Air'], isWater: false };
}

function minion(name: string): Extract<Card, { kind: 'Unit' }> {
  return { id: `card-${name}`, kind: 'Unit', name, element: 'Air', cost: 3, power: 8, atk: 8, def: 8, threshold: {}, spellcaster: undefined };
}

function addUnit(game: Game, name: string, x: number, y: number, overrides: Partial<Token> = {}): Token {
  const card = minion(name);
  const token: Token = {
    ...card, id: `unit-${name}`, kind: 'Token', x, y, region: 'surface', player: 1, tapped: false,
    damage: 0, carrying: [], summonedThisTurn: false, ...overrides,
  };
  game.board[y][x].units.push(token);
  return token;
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
type TestPrompt = Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const withChoices = <T>(game: Game, answer: (prompt: TestPrompt) => void, run: () => T | Promise<T>) =>
  withLiveGameProviderForTest(game, () => withModalQueueForTest(answer, run));

describe('end-of-turn choices before the opposing AI takes its turn', () => {
  const effects = ['Nightmare', 'Lord of the Void', 'Gneissgnath Gnomes'] as const;
  it.each(effects.flatMap(name => [false, true].map(accept => [name, accept] as const)))(
    '%s offers its human controller a choice (accept: %s)',
    async (name, accept) => {
      const g = setup();
      if (name !== 'Lord of the Void') site(g, 1, 1);
      if (name !== 'Gneissgnath Gnomes') site(g, 2, 1);
      if (name === 'Lord of the Void') g.board[1][2].site!.controller = 2;
      const source = addUnit(g, name, 1, 1, {
        ...(name === 'Lord of the Void' ? { region: 'void', voidwalk: true } : {}),
        ...(name === 'Gneissgnath Gnomes' ? { burrowing: true } : {}),
      });
      const target = name === 'Nightmare' ? addUnit(g, 'Enemy minion', 1, 1, { player: 2 }) : null;
      const prompts: TestPrompt[] = [];
      await withChoices(g, prompt => prompts.push(prompt), async () => {
        endTurnForTest(g);
        await flush();
        expect(g.turn).toBe(1);
        expect(g.phase).toBe('End');
        expect(prompts).toHaveLength(1);
        const first = prompts.shift();
        if (first?.kind !== 'confirm') throw new Error('Expected an optional end-of-turn confirmation');
        expect(first.pid).toBe(1);
        expect(first.title).toBe(name);
        first.resolve(accept);
        await flush();
        if (accept && name === 'Nightmare') {
          const direction = prompts.shift();
          if (direction?.kind !== 'single') throw new Error('Expected an optional push destination');
          expect(direction.pid).toBe(1);
          expect(g.turn).toBe(1);
          direction.resolve(direction.options[0].value);
          await flush();
        }
        expect(prompts).toHaveLength(0);
        expect(g.turn).toBe(2);
      });
      if (target) expect(target.x).toBe(accept ? 2 : 1);
      if (name === 'Gneissgnath Gnomes') expect(source.region).toBe(accept ? 'underground' : 'surface');
      if (name === 'Lord of the Void') expect(g.board[1][2].site?.rubble ?? !g.board[1][2].site).toBe(accept);
    },
  );
});

describe('optional movement and damage triggers', () => {
  it.each([false, true])('offers Questing Beast a stay choice with one legal destination (accept %s)', async accept => {
    const g = setup();
    site(g, 1, 1); site(g, 2, 1);
    const beast = addUnit(g, 'Questing Beast', 1, 1);
    expect(neighborsFor(beast, g, { maxSteps: 1, allowFreeSteps: false })).toEqual([{ x: 2, y: 1, region: 'surface' }]);
    // The effect must address the Beast's controller even once the turn changes.
    g.turn = 2;
    let prompts = 0;
    await withChoices(g, prompt => {
      expect(prompt.pid).toBe(1);
      expect(prompt.title).toBe('Questing Beast');
      expect(prompt.kind).toBe('single');
      if (prompt.kind !== 'single') throw new Error('Expected step selection');
      expect(prompt.options).toHaveLength(1);
      expect(prompt.cancelLabel).toBe('Stay');
      expect(beast.x).toBe(1);
      prompts++;
      prompt.resolve(accept ? prompt.options[0].value : null);
    }, () => processQuestingBeastAtEndOfTurn(g, 1));
    expect(prompts).toBe(1);
    expect(beast.x).toBe(accept ? 2 : 1);
  });

  it.each([false, true])('offers Adtonitum a choice before dealing damage (accept %s)', async accept => {
    const g = setup();
    g.turn = 2; // Enemy CPU turn: do not auto-accept a human's reaction.
    site(g, 1, 1); site(g, 2, 1);
    const dragon = addUnit(g, 'Adtonitum', 1, 1);
    const nearby = addUnit(g, 'Witness', 2, 1, { player: 2 });
    const below = addUnit(g, 'Burrower', 2, 1, { player: 2, region: 'underground', burrowing: true });
    let prompts = 0;
    await withChoices(g, prompt => {
      expect(prompt.pid).toBe(1);
      expect(prompt.title).toBe('Adtonitum');
      expect(prompt.kind).toBe('confirm');
      if (prompt.kind !== 'confirm') throw new Error('Expected damage confirmation');
      expect(nearby.damage).toBe(0);
      prompts++;
      prompt.resolve(accept);
    }, async () => {
      expect(moveUnitTo(g, dragon, 2, 1, 'surface')).toBe(true);
      expect(nearby.damage).toBe(0);
      await flush();
    });
    expect(prompts).toBe(1);
    expect(nearby.damage).toBe(accept ? 3 : 0);
    expect(below.damage).toBe(0);
  });

  it('asks only once when Adtonitum stops after a two-step move', async () => {
    const g = setup();
    site(g, 1, 1); site(g, 2, 1); site(g, 3, 1);
    const dragon = addUnit(g, 'Adtonitum', 1, 1, { movementPlus: 1 });
    const middle = addUnit(g, 'Middle', 2, 1, { player: 2 });
    const stop = addUnit(g, 'End', 3, 1, { player: 2 });
    let prompts = 0;
    await withChoices(g, prompt => {
      if (prompt.kind !== 'confirm') throw new Error('Expected stop effect confirmation');
      expect(dragon.x).toBe(3);
      prompts++;
      prompt.resolve(true);
    }, async () => {
      const move = moveAlongBasicMovementPath(g, dragon, { x: 3, y: 1, region: 'surface' });
      expect(move.reached).toBe(true);
      expect(stop.damage).toBe(0);
      await move.stopEffect;
    });
    expect(prompts).toBe(1);
    expect(middle.damage).toBe(0);
    expect(stop.damage).toBe(3);
  });
});

describe('Xeraphine Konrul', () => {
  it.each(['first', 'last', 'accept'] as const)('keeps the trade atomic (%s)', async answer => {
    const g = setup();
    site(g, 1, 1);
    addUnit(g, 'Xeraphine Konrul', 1, 1);
    const dead = ['A', 'B', 'C', 'D'].map(minion);
    g.cemetery[1] = [...dead];
    let prompts = 0;
    await withChoices(g, prompt => {
      expect(prompt.pid).toBe(1);
      expect(prompt.title).toBe('Xeraphine Konrul');
      expect(g.cemetery[1]).toEqual(dead);
      prompts++;
      if (prompt.kind === 'multi') {
        prompt.resolve(answer === 'first' ? null : dead.slice(0, 3).map(card => card.id));
      } else if (prompt.kind === 'single') {
        expect(prompt.cancelLabel).toBe('Skip');
        prompt.resolve(answer === 'last' ? null : dead[1].id);
      } else throw new Error('Expected cemetery selection');
    }, () => processXeraphineKonrulAtEndOfTurn(g, 1));
    expect(prompts).toBe(answer === 'first' ? 1 : 2);
    expect(g.cemetery[1]).toEqual(answer === 'accept' ? [dead[3]] : dead);
    expect(g.handSpells[1]).toEqual(answer === 'accept' ? [dead[1]] : []);
    expect(g.banished[1].map(card => card.id)).toEqual(answer === 'accept' ? [dead[0].id, dead[2].id] : []);
  });
});

describe('human end-phase choices', () => {
  it.each(['Questing Beast', 'Xeraphine Konrul'] as const)('waits for %s before advancing the turn', async name => {
    const g = setup();
    site(g, 1, 1); site(g, 2, 1);
    addUnit(g, name, 1, 1);
    const dead = ['A', 'B', 'C'].map(minion);
    g.cemetery[1] = [...dead];
    const prompts: TestPrompt[] = [];
    await withChoices(g, prompt => prompts.push(prompt), async () => {
      endTurnForTest(g);
      await flush();
      endTurnForTest(g); // The same turn cannot open a duplicate prompt.
      expect(g.turn).toBe(1);
      expect(g.turnNumber).toBe(3);
      expect(g.phase).toBe('End');
      expect(prompts).toHaveLength(1);
      const first = prompts[0];
      if (name === 'Xeraphine Konrul') {
        if (first.kind !== 'multi') throw new Error('Expected selection of three dead minions');
        first.resolve(dead.map(card => card.id));
        await flush();
        expect(g.turn).toBe(1);
        expect(g.cemetery[1]).toEqual(dead);
        expect(prompts).toHaveLength(2);
      }
      const last = prompts[prompts.length - 1];
      if (last?.kind !== 'single') throw new Error('Expected an optional final choice');
      last.resolve(null);
      await flush();
      expect(g.turn).toBe(2);
      expect(g.turnNumber).toBe(4);
      expect(g.cemetery[1]).toEqual(dead);
    });
  });
});

describe('Monstermorphosis', () => {
  it.each(['none', 'decline', 'hand', 'collection'] as const)('resolves the caster’s next turn and offers the only candidate (%s)', async answer => {
    const g = setup();
    const target = addUnit(g, 'Original Minion', 1, 2, { player: 2 });
    site(g, 1, 2);
    const replacement = { ...minion(answer === 'collection' ? 'Horrible Hybrids' : 'Monster'), subTypes: ['Monster'] };
    if (answer === 'collection') g.decks[1].collection = [replacement];
    if (answer === 'decline' || answer === 'hand') g.handSpells[1] = [replacement];
    let prompts = 0;
    await withChoices(g, prompt => {
      expect(prompt.pid).toBe(1);
      expect(prompt.title).toBe('Monstermorphosis');
      if (prompt.kind !== 'single') throw new Error('Expected optional transform selection');
      expect(prompt.options).toHaveLength(1);
      expect(prompt.cancelLabel).toBe('Skip');
      expect(target.name).toBe('Original Minion');
      prompts++;
      prompt.resolve(answer === 'decline' ? null : prompt.options[0].value);
    }, async () => {
      expect(await runSpell(g, 1, { name: 'Monstermorphosis' }, { kind: 'click', x: 1, y: 2 })).toBe(true);
      expect(isMinionDisabledHere(g, target)).toBe(true);
      g.turn = 2; g.turnNumber = 4;
      beginTurnForTest(g);
      expect(isMinionDisabledHere(g, target)).toBe(true);
      expect(prompts).toBe(0);
      g.turn = 1; g.turnNumber = 5;
      beginTurnForTest(g);
      await flush();
    });
    expect(prompts).toBe(answer === 'none' ? 0 : 1);
    expect(isMinionDisabledHere(g, target)).toBe(false);
    expect(target.name).toBe(answer === 'hand' || answer === 'collection' ? replacement.name : 'Original Minion');
    expect(g.handSpells[1]).toEqual(answer === 'decline' ? [replacement] : []);
    expect(g.decks[1].collection ?? []).toEqual([]);
  });
});
