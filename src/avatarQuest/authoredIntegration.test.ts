import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  damageUnit,
  fetchLocalPool,
  prepareAvatarQuestEntry,
  resolveMoveAndAttack,
  restoreAvatarQuestCheckpoint,
  startAvatarQuest,
  summarizeAvatarQuestSave,
  takeAvatarQuestNpcEntry,
  talkToAuthoredQuestContact,
  traverseAvatarQuestZoneDoor,
  withModalQueueForTest,
  type Card,
  type Game,
} from '../App';
import { getAuthoredQuestStatus } from './authoredQuest';
import { saveAvatarQuestCheckpoint } from './progress';
import type { QuestProject } from './questProject';

const openingCards = ['Wild Boars', 'Overpower', 'Grain Sparrow', 'Bless'];
const cards = new Map<string, Card>();
const project: QuestProject = {
  version: 1,
  id: 'author-test-tower',
  name: 'Watchtowers of Alder',
  overworld: {
    id: 'overworld', name: 'Alder Vale', width: 3, height: 3, start: { x: 0, y: 2 }, respawn: { x: 0, y: 2 },
    tiles: {
      '0,2': { site: 'Road' },
      '1,2': { site: 'Simple Village' },
      '2,2': { terrain: { name: 'Alder Watchtower', element: 'Air', description: 'An old watchtower.' } },
    },
  },
  interiors: [{
    id: 'tower', name: 'Tower Interior', width: 3, height: 3, start: { x: 1, y: 2 }, respawn: { x: 1, y: 2 },
    tiles: { '1,2': { site: 'Road' }, '1,1': { site: 'Road' } },
  }],
  entrances: [{ x: 2, y: 2, interiorId: 'tower', requiresQuest: 'lookout' }],
  quests: [
    {
      id: 'lookout', title: 'From the Road', npc: 'Alder Scout', giver: { mapId: 'overworld', x: 0, y: 2 },
      offer: 'Walk to the village and see if the tower is occupied.', thanks: 'The tower gates are open.',
      objectives: [{ id: 'village', kind: 'visit', mapId: 'overworld', x: 1, y: 2 }], rewardEssence: 2,
      rewardCard: 'Simple Village',
    },
    {
      id: 'tower-guard', title: 'Clear the Watch', npc: 'Tower Guard', giver: { mapId: 'tower', x: 1, y: 2 },
      offer: 'Clear the boar inside.', thanks: 'The tower is safe now.', requires: 'lookout',
      objectives: [
        { id: 'inner-room', kind: 'visit', mapId: 'tower', x: 1, y: 1 },
        { id: 'boar', kind: 'defeat', mapId: 'tower', x: 1, y: 1, cardName: 'Wild Boars' },
      ],
      rewardEssence: 4, rewardCard: 'Torch and Pitchfork',
    },
  ],
};

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    for (const card of await fetchLocalPool()) cards.set(card.name, card);
  } finally {
    vi.unstubAllGlobals();
  }
});

function status(game: Game, stepId: string) {
  const progress = game._adventure?.authoredQuestProgress;
  if (!progress) throw new Error('Authored quest progress missing.');
  return getAuthoredQuestStatus(project, progress, stepId);
}

function talk(game: Game, stepId: string) {
  return withModalQueueForTest(request => {
    if (request.kind !== 'confirm') throw new Error('Expected authored NPC dialogue.');
    request.resolve(true);
  }, () => talkToAuthoredQuestContact(game, stepId));
}

async function walk(game: Game, x: number, y: number) {
  const avatar = game.avatars[1];
  await resolveMoveAndAttack(game, 1, avatar.id, { x, y, region: 'surface' }, { skipAttack: true });
  expect(avatar).toMatchObject({ x, y });
}

describe('authored quests in the game engine', () => {
  it('plays a custom map, opens a quest-gated interior, and saves and resumes its encounter', async () => {
    const scope = 'authored-engine-test';
    const game = startAvatarQuest(openingCards.map(name => cards.get(name)!), scope, project);
    prepareAvatarQuestEntry(game);
    expect(game._adventure?.avatarQuestPrologue).toBeUndefined();
    expect(takeAvatarQuestNpcEntry(game)).toEqual({ authoredId: 'lookout' });
    expect(game.avatars[1]).toMatchObject(project.overworld.start);
    expect(summarizeAvatarQuestSave(game)?.location).toContain('Road');
    await walk(game, 1, 2);
    await walk(game, 2, 2);
    expect(game.board[2][2].site).toMatchObject({ name: 'Alder Watchtower', avatarQuestTerrain: { threshold: { Air: 1 } } });
    expect(traverseAvatarQuestZoneDoor(game)).toBe(false);
    await walk(game, 0, 2);
    expect(await talk(game, 'lookout')).toBe(true);
    expect(status(game, 'lookout')).toBe('active');
    await walk(game, 1, 2);
    await walk(game, 0, 2);
    expect(status(game, 'lookout')).toBe('ready');
    expect(await talk(game, 'lookout')).toBe(true);
    expect(game.handAtlas[1].map(card => card.name)).toContain('Simple Village');

    await walk(game, 2, 2);
    expect(traverseAvatarQuestZoneDoor(game)).toBe(true);
    expect(game.avatars[1]).toMatchObject(project.interiors[0].start);
    expect(await talk(game, 'tower-guard')).toBe(true);
    await walk(game, 1, 1);

    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => { saved.set(key, value); },
    };
    expect(saveAvatarQuestCheckpoint(scope, game, storage)).toBe(true);
    const resumed = restoreAvatarQuestCheckpoint(scope, storage);
    if (!resumed) throw new Error('Authored quest checkpoint did not resume.');
    expect(summarizeAvatarQuestSave(resumed)?.location).toContain('Tower Interior');
    expect(status(resumed, 'tower-guard')).toBe('active');
    const boars = resumed.board[1][1].units.filter(unit => unit.name === 'Wild Boars');
    expect(boars).toHaveLength(1);
    damageUnit(resumed, boars[0], 3, { sourceUnit: resumed.avatars[1], isDamage: true });
    expect(status(resumed, 'tower-guard')).toBe('ready');
    await walk(resumed, 1, 2);
    expect(await talk(resumed, 'tower-guard')).toBe(true);
    expect(status(resumed, 'tower-guard')).toBe('complete');
    expect(resumed.handSpells[1].map(card => card.name)).toContain('Torch and Pitchfork');
    expect(traverseAvatarQuestZoneDoor(resumed)).toBe(true);
    expect(resumed.avatars[1]).toMatchObject({ x: 2, y: 2 });
    expect(status(resumed, 'lookout')).toBe('complete');
  });
});
