import { describe, expect, it } from 'vitest';
import {
  createQuestDraftMap,
  createQuestProject,
  parseQuestProject,
  questProjectMap,
  questTileKey,
  readQuestProjects,
  saveQuestProjects,
  validateQuestProject,
  type QuestDraftStep,
  type QuestLocation,
} from './questProject';

const catalog = new Map([
  ['Humble Village', 'Site'],
  ['Wild Boars', 'Unit'],
  ['Interrogator', 'Avatar'],
  ['Bless', 'Spell'],
]);

function createStep(id: string, giver: QuestLocation): QuestDraftStep {
  return {
    id, title: `Find ${id}`, npc: 'The Scout', giver, offer: 'Check the path.', thanks: 'The path is clear.',
    objectives: [{ ...giver, id: 'check', kind: 'visit' }], rewardEssence: 2,
  };
}

function storageFixture() {
  const local = new Map<string, string>();
  return {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => { local.set(key, value); },
  };
}

describe('Avatar’s Quest editor projects', () => {
  it('creates a playable draft with a safe, connected 10 by 10 overworld', () => {
    const project = createQuestProject();
    expect(project.overworld).toMatchObject({ id: 'overworld', width: 10, height: 10, respawn: project.overworld.start });
    expect(questProjectMap(project, 'overworld')).toBe(project.overworld);
    expect(questProjectMap(project, 'missing')).toBeUndefined();
    expect(validateQuestProject(project, catalog)).toEqual([]);
    expect(parseQuestProject(JSON.stringify(project))).toEqual(project);
  });

  it('validates linked interiors and a chain with multiple objectives and an Atlas reward', () => {
    const project = createQuestProject();
    const tower = createQuestDraftMap('tower', 'Tower');
    const guide = { ...project.overworld.start, mapId: 'overworld' };
    const enter = { x: 1, y: guide.y, interiorId: tower.id, requiresQuest: 'key' };
    const quest = createStep('key', guide);
    quest.rewardCard = 'Humble Village';
    quest.objectives.push({ ...guide, x: 1, id: 'boss', kind: 'defeat', cardName: 'Interrogator' });
    const next = createStep('inside', { ...tower.start, mapId: tower.id });
    next.requires = quest.id;
    next.objectives.push({ ...next.giver, x: 1, id: 'loot', kind: 'retrieve', cardName: 'Bless' });
    project.interiors.push(tower);
    project.entrances.push(enter);
    project.quests.push(quest, next);

    expect(validateQuestProject(project, catalog)).toEqual([]);

    quest.objectives.push({ ...next.giver, id: 'paradox', kind: 'visit' });
    expect(validateQuestProject(project, catalog)).toContain('Quest prerequisites and locked entrances form a loop.');
  });

  it('rejects missing links, unsafe respawns, inaccessible objectives, and wrong card types', () => {
    const project = createQuestProject();
    const overworld = project.overworld;
    const point = { ...overworld.start, mapId: overworld.id };
    overworld.tiles[questTileKey(point.x, point.y)].enemies = ['Wild Boars'];
    overworld.tiles['9,0'] = { site: 'Road' };
    project.interiors.push(createQuestDraftMap('unlinked', 'Unlinked'));
    const quest = createStep('missing', point);
    quest.objectives = [{ ...point, x: 9, y: 0, id: 'enemy', kind: 'defeat', cardName: 'Bless' }];
    project.quests.push(quest);

    expect(validateQuestProject(project, catalog)).toEqual(expect.arrayContaining([
      'Overworld start must be clear of starting enemies.',
      'Overworld respawn must be clear of starting enemies.',
      'Unlinked needs an entrance on the overworld.',
      'Find missing objective 1 at tile 10, 1 in Overworld needs a path from the start.',
      'Find missing objective 1 uses an unavailable or incompatible card (Bless).',
    ]));
  });

  it('saves unfinished drafts and rejects malformed project imports', () => {
    const project = createQuestProject();
    const quest = createStep('unfinished', { ...project.overworld.start, mapId: 'overworld' });
    quest.objectives = [];
    project.quests.push(quest);
    const storage = storageFixture();

    expect(validateQuestProject(project)).toContain('Find unfinished needs at least one objective.');
    expect(saveQuestProjects([project], storage)).toBe(true);
    expect(saveQuestProjects([project, project], storage)).toBe(false);
    expect(readQuestProjects(storage)).toEqual([project]);
    expect(parseQuestProject(JSON.stringify(project))).toEqual(project);
    expect(parseQuestProject('not JSON')).toBeNull();
    expect(parseQuestProject(JSON.stringify({ ...project, overworld: { ...project.overworld, width: 100 } }))).toBeNull();
    expect(parseQuestProject(JSON.stringify({ ...project, interiors: [{ ...project.overworld, id: 'constructor' }] }))).toBeNull();
  });

  it('keeps a custom terrain name from triggering printed Site rules', () => {
    const project = createQuestProject();
    project.overworld.tiles['1,9'] = { terrain: { name: 'Humble Village', description: 'A simple square.' } };
    expect(validateQuestProject(project, catalog)).toContain('Overworld tile 2, 10 needs a custom terrain name different from Humble Village.');
    project.overworld.tiles['1,9'].terrain!.name = 'Village Square';
    expect(validateQuestProject(project, catalog)).toEqual([]);
  });
});
