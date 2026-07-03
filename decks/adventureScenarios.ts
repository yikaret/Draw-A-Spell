export type AdventureScenarioAchievementRewardPreset = {
  id: string;
  label: string;
  description?: string;
  maxDays?: number | null;
  seasonalEventId?: string | null;
  rewardCode?: string | null;
};

export type AdventureScenarioCampaignPreset = {
  maxDays?: number | null;
  maxDaysByPartySize?: Partial<Record<1 | 2 | 3 | 4, number>>;
  alternateWinLabel?: string | null;
  seasonalEventId?: string | null;
  achievements?: AdventureScenarioAchievementRewardPreset[];
};

export type AdventureScenarioPreset = {
  id: string;
  label: string;
  description?: string;
  size: { w: number; h: number };
  startTile: { x: number; y: number };
  respawnTile?: { x: number; y: number };
  campaign?: AdventureScenarioCampaignPreset;
  rows: string[][];
  hostileNames?: string[];
  finalEncounterNames?: string[];
};

export const ADVENTURE_SCENARIO_PRESETS: AdventureScenarioPreset[] = [
  {
    id: 'hunt-void-lord-spellslinger',
    label: 'Hunt for the Void Lord - Spellslinger',
    description: 'A 10x10 starter realm built from the first finalized Adventure layout.',
    size: { w: 10, h: 10 },
    startTile: { x: 0, y: 9 },
    respawnTile: { x: 0, y: 5 },
    campaign: {
      maxDaysByPartySize: {
        1: 90,
        2: 60,
        3: 36,
      },
    },
    hostileNames: [
      'Rolling Boulder',
    ],
    finalEncounterNames: [
      'Spellslinger',
      'Lord of the Void',
      'Phantom Steed',
    ],
    rows: [
      [
        'Updraft Ridge',
        'Steppe / Critical Strike',
        'Cloud City / Fade',
        'Void',
        'Void',
        'Void',
        'Cloud City',
        'Dark Tower',
        'Iceberg',
        'Iceberg / Seven League Boots',
      ],
      [
        'Remote Desert / Critical Strike',
        'Simple Village',
        'Windmill',
        'Watchtower',
        'Void',
        'Astral Alcazar / Phase Assassin / Blink',
        'Annual Fair',
        'Updraft Ridge',
        'Winter River',
        'Mountain Pass',
      ],
      [
        'Humble Village',
        'Void',
        'Holy Ground / Sirian Templar x2 / Divine Healing',
        'Mudflow / Muck Lampreys x3',
        'Vantage Hills',
        'Valley of Delight / Silence',
        'Void',
        'Ruins / Scavenging Fiend / Ancient Dragon / Rolling Boulder',
        'Winter River',
        'Bedrock',
      ],
      [
        'Dark Tower',
        'Rustic Village',
        'Rubble / Scavenging Fiend',
        'Autumn River',
        'Winter River',
        'Winter River',
        'Mountain Pass',
        'Mountain Pass',
        'Watchtower',
        'Battlefield',
      ],
      [
        'Remote Desert',
        'Remote Desert / Pit Vipers x2',
        'Summer River',
        'Summer River',
        'Impenetrable Copse',
        'Aqueduct',
        'Gothic Tower',
        'Bottomless Pit / Spellslinger / Lord of the Void - Phantom Steed',
        'Sinkhole',
        'Void',
      ],
      [
        'Open Grave',
        'Oasis',
        'Spring River / Sunken Treasure',
        'Dwarven Forge',
        'Ruins / Peregrine Apparition x2 / Conqueror Worm',
        'Void',
        'Mountain Pass / Gyre Hippogriffs x2 / Nightmare',
        'Mountain Pass',
        'Gothic Tower',
        'Edge of the World',
      ],
      [
        'Spring River',
        'Lone Tower',
        'Spring River',
        'Gnome Hollows',
        'Updraft Ridge / Windblast',
        'Bedrock / Pudge Butcher / Poisonous Dagger',
        'Void',
        'Major City / Backstab',
        'Steppe',
        'Arid Desert',
      ],
      [
        'Spring River',
        'Spring River',
        'Spring River',
        'Watchtower',
        'Vantage Hills',
        'Arid Desert',
        'Red Desert / Sand Worm',
        'Red Desert / Sand Worm',
        'Shifting Sands / Sand Worm',
        'Red Desert / Drought',
      ],
      [
        'Spring River',
        'Beacon / Wings of Invention',
        'Secret Tunnel',
        'Arid Desert / Buried Treasure',
        'Remote Desert',
        'Lighthouse / Accursed Albatross / Thunderstorm',
        'Summer River',
        'Summer River',
        'Summer River',
        'Oasis / Clamor of Harpies',
      ],
      [
        'Humble Village / Doomsday Prophet',
        'Rubble',
        'Void',
        'The Colour Out of Space',
        'Rustic Village',
        'Floodplain',
        'Undertow',
        'Maelstrom',
        'Floodplain / Flood',
        'Floodplain / Sunken Treasure',
      ],
    ],
  },
];
