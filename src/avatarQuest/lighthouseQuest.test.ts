import { readFileSync } from 'node:fs';
import { beforeAll, expect, it, vi } from 'vitest';
import {
  avatarQuestTileHasHostiles,
  damageUnit,
  fetchLocalPool,
  resolveMoveAndAttack,
  restoreAvatarQuestCheckpoint,
  startAvatarQuest,
  takeAvatarQuestCombatIntro,
  talkToAuthoredQuestContact,
  withModalQueueForTest,
  type Card,
  type Game,
} from '../App';
import { authoredQuestObjectiveTag } from './authoredQuest';
import { AVATAR_QUEST_LIGHTHOUSE_STEPS } from './lighthouseQuest';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_RAT_ARC,
  AVATAR_QUEST_RAT_QUESTS,
  acceptAvatarQuest,
  completeAvatarQuest,
  recordAvatarQuestAvatarDefeat,
  recordAvatarQuestMinionDefeat,
  saveAvatarQuestCheckpoint,
  visitAvatarQuestTile,
} from './progress';

const cards = new Map<string, Card>();
const startingHand = ['Wild Boars', 'Overpower', 'Grain Sparrow', 'Bless'];

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    for (const card of await fetchLocalPool()) cards.set(card.name, card);
  } finally {
    vi.unstubAllGlobals();
  }
});

async function walk(game: Game, ...tiles: [number, number][]) {
  for (const [x, y] of tiles) {
    const avatar = game.avatars[1];
    await resolveMoveAndAttack(game, 1, avatar.id, { x, y, region: 'surface' }, { skipAttack: true });
    expect(avatar).toMatchObject({ x, y });
  }
}

it('offers the anchored Pirate Ship after the rat chain and settles it without an ambush or repeat reward', async () => {
  const [quest] = AVATAR_QUEST_LIGHTHOUSE_STEPS;
  const [objective] = quest.objectives;
  const game = startAvatarQuest(startingHand.map(name => cards.get(name)!));
  await walk(game, [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8]);
  expect(await talkToAuthoredQuestContact(game, quest.id)).toBe(false);

  const progress = game._adventure!.avatarQuest!;
  visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
  for (const id of AVATAR_QUEST_RAT_ARC) {
    const { encounterId } = AVATAR_QUEST_RAT_QUESTS[id];
    expect(acceptAvatarQuest(progress, id)).toBe(true);
    if (id === 'interrogator') recordAvatarQuestAvatarDefeat(progress, encounterId, 21);
    else recordAvatarQuestMinionDefeat(progress, encounterId, 1);
    expect(completeAvatarQuest(progress, id)).toBe(true);
  }

  delete game._adventure!.authoredQuestProgress;
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
  };
  expect(saveAvatarQuestCheckpoint('pirate-legacy-test', game, storage)).toBe(true);
  const resumed = restoreAvatarQuestCheckpoint('pirate-legacy-test', storage)!;
  expect(resumed).not.toBeNull();
  expect(avatarQuestTileHasHostiles(resumed, objective.x, objective.y)).toBe(false);

  const talk = (label: string) => withModalQueueForTest(request => {
    expect(request).toMatchObject({ title: quest.title, confirmLabel: label });
    if (request.kind !== 'confirm') throw new Error('Expected dialogue from the Lighthouse Keeper.');
    request.resolve(true);
  }, () => talkToAuthoredQuestContact(resumed, quest.id));

  expect(await talk('Accept Quest')).toBe(true);
  await walk(resumed, [6, 8], [7, 8], [8, 8], [8, 9]);
  expect(takeAvatarQuestCombatIntro(resumed)).toBeNull();
  const avatar = resumed.avatars[1];
  const life = avatar.life;
  await resolveMoveAndAttack(resumed, 1, avatar.id, { x: objective.x, y: objective.y, region: 'surface' });
  expect(resumed.board[objective.y][objective.x].site).toMatchObject({ name: 'Floodplain', elements: ['Water'] });
  expect(takeAvatarQuestCombatIntro(resumed)).toMatchObject({
    enemyName: 'Pirate Ship', encounterId: authoredQuestObjectiveTag(quest.id, objective.id),
  });
  expect(avatar).toMatchObject({ x: objective.x, y: objective.y, life, tapped: false });
  const ship = resumed.board[objective.y][objective.x].units.find(unit => unit.name === 'Pirate Ship')!;
  expect(ship).toMatchObject({ player: 2, power: 5 });
  expect(ship.kind === 'Token' ? ship.damage : undefined).toBe(0);

  const beforeDefeat = resumed._adventure!.avatarQuest!.essence;
  damageUnit(resumed, ship, 5, { sourceUnit: avatar });
  expect(resumed._adventure!.avatarQuest!.essence).toBe(beforeDefeat + 4);
  await walk(resumed, [8, 9], [8, 8], [7, 8], [6, 8], [5, 8]);
  expect(await talk('Complete Quest')).toBe(true);
  expect(resumed.handSpells[1].filter(card => card.name === 'Fire Harpoons!')).toHaveLength(1);
  expect(await talkToAuthoredQuestContact(resumed, quest.id)).toBe(false);
});
