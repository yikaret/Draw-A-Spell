import { describe, expect, it } from 'vitest';
import {
  availableMana, beginCastFromHand, forcePlaceSite, startGameForTest,
  withLiveGameProviderForTest, withModalQueueForTest, type Card, type Elem, type Game,
} from './App';
import { runSpell } from './abilities/spells';

const site = (id: string, name: string, ...elements: Elem[]): Extract<Card, { kind: 'Site' }> =>
  ({ id, kind: 'Site', name, elements });
const mirror = site('mirror', 'Mirror Realm');
const land = site('land', 'Dry Ground', 'Earth');
const water = site('water', 'Test River', 'Water', 'Earth');
const overflow: Extract<Card, { kind: 'Spell' }> = {
  id: 'overflow', kind: 'Spell', name: 'Overflow', spellCode: 'OVERFLOW',
  element: 'Water', cost: 3, threshold: { Water: 2 },
};

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', life: 20, power: 1,
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turnNumber = 3;
  game.turn = 1;
  game.phase = 'Main';
  game.firstTurnSiteLock[1] = false;
  forcePlaceSite(game, 1, 2, 3, site('s1', 'Allied River', 'Water'));
  forcePlaceSite(game, 1, 2, 2, site('s2', 'Allied Shore', 'Water'));
  forcePlaceSite(game, 1, 3, 3, site('s3', 'Allied Meadow', 'Earth'));
  return game;
}

const resolve = (game: Game) => runSpell(game, 1, { ...overflow }, { kind: 'immediate' });

describe('Overflow', () => {
  it('draws before asking, offers only qualifying sites and tiles, and plays without using the Avatar tap', async () => {
    const game = setup();
    game.avatars[1].tapped = true;
    game.decks[1].atlas = [water, site('other-water', 'Next River', 'Water')];
    game.handAtlas[1] = [mirror, land];
    game.handSpells[1] = [{ ...overflow }];
    expect(availableMana(game, 1)).toBe(3);
    const prompts: string[] = [];

    await withLiveGameProviderForTest(game, () => withModalQueueForTest(prompt => {
      prompts.push(prompt.title);
      if (prompt.kind === 'confirm') {
        expect(prompt.title).toBe('Confirm Spell Cast');
        prompt.resolve(true);
      } else if (prompt.kind === 'single') {
        expect(prompt.pid).toBe(1);
        expect(prompt.allowCancel).toBe(true);
        expect(game.decks[1].atlas.map(card => card.id)).toEqual(['other-water']);
        expect(game.handAtlas[1]).toContain(water);
        if (prompt.title === 'Overflow — Play a Water Site') {
          expect(prompt.options.map(option => option.value)).toEqual([water.id]);
          prompt.resolve(water.id);
        } else {
          expect(prompt.title).toBe('Overflow — Choose a Tile');
          expect(prompt.options.map(option => option.label)).not.toContain('Tile 1');
          expect(prompt.options.map(option => option.label)).not.toContain('Tile 18');
          const target = prompt.options.find(option => option.label === 'Tile 8');
          expect(target).toBeDefined();
          prompt.resolve(target!.value);
        }
      } else {
        throw new Error(`Unexpected ${prompt.kind} prompt`);
      }
    }, () => beginCastFromHand(game, 1, overflow.id)));

    expect(prompts).toEqual(['Confirm Spell Cast', 'Overflow — Play a Water Site', 'Overflow — Choose a Tile']);
    expect(game.avatars[1].tapped).toBe(true);
    expect(game.board[1][2].site).toMatchObject({ name: water.name, controller: 1, isWater: true, elements: ['Water', 'Earth'] });
    expect(game.handAtlas[1]).toEqual([mirror, land]);
    expect(game.cemetery[1].map(card => card.id)).toEqual([overflow.id]);
    expect(availableMana(game, 1)).toBe(1);
    expect(game).not.toHaveProperty('_pendingSiteMode');
  });

  it.each(['card', 'tile'])('keeps its draw when the player skips the optional %s choice', async stage => {
    const game = setup();
    game.handAtlas[1] = [water];
    game.decks[1].atlas = [land];
    const asked: string[] = [];

    expect(await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'single') throw new Error('Expected a choice');
      asked.push(prompt.title);
      prompt.resolve(stage === 'card' || prompt.title.endsWith('Tile') ? null : water.id);
    }, () => resolve(game))).toBe(true);

    expect(asked).toHaveLength(stage === 'card' ? 1 : 2);
    expect(game.handAtlas[1]).toEqual([water, land]);
    expect(game.avatars[1].tapped).toBe(false);
    expect(game.board[1][2].site).toBeNull();
    expect(game.log).toContain('Overflow — optional site play declined.');
  });

  it('does not offer Mirror Realm even when nearby Water sites could be copied', async () => {
    const game = setup();
    game.decks[1].atlas = [mirror];
    expect(await withModalQueueForTest(() => { throw new Error('No eligible play'); }, () => resolve(game))).toBe(true);
    expect(game.handAtlas[1]).toEqual([mirror]);
    expect(game.log).toContain('Overflow — no Water site in hand can be played.');
  });

  it('makes a legal choice without a human prompt for the CPU', async () => {
    const game = setup();
    Object.assign(game, { _cpuPlayerIds: [1] });
    game.handAtlas[1] = [mirror, water];
    game.decks[1].atlas = [land];

    expect(await withModalQueueForTest(() => { throw new Error('CPU should not ask'); }, () => resolve(game))).toBe(true);
    expect(game.handAtlas[1]).toEqual([mirror, land]);
    expect(game.board.flat().filter(cell => cell.site?.name === water.name)).toHaveLength(1);
    expect(game.avatars[1].tapped).toBe(false);
  });

  it('does not overwrite a tile that ceased to be legal during the choice', async () => {
    const game = setup();
    game.decks[1].atlas = [water];
    expect(await withLiveGameProviderForTest(game, () => withModalQueueForTest(prompt => {
      if (prompt.kind !== 'single') throw new Error('Expected a choice');
      if (prompt.title === 'Overflow — Play a Water Site') {
        prompt.resolve(water.id);
      } else {
        const target = prompt.options.find(option => option.label === 'Tile 8');
        expect(target).toBeDefined();
        forcePlaceSite(game, 2, 2, 1, site('stale', 'New Enemy Site', 'Earth'));
        prompt.resolve(target!.value);
      }
    }, () => resolve(game)))).toBe(true);
    expect(game.handAtlas[1]).toEqual([water]);
    expect(game.board[1][2].site?.name).toBe('New Enemy Site');
    expect(game).not.toHaveProperty('_pendingSiteMode');
  });
});
