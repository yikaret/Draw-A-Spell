import { describe, expect, it } from 'vitest';
import {
  availableMana,
  claimAdventureSite,
  moveUnitTo,
  placeSite,
  startGameForTest,
  tapAvatarForSite,
  threshold,
  withModalQueueForTest,
  type Card,
  type Site,
} from '../App';
import { buildAvatarQuestLiminalSite } from './liminalSites';
import { createAvatarQuestProgress } from './progress';

function questWithOwnedSite() {
  const sorcerer: Extract<Card, { kind: 'Avatar' }> = {
    id: 'sorcerer', kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER',
    element: 'Earth', power: 1, life: 20,
  };
  const game = startGameForTest({
    avatars: { 1: { card: sorcerer }, 2: { card: sorcerer } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  const { x, y } = game.avatars[1];
  const owned: Site = { id: 'home', name: 'Home', type: 'Site', controller: 1, elements: ['Earth'], isWater: false };
  const neutral: Site = { id: 'river', name: 'River', type: 'Site', controller: null, elements: ['Water'], isWater: true };
  game.board[y][x - 1].site = owned;
  game.board[y][x].site = neutral;
  const ownedKey = `${x - 1},${y}`;
  const adv = game._adventure = {
    enabled: true, coopPlayers: 1, scenario: null, inventory: { 1: [], 2: [] },
    rarityCaps: { Ordinary: 4, Exceptional: 3, Elite: 2, Unique: 1 },
    claimedSites: { [ownedKey]: 1 as const }, seatClaims: { [ownedKey]: 1 as const },
    avatarQuest: createAvatarQuestProgress(),
  };
  return { game, adv, owned, neutral, ownedKey, x, y };
}

describe('Avatar’s Quest Site limit', () => {
  it('leaves both Sites alone when declining and replaces control when ceding on a claim', async () => {
    const { game, adv, owned, neutral, ownedKey, x, y } = questWithOwnedSite();
    let cede: string | null = null;
    const claim = () => withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected a Site choice');
      expect(request.options.map(option => option.label)).toEqual(['Home · Tile 17']);
      request.resolve(cede);
    }, () => claimAdventureSite(game, 1));

    expect(await claim()).toBe(false);
    expect(owned.controller).toBe(1);
    expect(neutral.controller).toBeNull();

    cede = owned.id;
    expect(await claim()).toBe(true);
    expect(owned.controller).toBeNull();
    expect(neutral.controller).toBe(1);
    expect(adv.claimedSites).toEqual({ [ownedKey]: null, [`${x},${y}`]: 1 });
    expect(adv.seatClaims).toEqual({ [ownedKey]: null, [`${x},${y}`]: 1 });
    expect(threshold(game, 1)).toMatchObject({ Water: 1 });
    expect(threshold(game, 1).Earth).toBeUndefined();
  });

  it('refunds the Atlas tap when declining and tracks the new Site after ceding', async () => {
    const { game, adv, owned, ownedKey, x, y } = questWithOwnedSite();
    const card: Card = { id: 'ridge', name: 'New Ridge', kind: 'Site', elements: ['Air'] };
    game.handAtlas[1].push(card);
    let cede: string | null = null;
    const place = () => withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected a Site choice');
      request.resolve(cede);
    }, () => {
      tapAvatarForSite(game, 1);
      return placeSite(game, 1, x - 2, y);
    });

    await place();
    expect(game.avatars[1].tapped).toBe(false);
    expect(game.handAtlas[1]).toEqual([card]);
    expect(owned.controller).toBe(1);
    expect(game.board[y][x - 2].site).toBeNull();

    cede = owned.id;
    await place();
    expect(game.avatars[1].tapped).toBe(true);
    expect(game.handAtlas[1]).toEqual([]);
    expect(owned.controller).toBeNull();
    expect(game.board[y][x - 2].site?.controller).toBe(1);
    expect(adv.claimedSites).toEqual({ [ownedKey]: null, [`${x - 2},${y}`]: 1 });
    expect(threshold(game, 1)).toMatchObject({ Air: 1 });
  });

  it('allows control of a second Site at Level 2', async () => {
    const { game, adv, owned, neutral } = questWithOwnedSite();
    adv.avatarQuest.essence = 5;
    expect(await claimAdventureSite(game, 1)).toBe(true);
    expect(owned.controller).toBe(1);
    expect(neutral.controller).toBe(1);
    expect(threshold(game, 1)).toMatchObject({ Earth: 1, Water: 1 });
  });
});

describe('Avatar’s Quest liminal terrain', () => {
  it('materializes authored terrain and grants threshold to both Avatars on the surface without mana or a claim', async () => {
    const { game, owned, x, y } = questWithOwnedSite();
    const avatar = game.avatars[1];
    const opponent = game.avatars[2];
    const card = buildAvatarQuestLiminalSite('Waterway')!;
    const dest = { x: x + 1, y };
    const key = `${dest.x},${dest.y}`;
    game._adventure!.scenario = {
      label: 'Terrain fixture', size: { w: game.width, h: game.height }, tiles: {
        [key]: { revealed: true, cards: [{ id: 'authored-waterway', name: card.name, kind: 'Site', card }] },
      },
    };
    const manaBefore = availableMana(game, 1);

    expect(moveUnitTo(game, avatar, dest.x, dest.y, 'surface')).toBe(true);
    expect(game.board[dest.y][dest.x].site).toMatchObject({ name: 'Waterway', controller: null, isWater: true, avatarQuestTerrain: { threshold: { Water: 1 } } });
    expect(await claimAdventureSite(game, 1)).toBe(false);
    expect(owned.controller).toBe(1);
    expect(game._adventure!.claimedSites[key]).toBeNull();
    expect(availableMana(game, 1)).toBe(manaBefore);
    expect(threshold(game, 1)).toEqual({ Earth: 1, Water: 1 });

    expect(moveUnitTo(game, opponent, dest.x, dest.y, 'surface')).toBe(true);
    expect(threshold(game, 2)).toEqual({ Water: 1 });
    expect(moveUnitTo(game, opponent, dest.x, dest.y, 'underwater')).toBe(true);
    expect(threshold(game, 2)).toEqual({});

    expect(moveUnitTo(game, avatar, x, y, 'surface')).toBe(true);
    expect(threshold(game, 1)).toEqual({ Earth: 1 });
  });

  it('allows a map to override threshold independently of Water movement', () => {
    expect(buildAvatarQuestLiminalSite(' Road ')?.avatarQuestTerrain?.threshold).toEqual({});
    expect(buildAvatarQuestLiminalSite('Open Sea', {})?.elements).toEqual(['Water']);
    expect(buildAvatarQuestLiminalSite('Open Sea', {})?.avatarQuestTerrain?.threshold).toEqual({});
    expect(buildAvatarQuestLiminalSite('Mountain')).toMatchObject({ elements: ['Air'], avatarQuestTerrain: { threshold: { Air: 1 } } });
    expect(buildAvatarQuestLiminalSite('Mountain', { Air: 2 })?.avatarQuestTerrain?.threshold).toEqual({ Air: 2 });
    expect(buildAvatarQuestLiminalSite('Mountain Pass')).toBeUndefined();
  });
});
