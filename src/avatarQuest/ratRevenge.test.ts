import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  avatarQuestCombatActive,
  beginTurnForTest,
  damageUnit,
  endTurnForTest,
  fetchLocalPool,
  resolveMoveAndAttack,
  startAvatarQuest,
  takeAvatarQuestCombatIntro,
  talkToAvatarQuestRatContact,
  withModalQueueForTest,
  type Card,
  type Game,
} from '../App';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_RAT_GOALS,
  AVATAR_QUEST_RAT_QUESTS,
  acceptAvatarQuestRatQuest,
  completeAvatarQuestRatQuest,
  getAvatarQuestRatQuestStatus,
  loadAvatarQuestCheckpoint,
  recordAvatarQuestMinionDefeat,
  saveAvatarQuestCheckpoint,
  visitAvatarQuestTile,
} from './progress';

let openingCards: Card[];
const ratNames = AVATAR_QUEST_RAT_GOALS.map(id => AVATAR_QUEST_RAT_QUESTS[id].enemyName);

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    const cards = await fetchLocalPool();
    openingCards = ['Wild Boars', 'Overpower', 'Grain Sparrow', 'Bless'].map(name => cards.find(card => card.name === name)!);
  } finally {
    vi.unstubAllGlobals();
  }
});

function readyForPiper() {
  const game = startAvatarQuest(openingCards);
  const progress = game._adventure!.avatarQuest!;
  visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
  for (const id of AVATAR_QUEST_RAT_GOALS) {
    expect(acceptAvatarQuestRatQuest(progress, id)).toBe(true);
    expect(recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_QUESTS[id].encounterId, 1)).toBe(true);
    expect(completeAvatarQuestRatQuest(progress, id)).toBe(true);
  }
  return game;
}

function reload(game: Game): Game {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value); },
  };
  expect(saveAvatarQuestCheckpoint('rat-revenge', game, storage)).toBe(true);
  return loadAvatarQuestCheckpoint<Game>('rat-revenge', storage)!;
}

function speakToElder(game: Game) {
  return withModalQueueForTest(request => {
    if (request.kind !== 'confirm') throw new Error('Expected quest dialogue.');
    request.resolve(true);
  }, () => talkToAvatarQuestRatContact(game, 'piper'));
}

async function walk(game: Game, ...tiles: [number, number][]) {
  for (const [x, y] of tiles) {
    await resolveMoveAndAttack(game, 1, game.avatars[1].id, { x, y, region: 'surface' }, { skipAttack: true });
    expect(game.avatars[1]).toMatchObject({ x, y });
  }
}

describe('The Rat King’s revenge', () => {
  it('records the Piper defeat day, waits until his report, and hands the first move to the player', async () => {
    let game = readyForPiper();
    expect(await speakToElder(game)).toBe(true);
    await walk(game, [1, 9], [1, 8], [2, 8], [3, 8], [4, 8], [4, 9]);
    expect(takeAvatarQuestCombatIntro(game)?.enemyName).toBe('Pied Piper of Hameln');
    const piper = game.board[9][4].units.find(unit => unit.name === 'Pied Piper of Hameln')!;
    const piperDefeatedDay = game._adventure!.campaign!.day;
    damageUnit(game, piper, 2, { sourceUnit: game.avatars[1] });
    expect(game._adventure!.avatarQuestRatRevenge?.piperDefeatedDay).toBe(piperDefeatedDay);

    game = reload(game);
    await walk(game, [4, 8], [3, 8], [2, 8], [1, 8], [1, 9], [0, 9]);
    const progress = game._adventure!.avatarQuest!;
    expect(game._adventure!.avatarQuestRatRevenge).toEqual({ piperDefeatedDay });
    expect(getAvatarQuestRatQuestStatus(progress, 'ratKing')).toBe('locked');
    expect(await speakToElder(game)).toBe(true);
    expect(getAvatarQuestRatQuestStatus(progress, 'ratKing')).toBe('offered');

    for (const tile of ['0,8', '0,7']) {
      const routeTile = game._adventure!.scenario!.tiles[tile];
      routeTile.revealed = true;
      routeTile.fog = false;
    }
    const avatar = game.avatars[1];
    await resolveMoveAndAttack(game, 1, avatar.id, { x: 0, y: 7, region: 'surface' }, { skipAttack: true });
    expect(avatar).toMatchObject({ x: 0, y: 8 });
    expect(avatarQuestCombatActive(game)).toBe(true);
    expect(getAvatarQuestRatQuestStatus(progress, 'ratKing')).toBe('active');
    expect(takeAvatarQuestCombatIntro(game)).toMatchObject({ enemyName: 'Rat King', x: 0, y: 8 });
    expect(game.turn).toBe(1);
    expect(game.avatars[1]).toMatchObject({ life: 20, tapped: false });
    const enemies = game.board[8][0].units.filter(unit => unit.player === 2);
    expect(enemies.map(unit => unit.name)).toEqual(['Rat King']);

    await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve(request.options.find(option => /Rat King/.test(option.label))?.value ?? null);
      else if (request.kind === 'confirm') request.resolve(true);
      else throw new Error('Expected a Rat King attack prompt.');
    }, () => resolveMoveAndAttack(game, 1, game.avatars[1].id, { x: 0, y: 8, region: 'surface' }));
    expect(enemies[0]).toMatchObject({ damage: 1 });
    expect(game.avatars[1]).toMatchObject({ life: 17, tapped: true });
  });

  it('rebuilds tension in old saves and summons exactly four reinforcements per enemy turn until defeat', async () => {
    let game = readyForPiper();
    const legacyProgress = game._adventure!.avatarQuest!;
    expect(acceptAvatarQuestRatQuest(legacyProgress, 'piper')).toBe(true);
    expect(recordAvatarQuestMinionDefeat(legacyProgress, AVATAR_QUEST_RAT_QUESTS.piper.encounterId, 2)).toBe(true);
    expect(completeAvatarQuestRatQuest(legacyProgress, 'piper')).toBe(true);
    expect(game._adventure!.avatarQuestRatRevenge).toBeUndefined();
    await walk(game, [0, 8], [0, 7]);
    expect(avatarQuestCombatActive(game)).toBe(false);
    expect(getAvatarQuestRatQuestStatus(legacyProgress, 'ratKing')).toBe('offered');
    game = reload(game);
    await walk(game, [0, 6]);
    expect(takeAvatarQuestCombatIntro(game)).toMatchObject({ enemyName: 'Rat King', x: 0, y: 6 });

    const reinforcements = () => game.board[6][0].units.filter(unit =>
      unit.player === 2 && ratNames.some(name => name === unit.name));
    expect(reinforcements()).toHaveLength(0);
    endTurnForTest(game);
    expect(game.turn).toBe(2);
    expect(reinforcements().map(unit => unit.name)).toEqual(ratNames);
    expect(reinforcements().every(unit => unit.kind === 'Token' && unit.summonedThisTurn)).toBe(true);

    game = reload(game);
    beginTurnForTest(game);
    expect(reinforcements()).toHaveLength(4);
    endTurnForTest(game);
    expect(game.turn).toBe(1);
    expect(reinforcements()).toHaveLength(4);
    endTurnForTest(game);
    expect(reinforcements().map(unit => unit.name)).toEqual([...ratNames, ...ratNames]);
    expect(new Set(reinforcements().map(unit => unit.id)).size).toBe(8);

    endTurnForTest(game);
    const king = game.board[6][0].units.find(unit => unit.name === 'Rat King')!;
    const progress = game._adventure!.avatarQuest!;
    const essence = progress.essence;
    damageUnit(game, king, 3, { sourceUnit: game.avatars[1] });
    expect(progress.essence).toBe(essence + 3);
    expect(getAvatarQuestRatQuestStatus(progress, 'ratKing')).toBe('ready');
    expect(reinforcements()).toHaveLength(0);
    endTurnForTest(game);
    expect(reinforcements()).toHaveLength(0);
  });
});
