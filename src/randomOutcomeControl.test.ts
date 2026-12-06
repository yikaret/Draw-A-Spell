import { describe, expect, it, vi } from 'vitest';
import {
  chooseRandomOutcome, disableUnitUntilNextTurn, startGameForTest, withModalQueueForTest,
  type Artifact, type Card, type Token,
} from './App';

function setup(catTimestamp: number, mechanismTimestamp: number) {
  const avatar: Extract<Card, { kind: 'Avatar' }> = {
    id: 'sorcerer', kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', power: 1, life: 20,
  };
  const game = startGameForTest({
    avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  const bearer = game.avatars[1];
  const mechanism: Artifact & { _animationTimestamp: number } = {
    id: 'mechanism', kind: 'Artifact', name: 'Kythera Mechanism', owner: 1, player: 1,
    carriedBy: bearer.id, x: bearer.x, y: bearer.y, region: 'surface',
    _animationTimestamp: mechanismTimestamp,
  };
  const cat: Token & { _animationTimestamp: number } = {
    id: 'cat', kind: 'Token', name: 'Black Cat', player: 2, element: 'Air', x: 2, y: 1, region: 'surface',
    power: 1, tapped: false, carrying: [], _animationTimestamp: catTimestamp,
  };
  game.artifacts.push(mechanism);
  bearer.carrying.push(mechanism.id);
  game.board[1][2].units.push(cat);
  return { game, cat };
}

describe('playable random replacements', () => {
  it.each([[2, 1, 2, 'Black Cat'], [1, 2, 1, 'Kythera Mechanism']] as const)(
    'lets only the newest applicable source pick before the RNG could run (%d vs %d)',
    async (catTimestamp, mechanismTimestamp, chooser, title) => {
      const { game } = setup(catTimestamp, mechanismTimestamp);
      const random = vi.spyOn(Math, 'random');
      try {
        let resolve: (() => void) | undefined;
        const prompts: string[] = [];
        await withModalQueueForTest(req => {
          if (req.kind !== 'single') return;
          prompts.push(req.title);
          expect(req.pid).toBe(chooser);
          resolve = () => req.resolve(4);
        }, async () => {
          const pending = chooseRandomOutcome(game, 6, { context: 'Test roll', controllerPid: 1 });
          expect(pending).toBeInstanceOf(Promise);
          expect(prompts).toEqual([title]);
          expect(random).not.toHaveBeenCalled();
          resolve?.();
          expect(await pending).toBe(4);
        });
        game.artifacts = [];
        game.board[1][2].units = [];
        random.mockReturnValue(0);
        expect(chooseRandomOutcome(game, 6, { context: 'Test roll', controllerPid: 1 })).toBe(0);
      } finally { random.mockRestore(); }
    },
  );

  it('ignores a disabled Cat and does not prompt for a one-option roll', async () => {
    const { game, cat } = setup(2, 1);
    disableUnitUntilNextTurn(game, cat, 1, 'Test');
    const prompts: string[] = [];
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') return;
      prompts.push(req.title);
      req.resolve(1);
    }, async () => {
      expect(chooseRandomOutcome(game, 1, { controllerPid: 1 })).toBe(0);
      expect(await chooseRandomOutcome(game, 3, { controllerPid: 1 })).toBe(1);
      expect(prompts).toEqual(['Kythera Mechanism']);
    });
  });
});
