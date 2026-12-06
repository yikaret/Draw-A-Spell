import { describe, expect, it } from 'vitest';
import {
  acceptAuthoredQuest,
  authoredQuestObjectiveTag,
  completeAuthoredQuest,
  createAuthoredQuestProgress,
  getAuthoredQuestContacts,
  getAuthoredQuestJournal,
  getAuthoredQuestStatus,
  getPendingAuthoredQuestObjectives,
  isAuthoredQuestObjectiveTag,
  isAuthoredQuestProgress,
  markAuthoredQuestObjective,
  markAuthoredQuestVisit,
} from './authoredQuest';
import type { QuestDraftStep, QuestProject } from './questProject';

const giver = { mapId: 'overworld', x: 0, y: 0 };
const interior = { mapId: 'tower', x: 0, y: 0 };
const first: QuestDraftStep = {
  id: 'tower-search', title: 'Search the Tower', npc: 'Scout', giver, offer: 'Search inside the tower.',
  thanks: 'You cleared the tower.', rewardEssence: 3, rewardCard: 'Windmill',
  objectives: [
    { id: 'reach', kind: 'visit', ...interior },
    { id: 'defeat', kind: 'defeat', cardName: 'Wild Boars', ...interior },
    { id: 'retrieve', kind: 'retrieve', cardName: 'Holy Water', ...interior },
  ],
};
const second: QuestDraftStep = {
  ...first, id: 'report', title: 'Report Back', requires: first.id,
  objectives: [{ id: 'reach', kind: 'visit', ...giver }],
};
const extra: QuestDraftStep = { ...second, id: 'extra', requires: undefined };
const map = { id: 'overworld', name: 'Realm', width: 3, height: 3, start: giver, respawn: giver, tiles: {} };
const project: QuestProject = {
  version: 1, id: 'tower-path', name: 'The Tower', overworld: map,
  interiors: [{ ...map, id: 'tower' }], entrances: [{ x: 0, y: 0, interiorId: 'tower' }], quests: [first, second, extra],
};

describe('authored Avatar’s Quest progression', () => {
  it('offers local quests, records active objectives in the correct world, and unlocks a follow-up after turn-in', () => {
    const progress = createAuthoredQuestProgress();
    const defeat = authoredQuestObjectiveTag(first.id, 'defeat');
    const loot = authoredQuestObjectiveTag(first.id, 'retrieve');

    expect(isAuthoredQuestObjectiveTag(defeat)).toBe(true);
    expect(isAuthoredQuestObjectiveTag('tower:ambient')).toBe(false);
    expect(getAuthoredQuestContacts(project, progress, giver).map(step => step.id)).toEqual([first.id, extra.id]);
    expect(getAuthoredQuestContacts(project, progress, interior)).toEqual([]);
    expect(getAuthoredQuestStatus(project, progress, second.id)).toBe('locked');
    expect(markAuthoredQuestVisit(project, progress, interior)).toBe(false);
    expect(markAuthoredQuestObjective(project, progress, defeat, 'defeat')).toBe(false);
    expect(acceptAuthoredQuest(project, progress, first.id, interior)).toBe(false);
    expect(acceptAuthoredQuest(project, progress, first.id, giver)).toBe(true);
    expect(getPendingAuthoredQuestObjectives(project, progress, 'overworld')).toEqual([]);
    expect(getPendingAuthoredQuestObjectives(project, progress, 'tower').map(({ tag }) => tag)).toHaveLength(3);
    expect(markAuthoredQuestVisit(project, progress, giver)).toBe(false);
    expect(markAuthoredQuestVisit(project, progress, interior)).toBe(true);
    expect(markAuthoredQuestVisit(project, progress, interior)).toBe(false);
    expect(markAuthoredQuestObjective(project, progress, defeat, 'retrieve')).toBe(false);
    expect(markAuthoredQuestObjective(project, progress, defeat, 'defeat')).toBe(true);
    expect(markAuthoredQuestObjective(project, progress, defeat, 'defeat')).toBe(false);
    expect(getAuthoredQuestStatus(project, progress, first.id)).toBe('active');
    expect(markAuthoredQuestObjective(project, progress, loot, 'retrieve')).toBe(true);
    expect(getAuthoredQuestContacts(project, progress, giver).map(step => step.id)).toEqual([first.id, extra.id]);
    expect(getAuthoredQuestJournal(project, progress)[0]).toMatchObject({
      status: 'ready', objectives: [{ isMet: true }, { isMet: true }, { isMet: true }],
    });
    expect(completeAuthoredQuest(project, progress, first.id, interior)).toBeNull();
    expect(completeAuthoredQuest(project, progress, first.id, giver)).toMatchObject({ rewardEssence: 3, rewardCard: 'Windmill' });
    expect(completeAuthoredQuest(project, progress, first.id, giver)).toBeNull();
    expect(acceptAuthoredQuest(project, progress, second.id, giver)).toBe(true);
    expect(getAuthoredQuestStatus(project, progress, second.id)).toBe('ready');
    expect(getAuthoredQuestStatus(project, progress, extra.id)).toBe('offered');
    expect(isAuthoredQuestProgress(JSON.parse(JSON.stringify(progress)))).toBe(true);
  });

  it('keeps objective tags unambiguous and rejects checkpoint progress that never had an accepted quest', () => {
    const tag = authoredQuestObjectiveTag('mission:one', 'visit');
    expect(tag).not.toBe(authoredQuestObjectiveTag('mission', 'one:visit'));
    expect(isAuthoredQuestProgress({ acceptedIds: [], completedIds: ['mission'], objectiveTags: [] })).toBe(false);
    expect(isAuthoredQuestProgress({ acceptedIds: ['mission'], completedIds: [], objectiveTags: [tag] })).toBe(false);
    expect(isAuthoredQuestProgress({ acceptedIds: ['mission:one'], completedIds: [], objectiveTags: [tag] })).toBe(true);
  });
});
