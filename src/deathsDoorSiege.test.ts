import { describe, expect, it } from 'vitest';
import {
  resolveMoveAndAttack,
  startGameForTest,
  withLiveGameProviderForTest,
  withModalQueueForTest,
  type Site,
} from './App';

describe("Site attacks from an Avatar at Death's Door", () => {
  it.each([
    { siteName: 'Rustic Village', life: 20, expectedLife: 19, siegeLog: 'Controller loses 1 life.' },
    { siteName: 'City of Glass', life: 0, expectedLife: 0, siegeLog: 'but no life is lost.' },
  ])('resolves the siege on $siteName when its controller is at $life life', async ({ siteName, life, expectedLife, siegeLog }) => {
    const game = startGameForTest({
      avatars: {
        1: { card: { id: 'magician', kind: 'Avatar', name: 'Magician', code: 'MAGICIAN', element: 'Air', power: 1, life: 20 } },
        2: { card: { id: 'archimago', kind: 'Avatar', name: 'Archimago', code: 'ARCHIMAGO', element: 'Air', power: 1, life: 20 } },
      },
      decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
    });
    game.turnNumber = 5;
    const magician = game.avatars[1];
    const archimago = game.avatars[2];
    Object.assign(magician, { life: 0, deathsDoor: true });
    Object.assign(archimago, { life, deathsDoor: life === 0 });
    // The opponent is exposed if already at Death’s Door, not protected by the turn they entered it.
    expect(game.protectedDD[2]).toBe(false);

    const { x, y, region } = magician;
    const destination = { x, y: y - 1, region };
    const ground: Site = { id: 'origin', type: 'Site', name: 'Steppe', controller: 1, isWater: false, elements: ['Earth'] };
    const enemySite: Site = { ...ground, id: 'enemy', name: siteName, controller: 2 };
    game.board[y][x].site = ground;
    game.board[destination.y][x].site = enemySite;

    await withLiveGameProviderForTest(game, () => withModalQueueForTest(prompt => {
      if (prompt.kind === 'confirm' && prompt.title === 'Magician — Confirm Attack') return prompt.resolve(true);
      throw new Error(`Unexpected prompt: ${prompt.title}`);
    }, () => resolveMoveAndAttack(game, 1, magician.id, destination, { preferredTargetSiteId: enemySite.id })));

    expect(magician).toMatchObject({ ...destination, tapped: true, life: 0, deathsDoor: true });
    expect(game.log).toContainEqual(expect.stringContaining(`Magician attacks ${siteName} at `));
    expect(game.log).toContainEqual(expect.stringContaining(siegeLog));
    expect(archimago.life).toBe(expectedLife);
    expect(game.pendingDeathBlows).toBeFalsy();
    expect(game.winner).toBeNull();
    if (siteName === 'City of Glass') {
      expect(game.board[destination.y][x].site).toMatchObject({ rubble: true });
      expect(game.cemetery[2]).toContainEqual(expect.objectContaining({ name: 'City of Glass' }));
    }
  });
});
