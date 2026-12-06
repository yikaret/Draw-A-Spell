import type { AdventureScenarioPreset } from '../../decks/adventureScenarios';
import { buildAvatarQuestLiminalSite, buildAvatarQuestTerrainSite, type AvatarQuestTerrainDefinition } from './liminalSites';

export type AvatarQuestZoneId = 'windmill-interior';

export type AvatarQuestZoneDefinition = AdventureScenarioPreset & {
  id: string;
  entrance: {
    x: number;
    y: number;
    siteName: string;
    requiresQuest?: string;
  };
  roomLabels: Readonly<Record<string, string>>;
  terrain: readonly AvatarQuestTerrainDefinition[];
  legacySites?: Readonly<Record<string, string>>;
};

export function buildAvatarQuestZoneSite(zone: AvatarQuestZoneDefinition, name: string) {
  const terrain = zone.terrain.find(site => site.name === name);
  return terrain ? buildAvatarQuestTerrainSite(terrain) : buildAvatarQuestLiminalSite(name);
}

export const AVATAR_QUEST_ZONES: Readonly<Record<AvatarQuestZoneId, AvatarQuestZoneDefinition>> = {
  'windmill-interior': {
    id: 'windmill-interior',
    label: 'Windmill Interior',
    size: { w: 3, h: 3 },
    entrance: { x: 2, y: 1, siteName: 'Windmill', requiresQuest: 'birdNuisance' },
    startTile: { x: 1, y: 2 },
    rows: [
      ['Void', 'Cellar Passage', 'Mill Foundation'],
      ['Grain Store / Torch and Pitchfork', 'Grinding Floor', 'Millrace'],
      ['Void', 'Road', 'Void'],
    ],
    roomLabels: {
      '1,0': 'Cellar Passage',
      '2,0': 'Mill Foundation',
      '0,1': 'Grain Store',
      '1,1': 'Grinding Floor',
      '2,1': 'Millrace',
      '1,2': 'Loading Door',
    },
    terrain: [
      { name: 'Cellar Passage', image: 'bet-secret_tunnel-b-s.png', description: 'A low passage leads beneath the millstone.' },
      { name: 'Mill Foundation', image: 'bet-bedrock-b-s.png', description: 'Broad stone footings bear the weight of the mill.' },
      { name: 'Grain Store', image: 'art-hamlet-b-s.png', description: 'Splintered bins and torn sacks line the walls.' },
      { name: 'Grinding Floor', image: 'bet-windmill-b-s.png', description: 'Flour dust coats the boards beneath the idle millstone.' },
      { name: 'Millrace', element: 'Water', image: 'bet-spring_river-b-s.png', description: 'A narrow channel carries water past the mill.' },
    ],
    legacySites: {
      'Secret Tunnel': 'Cellar Passage',
      'Bedrock': 'Mill Foundation',
      'Hamlet': 'Grain Store',
      'Windmill': 'Grinding Floor',
      'Spring River': 'Millrace',
    },
  },
};
