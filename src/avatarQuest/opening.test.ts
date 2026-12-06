import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  claimAdventureSite,
  damageUnit,
  endTurnForTest,
  fetchLocalPool,
  resolveMoveAndAttack,
  startAvatarQuest,
  summarizeAvatarQuestSave,
  takeAvatarQuestCombatIntro,
  talkToAvatarQuestRatContact,
  withModalQueueForTest,
  type Card,
  type Game,
} from '../App';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_RATS_TILE,
  AVATAR_QUEST_START,
  getAvatarQuestLevel,
  getAvatarQuestRatQuestStatus,
  loadAvatarQuestCheckpoint,
  saveAvatarQuestCheckpoint,
  type AvatarQuestRatQuestId,
} from './progress';

const cards = new Map<string, Card>();
const handNames = ['Wild Boars', 'Overpower', 'Grain Sparrow', 'Bless'];

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    for (const card of await fetchLocalPool()) cards.set(card.name, card);
  } finally {
    vi.unstubAllGlobals();
  }
});

function start() {
  return startAvatarQuest(handNames.map(name => cards.get(name)!));
}

function nextTurn(game: Game) {
  endTurnForTest(game);
  endTurnForTest(game);
  expect(game.turn).toBe(1);
}

function move(game: Game, to: { x: number; y: number }) {
  return withModalQueueForTest(request => {
    if (request.kind === 'confirm' && request.title.endsWith('Confirm Attack')) {
      request.resolve(true);
      return;
    }
    if (request.kind !== 'single') throw new Error('Expected a choice of attack target.');
    request.resolve(request.options.find(option => /Rat|Pied Piper/.test(option.label))?.value ?? null);
  }, () => resolveMoveAndAttack(game, 1, game.avatars[1].id, { ...to, region: 'surface' }));
}

const tile = (x: number, y: number) => ({ x, y });

function findEnemy(game: Game, name: string) {
  return game.board.flatMap(row => row.flatMap(cell => cell.units))
    .find(unit => unit.player === 2 && unit.name === name);
}

function acknowledgeEncounter(game: Game, name: string) {
  expect(takeAvatarQuestCombatIntro(game)).toMatchObject({ enemyName: name });
}

async function defeatEnemy(game: Game, name: string, strikes = 1) {
  expect(findEnemy(game, name)).toBeDefined();
  for (let i = 0; i < strikes; i++) {
    if (game.avatars[1].tapped) nextTurn(game);
    const { x, y } = game.avatars[1];
    await move(game, { x, y });
  }
  expect(findEnemy(game, name)).toBeUndefined();
}

async function walk(game: Game, ...tiles: { x: number; y: number }[]) {
  for (const destination of tiles) {
    if (game.avatars[1].tapped) nextTurn(game);
    await move(game, destination);
    expect(game.avatars[1]).toMatchObject(destination);
  }
}

function speak(game: Game, id: AvatarQuestRatQuestId, confirm = true) {
  return withModalQueueForTest(request => {
    if (request.kind !== 'confirm') throw new Error('Expected quest dialogue.');
    request.resolve(confirm);
  }, () => talkToAvatarQuestRatContact(game, id));
}

function claimVillage(game: Game) {
  return withModalQueueForTest(request => {
    if (request.kind !== 'confirm') throw new Error('Expected Humble Village’s Genesis prompt.');
    request.resolve(false);
  }, () => claimAdventureSite(game, 1));
}

async function finishGranary(game: Game) {
  expect(await speak(game, 'granary')).toBe(true);
  await walk(game, AVATAR_QUEST_RATS_TILE);
  acknowledgeEncounter(game, 'Granary Rats');
  await defeatEnemy(game, 'Granary Rats');
  await walk(game, AVATAR_QUEST_BEACON, AVATAR_QUEST_RATS_TILE, AVATAR_QUEST_START);
  expect(await speak(game, 'granary')).toBe(true);
}

describe('Humble Village opening', () => {
  it('plays the rat objective through ordinary movement, combat, turn-in, and a checkpoint reload', async () => {
    const game = start();
    expect([game.width, game.height]).toEqual([10, 10]);
    expect(game.avatars[1]).toMatchObject({ ...AVATAR_QUEST_START, name: 'Sorcerer' });
    expect(game.handSpells[1].map(card => card.name)).toEqual(handNames);
    expect(game.handAtlas[1]).toEqual([]);
    expect(await claimVillage(game)).toBe(true);
    expect(game.mana[1]).toBe(1);
    expect(await speak(game, 'granary', false)).toBe(false);
    expect(await speak(game, 'granary')).toBe(true);

    const unexpectedAttack = vi.fn(() => { throw new Error('Entering an encounter should never prompt for an attack.'); });
    await withModalQueueForTest(unexpectedAttack, () => resolveMoveAndAttack(
      game, 1, game.avatars[1].id, { ...AVATAR_QUEST_RATS_TILE, region: 'surface' }, { skipAttack: true },
    ));
    const progress = game._adventure!.avatarQuest!;
    expect(unexpectedAttack).not.toHaveBeenCalled();
    expect(game.turn).toBe(1);
    expect(game.avatars[1]).toMatchObject({ ...AVATAR_QUEST_RATS_TILE, life: 20, tapped: false });
    expect(findEnemy(game, 'Granary Rats')).toMatchObject({ damage: 0, tapped: false });
    expect(progress.essence).toBe(1);
    acknowledgeEncounter(game, 'Granary Rats');
    expect(takeAvatarQuestCombatIntro(game)).toBeNull();

    await defeatEnemy(game, 'Granary Rats');
    expect(game.avatars[1].life).toBe(19);
    expect(game.avatars[1].tapped).toBe(true);
    expect(progress.essence).toBe(2);
    expect(await speak(game, 'granary')).toBe(false);
    nextTurn(game);
    await move(game, AVATAR_QUEST_BEACON);
    nextTurn(game);
    await move(game, AVATAR_QUEST_RATS_TILE);
    nextTurn(game);
    await move(game, AVATAR_QUEST_START);

    expect(await speak(game, 'granary')).toBe(true);
    expect(progress.essence).toBe(5);
    expect(getAvatarQuestLevel(progress.essence)).toBe(2);
    expect(game.handAtlas[1].map(card => card.name)).toEqual(['Simple Village']);

    const stored = new Map<string, string>();
    const storage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); },
    };
    expect(saveAvatarQuestCheckpoint('sorcerer', game, storage)).toBe(true);
    const resumed = loadAvatarQuestCheckpoint<Game>('sorcerer', storage)!;
    expect(resumed.board[9][0].units).toContain(resumed.avatars[1]);
    expect(resumed.board[9][0].site?.controller).toBe(1);
    expect(resumed.board[9][1].units.some(unit => unit.name === 'Granary Rats')).toBe(false);
    expect(resumed._adventure?.avatarQuest?.ratObjectiveCompleted).toBe(true);
    expect(resumed._adventure?.avatarQuest?.essence).toBe(5);
    expect(summarizeAvatarQuestSave(resumed)).toEqual({
      level: 2, day: 5, essence: 5, location: 'Humble Village (Tile 91)',
    });
    expect(await speak(resumed, 'granary')).toBe(false);
    expect(loadAvatarQuestCheckpoint('other-sorcerer', storage)).toBeNull();
  });

  it('uses only the tile number for a fogged saved location and defaults older saves to Day 1', () => {
    const game = start();
    const adventure = game._adventure!;
    adventure.scenario!.tiles['0,9'].fog = true;
    delete adventure.campaign;
    expect(summarizeAvatarQuestSave(game)).toEqual({ level: 1, day: 1, essence: 0, location: 'Tile 91' });
  });

  it('offers the Piper only after four NPC reports and lets the Sorcerer finish his encounter', async () => {
    const game = start();
    const progress = game._adventure!.avatarQuest!;
    expect(getAvatarQuestRatQuestStatus(progress, 'sewer')).toBe('locked');
    expect(await speak(game, 'piper')).toBe(false);
    await finishGranary(game);
    expect(await speak(game, 'piper')).toBe(false);

    await walk(game, AVATAR_QUEST_RATS_TILE, AVATAR_QUEST_BEACON, tile(2, 8));
    expect(await claimAdventureSite(game, 1)).toBe(true);
    expect(game.mana[1]).toBe(1);
    await walk(game, AVATAR_QUEST_BEACON);
    expect(await speak(game, 'sewer')).toBe(true);
    expect(game.mana[1]).toBe(0);
    await walk(game, tile(2, 8));
    acknowledgeEncounter(game, 'Sewer Rats');
    await defeatEnemy(game, 'Sewer Rats');
    expect(game.mana[1]).toBe(1);
    await walk(game, AVATAR_QUEST_BEACON);
    expect(await speak(game, 'sewer')).toBe(true);

    await walk(game, tile(0, 8), tile(0, 7), tile(0, 6), tile(0, 5));
    expect(await speak(game, 'cemetery')).toBe(true);
    await walk(game, tile(1, 5));
    acknowledgeEncounter(game, 'Cemetery Rats');
    await defeatEnemy(game, 'Cemetery Rats');
    await walk(game, tile(0, 5));
    expect(await speak(game, 'cemetery')).toBe(true);

    await walk(game, tile(0, 6), tile(1, 6), tile(2, 6), tile(2, 7), tile(3, 7));
    expect(await speak(game, 'plague')).toBe(true);
    await walk(game, tile(4, 7));
    acknowledgeEncounter(game, 'Plague Rat');
    await defeatEnemy(game, 'Plague Rat');
    await walk(game, tile(3, 7));
    expect(getAvatarQuestRatQuestStatus(progress, 'plague')).toBe('ready');
    expect(getAvatarQuestRatQuestStatus(progress, 'piper')).toBe('locked');
    expect(await speak(game, 'plague')).toBe(true);
    expect(getAvatarQuestRatQuestStatus(progress, 'piper')).toBe('offered');
    expect(await speak(game, 'piper')).toBe(false);
    expect(game._adventure!.scenario!.tiles['4,9'].cards.some(card => card.name.includes('Pied Piper'))).toBe(false);

    await walk(game, tile(2, 7), tile(2, 8), AVATAR_QUEST_BEACON, AVATAR_QUEST_RATS_TILE, AVATAR_QUEST_START);
    expect(await speak(game, 'piper')).toBe(true);
    await walk(game, AVATAR_QUEST_RATS_TILE, AVATAR_QUEST_BEACON, tile(2, 8), tile(3, 8), tile(4, 8), tile(4, 9));
    acknowledgeEncounter(game, 'Pied Piper of Hameln');
    await defeatEnemy(game, 'Pied Piper of Hameln', 2);
    expect(getAvatarQuestRatQuestStatus(progress, 'piper')).toBe('ready');
    await walk(game, tile(4, 8), tile(3, 8), tile(2, 8), AVATAR_QUEST_BEACON, AVATAR_QUEST_RATS_TILE, AVATAR_QUEST_START);
    expect(await speak(game, 'piper')).toBe(true);
    expect(getAvatarQuestRatQuestStatus(progress, 'piper')).toBe('complete');
    expect(game.winner).toBeNull();
  });

  it('revives at Open Grave without losing hand inventory or granting another exploration reward', async () => {
    const game = start();
    expect(await claimVillage(game)).toBe(true);
    damageUnit(game, game.avatars[1], game.avatars[1].life);
    expect(game.avatars[1]).toMatchObject({ x: 0, y: 5, life: 5 });
    expect(game.handSpells[1].map(card => card.name)).toEqual(handNames);
    expect(game.board[9][0].site?.controller).toBeNull();
    expect(game._adventure?.avatarQuest?.essence).toBe(0);
    expect(game.winner).toBeNull();
  });
});
