import type { Card, Elem, Threshold } from '../App';

export type AvatarQuestTerrain = { threshold: Threshold };

export type AvatarQuestTerrainDefinition = {
  name: string;
  element?: Elem;
  image: string;
  description: string;
};

const TERRAIN: readonly AvatarQuestTerrainDefinition[] = [
  { name: 'Road', image: 'bet-imperial_road-b-s.png', description: 'Wheel ruts mark the passage between settlements.' },
  { name: 'Lava Rock', element: 'Fire', image: 'art-lava_flow-b-s.png', description: 'Heat still lingers in the black stone.' },
  { name: 'Waterway', element: 'Water', image: 'bet-spring_river-b-s.png', description: 'A narrow channel carries rainwater through the realm.' },
  { name: 'Open Sea', element: 'Water', image: 'bet-stormy_seas-b-s.png', description: 'The coast disappears beneath an unbroken horizon.' },
  { name: 'Forest', element: 'Earth', image: 'art-impenetrable_copse-b-s.png', description: 'Roots break through the path beneath the trees.' },
  { name: 'Mountain', element: 'Air', image: 'got-mountain_peaks-b-s.png', description: 'Loose scree covers the approaches to the high ridge.' },
  { name: 'Plains', image: 'bet-steppe-b-s.png', description: 'Unfenced grassland stretches between the nearest settlements.' },
];

export const AVATAR_QUEST_LIMINAL_SITE_NAMES = TERRAIN.map(({ name }) => name);

export function buildAvatarQuestLiminalSite(name: string, threshold?: Threshold): Extract<Card, { kind: 'Site' }> | undefined {
  const key = name.trim().toLowerCase();
  const terrain = TERRAIN.find(entry => entry.name.toLowerCase() === key);
  if (!terrain) return undefined;
  return buildAvatarQuestTerrainSite(terrain, threshold);
}

export function buildAvatarQuestTerrainSite(terrain: AvatarQuestTerrainDefinition, threshold?: Threshold): Extract<Card, { kind: 'Site' }> {
  const affinity = threshold ?? (terrain.element ? { [terrain.element]: 1 } : {});
  const thresholdText = Object.entries(affinity)
    .filter(([, amount]) => amount > 0)
    .map(([element, amount]) => `${amount} ${element}`).join(' and ');
  return {
    id: `avatar-quest-terrain:${terrain.name.toLowerCase()}`,
    kind: 'Site',
    name: terrain.name,
    elements: terrain.element ? [terrain.element] : [],
    avatarQuestTerrain: { threshold: { ...affinity } },
    image: `/assets/Images/${terrain.image}`,
    text: `${terrain.description}\n\nThis terrain cannot be claimed and provides no mana.${thresholdText ? ` Each player with an Avatar on its surface gains ${thresholdText} threshold.` : ''}`,
  };
}
