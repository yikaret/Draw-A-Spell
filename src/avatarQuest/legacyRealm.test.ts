import { describe, expect, it } from 'vitest';
import { importLegacyQuestRealm, type LegacyQuestRealm } from './legacyRealm';
import { validateQuestProject } from './questProject';

const catalog = new Map([
  ['Humble Village', 'Site'], ['Wild Boars', 'Unit'], ['Merchant', 'Unit'], ['Scout', 'Unit'],
  ['Interrogator', 'Avatar'], ['Bless', 'Spell'], ['Torch and Pitchfork', 'ArtifactCard'],
]);

describe('legacy Realm import', () => {
  it('preserves the layout, start, respawn, enemies, and recoverable loot', () => {
    const realm: LegacyQuestRealm = {
      label: 'Old Realm', size: { w: 10, h: 5 }, respawnTiles: { 1: { x: 1, y: 3 } },
      tiles: {
        '1,4': { starting: true, cards: [{ name: 'Humble Village', card: { kind: 'Site' } }] },
        '1,3': { cards: [{ name: 'road' }, { name: 'Merchant', kind: 'Unit', alignment: 'friendly' }] },
        '2,4': { cards: [
          { name: 'Road' },
          { name: 'interrogator', alignment: 'hostile' },
          { name: 'Wild Boars', kind: 'Unit', alignment: 'hostile', lootTable: ['Bless', 'Humble Village'] },
          { name: 'Scout', kind: 'Unit', alignment: 'neutral' },
          { name: 'Torch and Pitchfork', kind: 'ArtifactCard' },
        ] },
      },
    };
    const imported = importLegacyQuestRealm(realm, catalog);
    expect(imported).toMatchObject({
      name: 'Old Realm',
      overworld: { width: 10, height: 5, start: { x: 1, y: 4 }, respawn: { x: 1, y: 3 }, tiles: {
        '1,4': { site: 'Humble Village' }, '1,3': { site: 'Road' },
        '2,4': { site: 'Road', enemies: ['Interrogator', 'Wild Boars'], loot: ['Bless', 'Torch and Pitchfork'] },
      } },
      interiors: [], entrances: [], quests: [],
    });
    expect(validateQuestProject(imported, catalog)).toEqual([]);
  });

  it('skips malformed input and keeps unfinished Realm drafts editable', () => {
    expect(importLegacyQuestRealm({ label: 'Realm', size: { w: 20, h: 5 }, tiles: {} })).toBeNull();
    expect(importLegacyQuestRealm({ label: 'Realm', size: { w: 5, h: 5 }, tiles: [] })).toBeNull();
    const draft = importLegacyQuestRealm({ label: '', size: { w: 5, h: 5 }, tiles: { '3,1': { starting: true, cards: [] } } });
    expect(draft).toMatchObject({ name: 'Imported Realm', overworld: { start: { x: 3, y: 1 }, respawn: { x: 3, y: 1 }, tiles: {} } });
  });
});
