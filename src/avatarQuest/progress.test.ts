import { describe, expect, it } from 'vitest';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_RAT_ENCOUNTER_ID,
  AVATAR_QUEST_RAT_QUESTS,
  AVATAR_QUEST_RATS_TILE,
  AVATAR_QUEST_START,
  acceptAvatarQuestRatQuest,
  completeAvatarQuestRatObjective,
  completeAvatarQuestRatQuest,
  createAvatarQuestProgress,
  getAvatarQuestLevel,
  getNextAvatarQuestLevelThreshold,
  getAvatarQuestRatQuestStatus,
  hasAvatarQuestEncounterDefeat,
  isAvatarQuestProgress,
  loadAvatarQuestCheckpoint,
  migrateAvatarQuestProgress,
  recordAvatarQuestAvatarDefeat,
  recordAvatarQuestMinionDefeat,
  saveAvatarQuestCheckpoint,
  visitAvatarQuestTile,
} from './progress';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe('Avatar’s Quest progress', () => {
  it('reaches Level 2 by following the opening and paying each reward once', () => {
    const progress = createAvatarQuestProgress();
    expect(visitAvatarQuestTile(progress, AVATAR_QUEST_START.x, AVATAR_QUEST_START.y)).toBe(false);
    expect(getAvatarQuestLevel(progress.essence)).toBe(1);
    expect(getAvatarQuestRatQuestStatus(progress, 'granary')).toBe('offered');
    expect(acceptAvatarQuestRatQuest(progress, 'granary')).toBe(true);

    expect(visitAvatarQuestTile(progress, AVATAR_QUEST_RATS_TILE.x, AVATAR_QUEST_RATS_TILE.y)).toBe(true);
    expect(visitAvatarQuestTile(progress, AVATAR_QUEST_RATS_TILE.x, AVATAR_QUEST_RATS_TILE.y)).toBe(false);
    expect(recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_ENCOUNTER_ID, 1)).toBe(true);
    expect(recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_ENCOUNTER_ID, 1)).toBe(false);
    expect(completeAvatarQuestRatObjective(progress)).toBe(false);

    expect(visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y)).toBe(true);
    expect(progress.essence).toBe(3);
    expect(completeAvatarQuestRatObjective(progress)).toBe(true);
    expect(completeAvatarQuestRatObjective(progress)).toBe(false);
    expect(progress).toMatchObject({ essence: 5, ratObjectiveCompleted: true });
    expect(getAvatarQuestLevel(progress.essence)).toBe(2);
  });

  it('tracks the remaining milestones through Level 5', () => {
    for (const [essence, level, next] of [[14, 2, 15], [15, 3, 30], [30, 4, 50], [49, 4, 50], [50, 5, undefined]] as const) {
      expect(getAvatarQuestLevel(essence)).toBe(level);
      expect(getNextAvatarQuestLevelThreshold(essence)).toBe(next);
    }
  });

  it('uses the mana value supplied for named minions and one for standalone tokens', () => {
    const progress = createAvatarQuestProgress();
    expect(recordAvatarQuestMinionDefeat(progress, 'apprentice-token', 3)).toBe(true);
    expect(recordAvatarQuestMinionDefeat(progress, 'foot-soldier-token', null)).toBe(true);
    expect(recordAvatarQuestMinionDefeat(progress, 'free-minion', 0)).toBe(true);
    expect(progress.essence).toBe(4);
    expect(progress.defeatedMinionIds).toContain('free-minion');
  });

  it('offers the Piper only after all four different rat quests have been turned in', () => {
    const progress = createAvatarQuestProgress();
    expect(acceptAvatarQuestRatQuest(progress, 'plague')).toBe(false);
    expect(acceptAvatarQuestRatQuest(progress, 'piper')).toBe(false);

    expect(acceptAvatarQuestRatQuest(progress, 'granary')).toBe(true);
    recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_ENCOUNTER_ID, 1);
    visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
    expect(completeAvatarQuestRatQuest(progress, 'granary')).toBe(true);

    for (const id of ['plague', 'cemetery', 'sewer'] as const) {
      expect(getAvatarQuestRatQuestStatus(progress, id)).toBe('offered');
      expect(acceptAvatarQuestRatQuest(progress, id)).toBe(true);
      expect(getAvatarQuestRatQuestStatus(progress, id)).toBe('active');
      expect(completeAvatarQuestRatQuest(progress, id)).toBe(false);
      const encounterId = AVATAR_QUEST_RAT_QUESTS[id].encounterId;
      expect(recordAvatarQuestMinionDefeat(progress, encounterId, 1)).toBe(true);
      expect(recordAvatarQuestMinionDefeat(progress, encounterId, 1)).toBe(false);
      expect(getAvatarQuestRatQuestStatus(progress, id)).toBe('ready');
      expect(acceptAvatarQuestRatQuest(progress, 'piper')).toBe(false);
      expect(completeAvatarQuestRatQuest(progress, id)).toBe(true);
    }

    expect(acceptAvatarQuestRatQuest(progress, 'piper')).toBe(true);
    expect(completeAvatarQuestRatQuest(progress, 'piper')).toBe(false);
    recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_QUESTS.piper.encounterId, 2);
    expect(completeAvatarQuestRatQuest(progress, 'piper')).toBe(true);
    expect(completeAvatarQuestRatQuest(progress, 'piper')).toBe(false);
    expect(getAvatarQuestRatQuestStatus(progress, 'piper')).toBe('complete');
  });

  it('requires the Rat King and Interrogator turn-ins in order', () => {
    const progress = createAvatarQuestProgress();
    for (const id of ['granary', 'cemetery', 'sewer', 'plague', 'piper'] as const) {
      expect(acceptAvatarQuestRatQuest(progress, id)).toBe(true);
      recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_QUESTS[id].encounterId, 1);
      if (id === 'granary') visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
      expect(acceptAvatarQuestRatQuest(progress, 'ratKing')).toBe(false);
      expect(completeAvatarQuestRatQuest(progress, id)).toBe(true);
    }

    expect(migrateAvatarQuestProgress(progress)).toBe(progress);
    expect(acceptAvatarQuestRatQuest(progress, 'ratKing')).toBe(true);
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('locked');
    recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_QUESTS.ratKing.encounterId, 3);
    expect(acceptAvatarQuestRatQuest(progress, 'interrogator')).toBe(false);
    expect(completeAvatarQuestRatQuest(progress, 'ratKing')).toBe(true);
    expect(acceptAvatarQuestRatQuest(progress, 'interrogator')).toBe(true);

    const encounterId = AVATAR_QUEST_RAT_QUESTS.interrogator.encounterId;
    const beforeDefeat = progress.essence;
    expect(recordAvatarQuestAvatarDefeat(progress, encounterId, 21)).toBe(true);
    expect(progress.essence).toBe(beforeDefeat + 21);
    expect(progress.defeatedAvatarIds).toEqual([encounterId]);
    expect(hasAvatarQuestEncounterDefeat(progress, encounterId)).toBe(true);
    expect(recordAvatarQuestAvatarDefeat(progress, encounterId, 21)).toBe(false);
    expect(recordAvatarQuestMinionDefeat(progress, encounterId, 21)).toBe(false);
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('ready');
    expect(completeAvatarQuestRatQuest(progress, 'interrogator')).toBe(true);
    expect(getAvatarQuestRatQuestStatus(progress, 'interrogator')).toBe('complete');

    const storage = memoryStorage();
    expect(saveAvatarQuestCheckpoint(null, progress, storage)).toBe(true);
    const resumed = loadAvatarQuestCheckpoint(null, storage, isAvatarQuestProgress)!;
    expect(getAvatarQuestRatQuestStatus(resumed, 'interrogator')).toBe('complete');
    expect(recordAvatarQuestAvatarDefeat(resumed, encounterId, 21)).toBe(false);
    expect(completeAvatarQuestRatQuest(resumed, 'interrogator')).toBe(false);
  });
});

describe('Avatar’s Quest checkpoints', () => {
  it('resumes the exact hand, quest and board state per profile, preserving shared board objects', () => {
    const storage = memoryStorage();
    const avatar = { id: 'sorcerer', life: 18 };
    const progress = createAvatarQuestProgress();
    acceptAvatarQuestRatQuest(progress, 'granary');
    recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_ENCOUNTER_ID, 1);
    visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
    completeAvatarQuestRatObjective(progress);
    const checkpoint = {
      avatar,
      activeTile: { avatar, controller: 1 },
      atlas: ['Spring River'],
      progress,
      unitsBySite: new Map([['0,9', new Set([avatar])]]),
    };
    expect(saveAvatarQuestCheckpoint('player-one', checkpoint, storage)).toBe(true);
    expect(saveAvatarQuestCheckpoint(null, { guest: true }, storage)).toBe(true);
    expect(loadAvatarQuestCheckpoint('player-two', storage)).toBeNull();
    expect(loadAvatarQuestCheckpoint(null, storage)).toEqual({ guest: true });

    const loaded = loadAvatarQuestCheckpoint<typeof checkpoint>('player-one', storage);
    expect(loaded).toEqual(checkpoint);
    expect(loaded?.activeTile.avatar).toBe(loaded?.avatar);
    expect(loaded?.unitsBySite.get('0,9')?.has(loaded.avatar)).toBe(true);
    expect(completeAvatarQuestRatObjective(loaded!.progress)).toBe(false);
  });

  it('preserves previous Granary credit, rewards, and partial progress in v1 saves', () => {
    const legacy = {
      essence: 5,
      visitedTiles: ['starter-realm:0,9', 'starter-realm:1,9', 'starter-realm:1,8'],
      defeatedMinionIds: [AVATAR_QUEST_RAT_ENCOUNTER_ID],
      ratObjectiveCompleted: true,
    };
    const storage = memoryStorage();
    expect(saveAvatarQuestCheckpoint(null, legacy, storage)).toBe(true);
    const completed = migrateAvatarQuestProgress(loadAvatarQuestCheckpoint(null, storage))!;
    expect(isAvatarQuestProgress(completed)).toBe(true);
    expect(getAvatarQuestRatQuestStatus(completed, 'granary')).toBe('complete');
    expect(getAvatarQuestRatQuestStatus(completed, 'sewer')).toBe('offered');
    expect(getAvatarQuestRatQuestStatus(completed, 'piper')).toBe('locked');
    expect(completeAvatarQuestRatObjective(completed)).toBe(false);
    expect(completed.essence).toBe(5);

    const partial = migrateAvatarQuestProgress({ ...legacy, essence: 3, ratObjectiveCompleted: false })!;
    expect(getAvatarQuestRatQuestStatus(partial, 'granary')).toBe('ready');
    expect(completeAvatarQuestRatObjective(partial)).toBe(true);
    expect(partial.essence).toBe(5);
  });

  it('rejects invalid progress and handles unreadable or corrupt checkpoints', () => {
    const storage = memoryStorage();
    expect(saveAvatarQuestCheckpoint(null, { essence: -1 }, storage)).toBe(true);
    expect(loadAvatarQuestCheckpoint(null, storage, isAvatarQuestProgress)).toBeNull();
    const key = [...storage.data.keys()][0];
    storage.setItem(key, '{"version":1,"root":{"ref":42},"nodes":[]}');
    expect(loadAvatarQuestCheckpoint(null, storage)).toBeNull();
    storage.setItem(key, '{broken');
    expect(loadAvatarQuestCheckpoint(null, storage)).toBeNull();
    const denied = {
      getItem() { throw new Error('disabled'); },
      setItem() { throw new Error('disabled'); },
    };
    expect(loadAvatarQuestCheckpoint(null, denied)).toBeNull();
    expect(saveAvatarQuestCheckpoint(null, createAvatarQuestProgress(), denied)).toBe(false);
  });
});
