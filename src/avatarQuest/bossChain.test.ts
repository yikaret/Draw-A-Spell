import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  avatarQuestCombatActive,
  claimAdventureSite,
  claimAvatarQuestGrandmasterReward,
  damageUnit,
  endTurnForTest,
  fetchLocalPool,
  processAdventureScenarioEnemyTurn,
  resolveAvatarQuestInterrogatorPayment,
  resolveMoveAndAttack,
  restoreAvatarQuestCheckpoint,
  startAvatarQuest,
  takeAvatarQuestCombatIntro,
  takeAvatarQuestNpcEntry,
  talkToAvatarQuestContact,
  talkToAvatarQuestRatContact,
  threshold,
  transferAvatarQuestPersonalSpellbook,
  withCpuResolutionContext,
  withLiveGameProviderForTest,
  withModalQueueForTest,
  type Card,
  type Game,
} from '../App';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_RAT_GOALS,
  AVATAR_QUEST_RAT_QUESTS,
  AVATAR_QUEST_SIDE_QUESTS,
  acceptAvatarQuestRatQuest,
  completeAvatarQuestRatQuest,
  getAvatarQuestRatQuestStatus,
  getAvatarQuestStatus,
  loadAvatarQuestCheckpoint,
  recordAvatarQuestMinionDefeat,
  saveAvatarQuestCheckpoint,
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

function afterPiper() {
  const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
  const progress = game._adventure!.avatarQuest!;
  visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
  for (const id of [...AVATAR_QUEST_RAT_GOALS, 'piper'] as const) {
    const quest = AVATAR_QUEST_RAT_QUESTS[id];
    const enemy = cards.get(quest.enemyName);
    if (enemy?.kind !== 'Unit') throw new Error(`Missing fixture card: ${quest.enemyName}`);
    expect(acceptAvatarQuestRatQuest(progress, id)).toBe(true);
    expect(recordAvatarQuestMinionDefeat(progress, quest.encounterId, enemy.cost)).toBe(true);
    expect(completeAvatarQuestRatQuest(progress, id)).toBe(true);
  }
  return game;
}

async function walk(game: Game, ...tiles: [number, number][]) {
  for (const [x, y] of tiles) {
    await resolveMoveAndAttack(game, 1, game.avatars[1].id, { x, y, region: 'surface' }, { skipAttack: true });
    expect(game.avatars[1]).toMatchObject({ x, y });
  }
}

function speak(game: Game, id: AvatarQuestRatQuestId) {
  return withModalQueueForTest(request => {
    if (request.kind !== 'confirm') throw new Error('Expected quest dialogue.');
    request.resolve(true);
  }, () => talkToAvatarQuestRatContact(game, id));
}

describe('Rat King and the Interrogator', () => {
  it('settles the revenge encounter and the Interrogator before opening the Windmill quest', async () => {
    const game = afterPiper();
    const progress = game._adventure!.avatarQuest!;
    expect(getAvatarQuestRatQuestStatus(progress, 'ratKing')).toBe('offered');
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('locked');
    expect(getAvatarQuestStatus(progress, 'birdNuisance')).toBe('locked');
    await walk(game, [0, 8], [0, 7]);
    expect(takeAvatarQuestCombatIntro(game)).toBeNull();
    await walk(game, [0, 6]);
    expect(takeAvatarQuestCombatIntro(game)).toMatchObject({ enemyName: 'Rat King' });
    const king = game.board[6][0].units.find(unit => unit.player === 2 && unit.name === 'Rat King');
    expect(king).toMatchObject({ kind: 'Token', power: 3 });
    const beforeKing = progress.essence;
    damageUnit(game, king!, 3, { sourceUnit: game.avatars[1] });
    expect(progress.essence).toBe(beforeKing + 3);
    expect(getAvatarQuestRatQuestStatus(progress, 'ratKing')).toBe('ready');
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('locked');

    await walk(game, [0, 5]);
    expect(await speak(game, 'ratKing')).toBe(true);
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('offered');
    await walk(game, [0, 4], [0, 3], [0, 2]);
    expect(await speak(game, 'interrogator')).toBe(true);

    await walk(game, [0, 3]);
    expect(takeAvatarQuestCombatIntro(game)).toMatchObject({
      enemyName: 'Interrogator',
      avatarStats: { life: 20, maxLife: 20, power: 1 },
    });
    const boss = game.avatars[2];
    expect(boss).toMatchObject({ kind: 'Avatar', name: 'Interrogator', life: 20, power: 1 });
    expect(game.board[3][0].units).toContain(boss);
    const beforeBoss = progress.essence;
    await withModalQueueForTest(request => {
      if (request.kind !== 'alert' || request.title !== "Death's Door") throw new Error('Expected Death’s Door.');
      request.resolve();
    }, () => damageUnit(game, boss, 20, { sourceUnit: game.avatars[1] }));
    expect(boss).toMatchObject({ life: 0, deathsDoor: true });
    expect(progress.essence).toBe(beforeBoss);
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('active');
    damageUnit(game, boss, 1, { sourceUnit: game.avatars[1] });
    expect(progress.essence).toBe(beforeBoss);

    endTurnForTest(game);
    endTurnForTest(game);
    damageUnit(game, boss, 1, { sourceUnit: game.avatars[1] });
    expect(progress.essence).toBe(beforeBoss + 21);
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('ready');
    expect(game.winner).toBeNull();
    expect(game.board[3][0].units).not.toContain(boss);
    await walk(game, [0, 2]);
    expect(await speak(game, 'interrogator')).toBe(true);
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('complete');

    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => { memory.set(key, value); },
    };
    expect(saveAvatarQuestCheckpoint('rat-chain', game, storage)).toBe(true);
    const resumed = restoreAvatarQuestCheckpoint('rat-chain', storage)!;
    await walk(resumed, [0, 3]);
    expect(resumed.board[3][0].units.some(unit => unit.name === 'Interrogator')).toBe(false);
    const resumedProgress = resumed._adventure!.avatarQuest!;
    expect(getAvatarQuestRatQuestStatus(resumedProgress, 'interrogator')).toBe('complete');
    expect(getAvatarQuestStatus(resumedProgress, 'birdNuisance')).toBe('offered');

    // Simulate a campaign that already explored and claimed the Windmill before this quest was added.
    await walk(resumed, [0, 2], [0, 1], [1, 1], [2, 1]);
    expect(await claimAdventureSite(resumed, 1)).toBe(true);
    expect(resumed.board[1][2].site?.name).toBe('Windmill');
    expect(threshold(resumed, 1)).toMatchObject({ Air: 1, Earth: 1 });
    await walk(resumed, [1, 1]);
    expect(takeAvatarQuestNpcEntry(resumed)).toBe('birdNuisance');
    await withModalQueueForTest(request => {
      expect(request).toMatchObject({ title: 'Bird Nuisance', confirmLabel: 'Accept Quest' });
      if (request.kind !== 'confirm') throw new Error('Expected the Millkeeper’s quest offer.');
      request.resolve(true);
    }, () => talkToAvatarQuestContact(resumed, 'birdNuisance'));
    expect(getAvatarQuestStatus(resumedProgress, 'birdNuisance')).toBe('active');
    expect(threshold(resumed, 1).Air ?? 0).toBe(0);
    expect(resumedProgress.acceptedRatQuests).toHaveLength(7);
    expect(saveAvatarQuestCheckpoint('windmill', resumed, storage)).toBe(true);

    const windmill = restoreAvatarQuestCheckpoint('windmill', storage)!;
    const windmillProgress = windmill._adventure!.avatarQuest!;
    await walk(windmill, [2, 1]);
    const quest = AVATAR_QUEST_SIDE_QUESTS.birdNuisance;
    expect(takeAvatarQuestCombatIntro(windmill)).toMatchObject({ enemyName: quest.enemyName, encounterId: quest.encounterId });
    expect(avatarQuestCombatActive(windmill)).toBe(true);
    expect(windmill.avatars[1].tapped).toBe(false);
    const beforeRavens = windmillProgress.essence;
    const life = windmill.avatars[1].life;
    endTurnForTest(windmill);
    await withModalQueueForTest(request => {
      throw new Error(`Unexpected modal for the raven attack: ${request.title}`);
    }, () => withCpuResolutionContext(windmill, () => processAdventureScenarioEnemyTurn(windmill, 2)));
    expect(windmill.avatars[1].life).toBe(life - 1);
    expect(getAvatarQuestStatus(windmillProgress, 'birdNuisance'), windmill.log.slice(0, 10).join('\n')).toBe('ready');
    expect(windmillProgress.essence).toBe(beforeRavens + 1);
    expect(threshold(windmill, 1)).toMatchObject({ Air: 1, Earth: 1 });

    endTurnForTest(windmill);
    await walk(windmill, [1, 1]);
    expect(takeAvatarQuestNpcEntry(windmill)).toBe('birdNuisance');
    await withModalQueueForTest(request => {
      expect(request).toMatchObject({ title: 'Bird Nuisance', confirmLabel: 'Complete Quest' });
      if (request.kind !== 'confirm') throw new Error('Expected the Millkeeper’s turn-in.');
      request.resolve(true);
    }, () => talkToAvatarQuestContact(windmill, 'birdNuisance'));
    expect(windmillProgress.essence).toBe(beforeRavens + 1 + quest.rewardEssence);
    expect(saveAvatarQuestCheckpoint('windmill', windmill, storage)).toBe(true);
    const completed = restoreAvatarQuestCheckpoint('windmill', storage)!;
    expect(getAvatarQuestStatus(completed._adventure!.avatarQuest!, 'birdNuisance')).toBe('complete');
    await walk(completed, [2, 1]);
    expect(takeAvatarQuestCombatIntro(completed)).toBeNull();
  });

  it('keeps a retreat in combat, follows on the enemy turn, and resolves the committed strike choice', async () => {
    const game = afterPiper();
    const progress = game._adventure!.avatarQuest!;
    expect(acceptAvatarQuestRatQuest(progress, 'ratKing')).toBe(true);
    expect(recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_QUESTS.ratKing.encounterId, 3)).toBe(true);
    expect(completeAvatarQuestRatQuest(progress, 'ratKing')).toBe(true);
    await walk(game, [0, 8], [0, 7], [0, 6], [0, 5], [0, 4], [0, 3], [0, 2]);
    expect(await speak(game, 'interrogator')).toBe(true);
    const player = game.avatars[1];
    const originalLife = player.life;
    await walk(game, [0, 3]);
    expect(takeAvatarQuestCombatIntro(game)?.enemyName).toBe('Interrogator');
    expect(player).toMatchObject({ life: originalLife, tapped: false });
    expect(game.board[3][0].units.map(unit => unit.name)).not.toContain('Castle Servants');

    await walk(game, [0, 4]);
    expect(avatarQuestCombatActive(game)).toBe(true);
    expect(player.tapped).toBe(true);
    await resolveMoveAndAttack(game, 1, player.id, { x: 0, y: 5, region: 'surface' }, { skipAttack: true });
    expect(player.y).toBe(4);

    const cardsBefore = game.decks[2].spellbook.length;
    expect(cardsBefore).toBeGreaterThan(0);
    endTurnForTest(game);
    await withModalQueueForTest(request => {
      throw new Error(`Unexpected modal while applying the CPU action: ${request.title}`);
    }, () => withCpuResolutionContext(game, () => processAdventureScenarioEnemyTurn(game, 2)));
    expect(game.avatars[2]).toMatchObject({ x: 0, y: 4, tapped: true });
    expect(player.life).toBeLessThan(originalLife);
    expect(game.board[3][0].units).toContainEqual(expect.objectContaining({
      name: 'Castle Servants', player: 2, summonedThisTurn: true,
    }));
    expect(game.decks[2].spellbook).toHaveLength(cardsBefore);

    const ask = vi.fn();
    await withLiveGameProviderForTest(game, () => withModalQueueForTest(request => {
      expect(request).toMatchObject({ title: 'Interrogator', kind: 'confirm', pid: 1 });
      if (request.kind !== 'confirm') throw new Error('Expected a choice to pay 3 Life.');
      ask();
      request.resolve(false);
    }, async () => {
      await resolveAvatarQuestInterrogatorPayment(game);
      await resolveAvatarQuestInterrogatorPayment(game);
    }));
    expect(ask).toHaveBeenCalledOnce();
    expect(game.decks[2].spellbook).toHaveLength(cardsBefore - 1);
    expect(game.handSpells[2].slice(-1).map(card => card.name)).toEqual(['Snow Leopard']);

    damageUnit(game, player, player.life, { sourceUnit: game.avatars[2] });
    expect(player).toMatchObject({ x: 0, y: 5, life: 5 });
    expect(avatarQuestCombatActive(game)).toBe(false);
    endTurnForTest(game);
    await walk(game, [0, 4], [0, 5]);
    expect(avatarQuestCombatActive(game)).toBe(true);
    expect(player.tapped).toBe(true);
  });
});

describe('Level 5 Spellbook', () => {
  it('opens on a normal journey, guides the player to Axela, and saves the chosen spells', async () => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    const adventure = game._adventure!;
    const progress = adventure.avatarQuest!;
    progress.essence = 49;
    const spell = game.handSpells[1][0];
    const deposit = { action: 'deposit', cardId: spell.id } as const;
    const withdraw = { ...deposit, action: 'withdraw' } as const;
    const reward = {
      exceptionalDeckId: cards.get('Telekinesis')!.id,
      ordinaryDeckIds: [cards.get('Overpower')!.id, cards.get('Bless')!.id],
      ordinaryHandIds: [cards.get('Bless')!.id, cards.get('Wild Boars')!.id],
    };

    expect(transferAvatarQuestPersonalSpellbook(game, deposit)).toBe(false);
    await walk(game, [0, 8]);
    expect(progress.essence).toBe(50);
    expect(game.log.some(line => line.includes('Grandmaster Axela'))).toBe(true);
    expect(claimAvatarQuestGrandmasterReward(game, reward)).toBe(false);
    expect(transferAvatarQuestPersonalSpellbook(game, deposit)).toBe(true);
    expect(game.decks[1].spellbook).toEqual([spell]);
    expect(game.handSpells[1]).not.toContain(spell);

    await walk(game, [0, 7], [0, 6], [0, 5], [0, 4], [0, 3], [1, 3], [2, 3], [3, 3],
      [4, 3], [5, 3], [6, 3], [7, 3], [7, 2], [7, 1], [6, 1], [6, 0]);
    expect(takeAvatarQuestNpcEntry(game)).toBe('grandmaster');
    expect(claimAvatarQuestGrandmasterReward(game, reward)).toBe(true);
    expect(game.decks[1].spellbook.map(card => card.name)).toEqual([spell.name, 'Telekinesis', 'Overpower', 'Bless']);
    expect(game.handSpells[1].slice(-2).map(card => card.name)).toEqual(['Bless', 'Wild Boars']);

    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => { memory.set(key, value); },
    };
    expect(saveAvatarQuestCheckpoint('spellbook', game, storage)).toBe(true);
    const resumed = loadAvatarQuestCheckpoint<Game>('spellbook', storage)!;
    expect(resumed._adventure!.avatarQuest!.grandmasterRewardClaimed).toBe(true);
    expect(claimAvatarQuestGrandmasterReward(resumed, reward)).toBe(false);
    expect(transferAvatarQuestPersonalSpellbook(resumed, withdraw)).toBe(true);
    expect(resumed.handSpells[1]).toContainEqual(spell);
    expect(resumed.decks[1].spellbook.map(card => card.name)).toEqual(['Telekinesis', 'Overpower', 'Bless']);
  });

  it('recovers cards stored by the previous reward before Level 5', () => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    const site = { ...cards.get('Simple Village')!, id: 'previously-stored-site' };
    game._adventure!.townStorage = [site];
    expect(transferAvatarQuestPersonalSpellbook(game, { action: 'recover', cardId: site.id })).toBe(true);
    expect(game.handAtlas[1]).toContain(site);
    expect(game._adventure!.townStorage).toEqual([]);
  });
});
