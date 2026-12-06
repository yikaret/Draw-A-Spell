import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fetchLocalPool, getAvatarQuestCaravan, getAvatarQuestTileArrival, restoreAvatarQuestCheckpoint, startAvatarQuest,
  talkToAvatarQuestRatContact, tradeWithAvatarQuestCaravan, withModalQueueForTest, type Card, type Game,
} from '../App';
import { createAvatarQuestCaravan, getAvatarQuestCaravanSchedule } from './caravan';
import {
  acceptAvatarQuest, AVATAR_QUEST_BEACON, AVATAR_QUEST_RAT_ENCOUNTER_ID, recordAvatarQuestMinionDefeat,
  saveAvatarQuestCheckpoint, visitAvatarQuestTile,
} from './progress';

const cardPool = new Map<string, Card>();

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    for (const card of await fetchLocalPool()) cardPool.set(card.name, card);
  } finally {
    vi.unstubAllGlobals();
  }
});

function start() {
  return startAvatarQuest(['Wild Boars', 'Overpower', 'Grain Sparrow', 'Bless'].map(name => cardPool.get(name)!));
}

async function finishGranary(game: Game) {
  const progress = game._adventure!.avatarQuest!;
  acceptAvatarQuest(progress, 'granary');
  visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
  recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_ENCOUNTER_ID, 1);
  await withModalQueueForTest(request => {
    if (request.kind !== 'confirm') throw new Error('Expected the Elder’s turn-in.');
    request.resolve(true);
  }, () => talkToAvatarQuestRatContact(game, 'granary'));
}

function buy(game: Game, name: string, payment: string[], confirm?: () => void) {
  return withModalQueueForTest(request => {
    if (request.kind === 'single') request.resolve(request.options.find(option => option.label === name)!.value);
    else if (request.kind === 'multi') request.resolve(payment.map(id => `equipped:${id}`));
    else if (request.kind === 'confirm') {
      confirm?.();
      request.resolve(true);
    } else throw new Error('Unexpected caravan prompt.');
  }, () => tradeWithAvatarQuestCaravan(game));
}

function storageFixture() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => items.set(key, value) };
}

describe('Avatar’s Quest caravan', () => {
  it('alternates seven-day visits between the two towns', () => {
    const state = createAvatarQuestCaravan(12);
    expect(getAvatarQuestCaravanSchedule(state, 12)).toMatchObject({ stop: { name: 'Humble Village' }, nextDay: 19 });
    expect(getAvatarQuestCaravanSchedule(state, 18)).toMatchObject({ stop: { name: 'Humble Village' } });
    expect(getAvatarQuestCaravanSchedule(state, 19)).toMatchObject({ stop: { name: 'Rustic Village' }, nextDay: 26 });
    expect(getAvatarQuestCaravanSchedule(state, 26)).toMatchObject({ stop: { name: 'Humble Village' } });
  });

  it('unlocks on the Granary turn-in and preserves barter stock, Essence, and schedule after a save', async () => {
    const game = start();
    expect(getAvatarQuestCaravan(game)).toBeUndefined();
    const adventure = game._adventure!;
    adventure.campaign!.day = 9;
    await finishGranary(game);
    expect(getAvatarQuestCaravan(game)).toMatchObject({ stop: { x: 0, y: 9 }, nextDay: 16 });
    const paid = game.handSpells[1][0]!;
    const essence = adventure.avatarQuest!.essence;
    await buy(game, 'Just a Rock', [paid.id]);
    expect(game.handSpells[1].map(card => card.name)).toContain('Just a Rock');
    expect(game.banished[1].map(card => card.id)).toEqual([paid.id]);
    expect(adventure.avatarQuest!.essence).toBe(essence);
    const storage = storageFixture();
    saveAvatarQuestCheckpoint('caravan', game, storage);
    const restored = restoreAvatarQuestCheckpoint('caravan', storage)!;
    restored._adventure!.campaign!.day = 16;
    expect(getAvatarQuestCaravan(restored)).toMatchObject({
      stop: { name: 'Rustic Village' }, inventory: ['Dispel', 'Holy Water'], nextDay: 23,
    });
  });

  it('waits at the other town when its scheduled stop is threatened', async () => {
    const game = start();
    await finishGranary(game);
    const town = game.board[9]![0]!;
    town.units.push({ ...game.avatars[1], id: 'test-enemy', player: 2 });
    expect(getAvatarQuestCaravan(game)).toMatchObject({ stop: { name: 'Rustic Village' } });
    await withModalQueueForTest(() => { throw new Error('The merchant must not appear during combat.'); }, () => tradeWithAvatarQuestCaravan(game));
  });

  it('shows the greeting, prices, and unavailable wares in the first choice', async () => {
    const game = start();
    await finishGranary(game);
    game.handSpells[1].splice(1);

    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the stock list immediately.');
      expect(renderToStaticMarkup(request.message)).toContain('We bring a few things the villages can use.');
      expect(request.showOptionDescriptions).toBe(true);
      expect(request.options).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Just a Rock', description: 'Trade for 1 Ordinary card', disabled: false }),
        expect.objectContaining({ label: 'Holy Water', description: expect.stringContaining('No exact payment available'), disabled: true }),
      ]));
      request.resolve(null);
    }, () => tradeWithAvatarQuestCaravan(game));
  });

  it('lists the final ware and explains when payment would leave a full hand', async () => {
    const game = start();
    await finishGranary(game);
    game._adventure!.avatarQuestCaravan!.inventory = ['Just a Rock'];
    const ordinary = game.handSpells[1][0]!;
    game.decks[1].spellbook.push(ordinary);
    game.handSpells[1] = Array.from({ length: 7 }, (_, index) => ({ ...ordinary, id: `unique-${index}`, rarity: 'Unique' }));

    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the remaining ware.');
      expect(request.options).toEqual([
        expect.objectContaining({ label: 'Just a Rock', description: expect.stringContaining('Make room in your hand'), disabled: true }),
      ]);
      request.resolve(null);
    }, () => tradeWithAvatarQuestCaravan(game));
  });

  it('opens trade at Humble Village when restoring an eligible older checkpoint', async () => {
    const game = start();
    await finishGranary(game);
    game._adventure!.campaign!.day = 15;
    delete game._adventure!.avatarQuestCaravan;
    const storage = storageFixture();
    saveAvatarQuestCheckpoint('legacy-caravan', game, storage);
    const restored = restoreAvatarQuestCheckpoint('legacy-caravan', storage)!;
    expect(getAvatarQuestCaravan(restored)).toMatchObject({ stop: { name: 'Humble Village' }, nextDay: 22 });
    expect(getAvatarQuestTileArrival(restored)).toMatchObject({ x: 0, y: 9, region: 'surface' });
  });

  it('leaves all remaining payment cards and stock alone if a selected card disappears', async () => {
    const game = start();
    await finishGranary(game);
    const [first, second] = game.handSpells[1];
    await buy(game, 'Holy Water', [first.id, second.id], () => game.handSpells[1].splice(1, 1));
    expect(game.handSpells[1].map(card => card.id)).toContain(first.id);
    expect(game.handSpells[1].map(card => card.name)).not.toContain('Holy Water');
    expect(game.banished[1]).toEqual([]);
    expect(getAvatarQuestCaravan(game)?.inventory).toContain('Holy Water');
  });
});
