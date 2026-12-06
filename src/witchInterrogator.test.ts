import { describe, expect, it, vi } from 'vitest';
import {
  activateAvatarSpecialForTest,
  beginTurnForTest,
  damageUnit,
  fight,
  modifiedCostFor,
  startGameForTest,
  strikeDamagePlus,
  withLiveGameProviderForTest,
  withModalQueueForTest,
  type Card,
  type Game,
  type Token,
} from './App';

const spell = (id: string): Extract<Card, { kind: 'Spell' }> => ({
  id, name: `Test spell ${id}`, kind: 'Spell', element: 'Earth', cost: 2, threshold: {},
});

function mirror(name: 'Witch' | 'Interrogator', power = 1): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name, element: 'Air', power, life: 20, code: 'SORCERER',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('avatar-1') }, 2: { card: avatar('avatar-2') } },
    decks: {
      1: { atlas: [], spellbook: [] },
      2: { atlas: [], spellbook: [] },
    },
  });
  game.decks[1].spellbook = [spell('1a'), spell('1b')];
  game.decks[2].spellbook = [spell('2a'), spell('2b')];
  return game;
}

function makeMinion(game: Game, pid: 1 | 2, id: string, power = 1): Token {
  const av = game.avatars[pid];
  const unit: Token = {
    id, kind: 'Token', name: id, element: 'Earth', player: pid,
    x: av.x, y: av.y, region: av.region, tapped: false, power, carrying: [],
  };
  game.board[av.y][av.x].units.push(unit);
  return unit;
}

const startTurn = (game: Game, pid: 1 | 2) => {
  game.turnNumber += 1;
  game.turn = pid;
  beginTurnForTest(game);
  game.phase = 'Main';
};

async function curse(game: Game, source: 1 | 2, target: 1 | 2, choice: 'power' | 'spellTax' | 'life', availableTargets = 2) {
  const prompts: string[] = [];
  await withLiveGameProviderForTest(game, () =>
    withModalQueueForTest(req => {
      expect(req.kind).toBe('single');
      if (req.kind !== 'single') return;
      expect(req.pid).toBe(source);
      prompts.push(req.title);
      if (req.title === 'Witch — Choose an Avatar') {
        expect(req.options).toHaveLength(availableTargets);
        expect(req.options).toContainEqual(expect.objectContaining({ value: game.avatars[target].id }));
        req.resolve(game.avatars[target].id);
      } else {
        req.resolve(choice);
      }
    }, async () => {
      activateAvatarSpecialForTest(game, source);
      await vi.waitFor(() => expect(game.avatars[source].tapped).toBe(true));
    })
  );
  expect(prompts).toEqual(['Witch — Choose an Avatar', 'Witch — Choose a Curse']);
}

describe('Witch curse ownership', () => {
  it('does not mutate printed power or inflate it when a temporary curse expires', async () => {
    const game = mirror('Witch');
    game.turn = 1;
    game.phase = 'Main';
    await curse(game, 1, 2, 'power');
    expect(game.avatars[2].power).toBe(1);
    expect(strikeDamagePlus(game, game.avatars[2])).toBe(0);
    startTurn(game, 2);
    expect(strikeDamagePlus(game, game.avatars[2])).toBe(0);
    startTurn(game, 1);
    expect(strikeDamagePlus(game, game.avatars[2])).toBe(1);
  });

  it('allows self-targeting and does not clear the other Witch’s power curse', async () => {
    const game = mirror('Witch', 7);
    game.turn = 1;
    game.phase = 'Main';
    await curse(game, 1, 1, 'power');
    startTurn(game, 2);
    await curse(game, 2, 1, 'power');
    expect(strikeDamagePlus(game, game.avatars[1])).toBe(1);
    expect(strikeDamagePlus(game, game.avatars[2])).toBe(7);
    startTurn(game, 1);
    expect(strikeDamagePlus(game, game.avatars[1])).toBe(4);
    startTurn(game, 2);
    expect(strikeDamagePlus(game, game.avatars[1])).toBe(7);
  });

  it('applies self-targeted tax only on the target’s next turn', async () => {
    const game = mirror('Witch');
    game.turn = 1;
    game.phase = 'Main';
    game.avatars[2].region = 'underwater';
    const card = spell('pricing');
    await curse(game, 1, 1, 'spellTax', 1);
    expect(modifiedCostFor(game, 1, card, 2)).toBe(2);
    startTurn(game, 2);
    expect(modifiedCostFor(game, 2, card, 2)).toBe(2);
    startTurn(game, 1);
    expect(modifiedCostFor(game, 1, card, 2)).toBe(3);
    startTurn(game, 2);
    startTurn(game, 1);
    expect(modifiedCostFor(game, 1, card, 2)).toBe(2);
  });
});

describe('Interrogator strike ownership', () => {
  it('routes payment to the struck player and allows paying exactly 3 life', async () => {
    const game = mirror('Interrogator');
    const attacker = makeMinion(game, 1, 'attacking minion');
    const defender = game.avatars[2];
    defender.life = 4;
    game.turn = 1;
    await withLiveGameProviderForTest(game, () =>
      withModalQueueForTest(req => {
        if (req.kind === 'confirm') {
          expect(req.title).toBe('Interrogator');
          expect(req.pid).toBe(2);
          expect(defender.life).toBe(3);
          req.resolve(true);
        } else if (req.kind === 'alert') {
          req.resolve();
        } else {
          throw new Error(`Unexpected prompt: ${req.title}`);
        }
      }, async () => {
        damageUnit(game, defender, 1, { sourceUnit: attacker, isRangedStrike: false });
        await vi.waitFor(() => expect(defender.deathsDoor).toBe(true));
      })
    );
    expect(defender.life).toBe(0);
    expect(game.winner).toBeNull();
    expect(game.handSpells[1]).toHaveLength(0);
  });

  it('does not offer payment at 2 life and only rewards the striking seat', async () => {
    const game = mirror('Interrogator');
    const attacker = makeMinion(game, 2, 'attacking minion');
    game.avatars[1].life = 3;
    game.turn = 2;
    await withModalQueueForTest(req => { throw new Error(`Unexpected prompt: ${req.title}`); }, () => {
      damageUnit(game, game.avatars[1], 1, { sourceUnit: attacker, isRangedStrike: true });
    });
    expect(game.avatars[1].life).toBe(2);
    expect(game.handSpells[1]).toHaveLength(0);
    expect(game.handSpells[2].map(card => card.id)).toEqual(['2a']);
  });

  it('counts a zero-power strike made by the Interrogator itself', () => {
    const game = mirror('Interrogator', 0);
    game.avatars[1].life = game.avatars[2].life = 2;
    fight(game, game.avatars[1], [game.avatars[2]], true);
    expect(game.avatars[2].life).toBe(2);
    expect(game.handSpells[1].map(card => card.id)).toEqual(['1a']);
    expect(game.handSpells[2]).toHaveLength(1); // The defender’s zero-power counterstrike also qualifies.
  });

  it('rechecks payment between simultaneous counterstrikes by the other seat', async () => {
    const game = mirror('Interrogator', 0);
    const attacker = game.avatars[1];
    attacker.life = 5;
    const defenders = [makeMinion(game, 2, 'defender-a'), makeMinion(game, 2, 'defender-b')];
    const payers: Array<number | undefined> = [];
    await withLiveGameProviderForTest(game, () =>
      withModalQueueForTest(req => {
        if (req.kind === 'confirm') {
          payers.push(req.pid);
          req.resolve(true);
        } else if (req.kind === 'alert') {
          req.resolve();
        } else {
          throw new Error(`Unexpected prompt: ${req.title}`);
        }
      }, async () => {
        fight(game, attacker, defenders, true);
        await vi.waitFor(() => expect(game.handSpells[2]).toHaveLength(1));
      })
    );
    expect(payers).toEqual([1]); // On P1's turn, two P2 allies strike; only the first payment is possible.
    expect(attacker.deathsDoor).toBe(true);
    expect(game.handSpells[1]).toHaveLength(0);
  });
});
