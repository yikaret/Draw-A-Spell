import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  damageUnit,
  fetchLocalPool,
  learnAdventureCardAtAvatarTile,
  resolveMoveAndAttack,
  startAvatarQuest,
  takeAvatarQuestCombatIntro,
  takeAvatarQuestNpcEntry,
  talkToAuthoredQuestContact,
  withModalQueueForTest,
  type Card,
  type Game,
} from '../App';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_RAT_ARC,
  AVATAR_QUEST_RAT_QUESTS,
  acceptAvatarQuest,
  completeAvatarQuest,
  recordAvatarQuestAvatarDefeat,
  recordAvatarQuestMinionDefeat,
  visitAvatarQuestTile,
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

function finishRatQuests(game: Game, ids: readonly AvatarQuestRatQuestId[]) {
  const progress = game._adventure!.avatarQuest!;
  visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
  for (const id of ids) {
    const { encounterId } = AVATAR_QUEST_RAT_QUESTS[id];
    expect(acceptAvatarQuest(progress, id)).toBe(true);
    expect(id === 'interrogator'
      ? recordAvatarQuestAvatarDefeat(progress, encounterId, 20)
      : recordAvatarQuestMinionDefeat(progress, encounterId, 1)).toBe(true);
    expect(completeAvatarQuest(progress, id)).toBe(true);
  }
}

async function walk(game: Game, ...tiles: [number, number][]) {
  for (const [x, y] of tiles) {
    const avatar = game.avatars[1];
    await resolveMoveAndAttack(game, 1, avatar.id, { x, y, region: 'surface' }, { skipAttack: true });
    expect(avatar).toMatchObject({ x, y });
  }
}

function talk(game: Game, stepId: string) {
  return withModalQueueForTest(request => {
    if (request.kind !== 'confirm') throw new Error('Expected quest dialogue.');
    request.resolve(true);
  }, () => talkToAuthoredQuestContact(game, stepId));
}

describe('rediscovered Avatar’s Quest encounters', () => {
  it('offers the surface cache only after Granary Rats and uses the ordinary loot action', async () => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    await walk(game, [0, 8]);
    expect(game.board[8][0].site?.name).toBe('Spring River');
    expect(takeAvatarQuestNpcEntry(game)).toBeNull();
    expect(await talk(game, 'river-road-cache')).toBe(false);

    finishRatQuests(game, ['granary']);
    await walk(game, [0, 9], [0, 8]);
    expect(takeAvatarQuestNpcEntry(game)).toEqual({ authoredId: 'river-road-cache' });
    expect(await talk(game, 'river-road-cache')).toBe(true);
    await walk(game, [1, 8], [2, 8], [3, 8]);
    expect(game.board[8][3].site?.name).toBe('Arid Desert');
    expect(await learnAdventureCardAtAvatarTile(game, 1)).toBe(true);
    expect(game.handSpells[1].filter(card => card.name === 'Wicker Manikin')).toHaveLength(1);
    expect(await learnAdventureCardAtAvatarTile(game, 1)).toBe(false);

    await walk(game, [2, 8], [1, 8], [0, 8]);
    expect(takeAvatarQuestNpcEntry(game)).toEqual({ authoredId: 'river-road-cache' });
    const progress = game._adventure!.avatarQuest!;
    const beforeTurnIn = progress.essence;
    expect(await talk(game, 'river-road-cache')).toBe(true);
    expect(progress.essence).toBe(beforeTurnIn + 2);
    expect(await talk(game, 'river-road-cache')).toBe(false);
  });

  it('rewards Divine Healing after the Open Grave encounter and then offers the manuscript', async () => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    await walk(game, [0, 8], [0, 7], [0, 6], [0, 5], [0, 4], [0, 3], [0, 2], [1, 2], [2, 2]);
    expect(game.board[2][2].site?.name).toBe('Holy Ground');
    expect(await talk(game, 'open-grave-watch')).toBe(false);

    finishRatQuests(game, AVATAR_QUEST_RAT_ARC);
    expect(await talk(game, 'missing-manuscript')).toBe(false);
    expect(await talk(game, 'open-grave-watch')).toBe(true);
    expect(game._adventure?.scenario?.tiles['0,5'].cards).toContainEqual(expect.objectContaining({ name: 'Skeleton', alignment: 'hostile' }));
    await walk(game, [1, 2], [0, 2], [0, 3], [0, 4], [0, 5]);
    expect(game.board[5][0].site?.name).toBe('Open Grave');
    expect(takeAvatarQuestCombatIntro(game)).toMatchObject({ enemyName: 'Skeleton' });
    const skeleton = game.board[5][0].units.find(unit => unit.kind === 'Token' && unit.name === 'Skeleton');
    expect(skeleton).toBeDefined();
    damageUnit(game, game.avatars[1], game.avatars[1].life, { sourceUnit: skeleton });
    expect(game.avatars[1]).toMatchObject({ x: 0, y: 9, life: 5 });
    await walk(game, [0, 8], [0, 7], [0, 6], [0, 5]);
    damageUnit(game, skeleton!, 1, { sourceUnit: game.avatars[1] });

    await walk(game, [0, 4], [0, 3], [0, 2], [1, 2], [2, 2]);
    expect(await talk(game, 'open-grave-watch')).toBe(true);
    expect(game.handSpells[1].filter(card => card.name === 'Divine Healing')).toHaveLength(1);
    expect(await talk(game, 'missing-manuscript')).toBe(true);
    await walk(game, [1, 2], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [1, 6]);
    expect(game.board[6][1].site?.name).toBe('Lone Tower');
    expect(await learnAdventureCardAtAvatarTile(game, 1)).toBe(true);
    await walk(game, [0, 6], [0, 5], [0, 4], [0, 3], [0, 2], [1, 2], [2, 2]);

    const progress = game._adventure!.avatarQuest!;
    const beforeTurnIn = progress.essence;
    expect(await talk(game, 'missing-manuscript')).toBe(true);
    expect(progress.essence).toBe(beforeTurnIn + 3);
    expect(game.handSpells[1].filter(card => card.name === 'Pnakotic Manuscript')).toHaveLength(1);
    expect(await talk(game, 'missing-manuscript')).toBe(false);
  });
});
