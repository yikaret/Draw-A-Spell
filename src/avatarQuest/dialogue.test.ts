import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  chooseAvatarQuestPrologueTopic,
  fetchLocalPool,
  finishAvatarQuestFlyover,
  finishAvatarQuestPrologue,
  getAvatarQuestFlyoverTiles,
  hasQueuedAvatarQuestNpcEntry,
  moveUnitTo,
  prepareAvatarQuestEntry,
  restoreAvatarQuestCheckpoint,
  startAvatarQuest,
  takeAvatarQuestNpcEntry,
  talkToAvatarQuestRatContact,
  withModalQueueForTest,
  type Card,
  type Game,
} from '../App';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_RAT_ENCOUNTER_ID,
  AVATAR_QUEST_START,
  acceptAvatarQuestRatQuest,
  recordAvatarQuestMinionDefeat,
  saveAvatarQuestCheckpoint,
  visitAvatarQuestTile,
} from './progress';

const cards = new Map<string, Card>();

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    for (const card of await fetchLocalPool()) cards.set(card.name, card);
  } finally {
    vi.unstubAllGlobals();
  }
});

const { x, y } = AVATAR_QUEST_START;

function start() {
  return startAvatarQuest(['Wild Boars', 'Overpower', 'Grain Sparrow', 'Bless'].map(name => cards.get(name)!));
}

function startAwayFromElder() {
  const g = start();
  expect(hasQueuedAvatarQuestNpcEntry(g)).toBe(false);
  expect(moveUnitTo(g, g.avatars[1], x, y - 1, 'surface')).toBe(true);
  return g;
}

function resume(g: Game): Game {
  const saves = new Map<string, string>();
  const storage = {
    getItem: (key: string) => saves.get(key) ?? null,
    setItem: (key: string, value: string) => { saves.set(key, value); },
  };
  expect(saveAvatarQuestCheckpoint('dialogue-resume', g, storage)).toBe(true);
  const resumed = restoreAvatarQuestCheckpoint('dialogue-resume', storage);
  if (!resumed) throw new Error('Expected to resume a saved quest.');
  return resumed;
}

describe('Automatic quest dialogue', () => {
  it('uses the actual terrain at both ends of the flyover without discovering tiles', () => {
    const game = start();
    const visited = [...game._adventure!.avatarQuest!.visitedTiles];
    const tiles = getAvatarQuestFlyoverTiles(game);

    expect(tiles).toHaveLength(100);
    expect(tiles.find(tile => tile.x === 9 && tile.y === 0)).toMatchObject({ name: 'Iceberg', sources: expect.arrayContaining([expect.stringMatching(/iceberg/i)]) });
    expect(tiles.find(tile => tile.x === x && tile.y === y)).toMatchObject({ name: 'Humble Village', sources: expect.arrayContaining([expect.stringMatching(/humble_village/i)]) });
    expect(game._adventure?.avatarQuest?.visitedTiles).toEqual(visited);
    expect(game._adventure?.scenario?.tiles['9,0'].fog).toBe(true);
  });

  it('resumes the opening conversation and hands off once to the Elder on Day 1', () => {
    const game = start();
    prepareAvatarQuestEntry(game);
    expect(game._adventure?.avatarQuestPrologue?.flyoverPending).toBe(true);
    expect(takeAvatarQuestNpcEntry(game)).toBeNull();
    expect(chooseAvatarQuestPrologueTopic(game, 'study')).toBe(false);
    expect(finishAvatarQuestPrologue(game)).toBe(false);

    const flyover = resume(game);
    expect(flyover._adventure?.avatarQuestPrologue?.flyoverPending).toBe(true);
    expect(finishAvatarQuestFlyover(flyover)).toBe(true);
    expect(finishAvatarQuestFlyover(flyover)).toBe(false);
    expect(takeAvatarQuestNpcEntry(flyover)).toBeNull();
    expect(chooseAvatarQuestPrologueTopic(flyover, 'study')).toBe(true);
    expect(chooseAvatarQuestPrologueTopic(flyover, 'missing-topic')).toBe(false);

    const resumed = resume(flyover);
    expect(resumed._adventure?.avatarQuestPrologue?.flyoverPending).toBeUndefined();
    expect(resumed._adventure?.avatarQuestPrologue?.selectedId).toBe('study');
    expect(takeAvatarQuestNpcEntry(resumed)).toBeNull();
    expect(chooseAvatarQuestPrologueTopic(resumed)).toBe(true);
    expect(finishAvatarQuestPrologue(resumed)).toBe(true);
    expect(finishAvatarQuestPrologue(resumed)).toBe(false);

    const village = resume(resumed);
    expect(village._adventure?.avatarQuestPrologue).toBeUndefined();
    expect(village.avatars[1]).toMatchObject({ name: 'Sorcerer', x, y });
    expect(village._adventure?.campaign?.day).toBe(1);
    expect(village._adventure?.avatarQuest?.essence).toBe(0);
    expect(takeAvatarQuestNpcEntry(village)).toBe('granary');
    expect(takeAvatarQuestNpcEntry(village)).toBeNull();
    expect(resume(start())._adventure?.avatarQuestPrologue).toBeUndefined();
  });

  it('queues the Elder on a safe return and consumes the entry once movement settles', () => {
    const g = startAwayFromElder();
    expect(moveUnitTo(g, g.avatars[1], x, y, 'surface')).toBe(true);
    expect(hasQueuedAvatarQuestNpcEntry(g)).toBe(true);

    g.resolving = true;
    expect(takeAvatarQuestNpcEntry(g)).toBeNull();
    g.resolving = false;
    expect(takeAvatarQuestNpcEntry(g)).toBe('granary');
    expect(takeAvatarQuestNpcEntry(g)).toBeNull();
  });

  it('opens once across snapshots of a visit and opens again after leaving and returning', () => {
    const g = startAwayFromElder();
    expect(moveUnitTo(g, g.avatars[1], x, y, 'surface')).toBe(true);
    const duplicate = structuredClone(g);
    const openedVisits = new Set<string>();
    expect(takeAvatarQuestNpcEntry(g, openedVisits)).toBe('granary');
    expect(takeAvatarQuestNpcEntry(duplicate, openedVisits)).toBeNull();

    expect(moveUnitTo(g, g.avatars[1], x, y - 1, 'surface')).toBe(true);
    expect(moveUnitTo(g, g.avatars[1], x, y, 'surface')).toBe(true);
    expect(takeAvatarQuestNpcEntry(g, openedVisits)).toBe('granary');
  });

  it('restores the queued opening dialogue and leaves a consumed visit settled', () => {
    const g = start();
    g._adventure!.avatarQuestNpcArrival = { id: 'opening-visit', avatarId: g.avatars[1].id, x, y };
    const resumed = resume(g);
    expect(resumed._adventure?.avatarQuestNpcArrival?.id).toBe('opening-visit');
    expect(takeAvatarQuestNpcEntry(resumed)).toBe('granary');
    expect(takeAvatarQuestNpcEntry(resume(resumed))).toBeNull();
  });

  it('restores a matching old arrival marker without a visit ID and drops a stale location', () => {
    const g = startAwayFromElder();
    expect(moveUnitTo(g, g.avatars[1], x, y, 'surface')).toBe(true);
    const arrival = g._adventure!.avatarQuestNpcArrival!;
    Reflect.deleteProperty(arrival, 'id');
    const resumed = resume(g);
    expect(resumed._adventure?.avatarQuestNpcArrival?.id).toEqual(expect.any(String));
    expect(takeAvatarQuestNpcEntry(resumed)).toBe('granary');

    arrival.y -= 1;
    expect(resume(g)._adventure?.avatarQuestNpcArrival).toBeUndefined();
  });

  it('keeps the return visit pending until a ready quest can be turned in safely', async () => {
    const g = startAwayFromElder();
    const progress = g._adventure!.avatarQuest!;
    expect(acceptAvatarQuestRatQuest(progress, 'granary')).toBe(true);
    recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_ENCOUNTER_ID, 1);
    visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);

    g.board[y][x].units.push({
      id: 'enemy-rat', kind: 'Token', name: 'Granary Rats', element: 'Earth', player: 2,
      x, y, region: 'underground', tapped: false, power: 1, carrying: [],
    });
    expect(moveUnitTo(g, g.avatars[1], x, y, 'surface')).toBe(true);
    const resumed = resume(g);
    expect(takeAvatarQuestNpcEntry(resumed)).toBeNull();

    resumed.board[y][x].units = resumed.board[y][x].units.filter(unit => unit.id !== 'enemy-rat');
    expect(takeAvatarQuestNpcEntry(resumed)).toBe('granary');
    const completed = await withModalQueueForTest(request => {
      if (request.kind !== 'confirm') throw new Error('Expected an Elder quest dialogue.');
      expect(request.confirmLabel).toBe('Complete Quest');
      request.resolve(true);
    }, () => talkToAvatarQuestRatContact(resumed, 'granary'));
    expect(completed).toBe(true);
    expect(resumed._adventure?.avatarQuest?.completedRatQuests).toContain('granary');
    expect(takeAvatarQuestNpcEntry(resumed)).toBeNull();
  });

  it.each(['surface', 'underwater', 'underground', 'void'] as const)(
    'waits to talk to the Elder when a hostile occupies the tile in %s', async region => {
      const g = startAwayFromElder();
      g.board[y][x].units.push({
        id: 'enemy-rat', kind: 'Token', name: 'Granary Rats', element: 'Earth', player: 2,
        x, y, region, tapped: false, power: 1, carrying: [],
      });
      expect(moveUnitTo(g, g.avatars[1], x, y, 'surface')).toBe(true);
      expect(hasQueuedAvatarQuestNpcEntry(g)).toBe(false);
      const prompt = vi.fn();
      expect(await withModalQueueForTest(prompt, () => talkToAvatarQuestRatContact(g, 'granary'))).toBe(false);
      expect(prompt).not.toHaveBeenCalled();
    },
  );

  it('checks for an unspawned hostile in a different region', () => {
    const g = startAwayFromElder();
    const enemy = cards.get('Granary Rats')!;
    g._adventure!.scenario!.tiles[`${x},${y}`].cards.push({
      id: 'buried-rat', name: enemy.name, card: enemy, kind: 'Unit',
      region: 'underground', faceDown: true, alignment: 'hostile',
    });
    expect(moveUnitTo(g, g.avatars[1], x, y, 'surface')).toBe(true);
    expect(takeAvatarQuestNpcEntry(g)).toBeNull();
  });
});
