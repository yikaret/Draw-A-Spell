type AdvRarity = 'Ordinary' | 'Exceptional' | 'Elite' | 'Unique';

export type AdventureCardSpec = {
  name: string;
  rarity: AdvRarity;
  count?: number;
};

export type AdventurePreconList = {
  avatarName?: string;
  description?: string;
  known: AdventureCardSpec[];
  equipped: AdventureCardSpec[];
};

const ord = (name: string, count = 1): AdventureCardSpec => ({ name, rarity: 'Ordinary', count });
const exc = (name: string, count = 1): AdventureCardSpec => ({ name, rarity: 'Exceptional', count });
const elite = (name: string, count = 1): AdventureCardSpec => ({ name, rarity: 'Elite', count });
const unique = (name: string, count = 1): AdventureCardSpec => ({ name, rarity: 'Unique', count });

export const ADVENTURE_PRECONS = {
  Battlemage: {
    avatarName: 'Battlemage',
    description: 'Battlemage adventure precon.',
    known: [
      ord('Tactical Move'),
      ord('Critical Strike'),
      ord('Mad Dash'),
      ord('Raal Dromedary'),
      exc('Shield Maidens'),
      exc('Sirian Templar'),
      exc('Flaming Sword'),
      elite('Screaming Skull'),
      elite('Spearmarshal'),
      unique('Spear of Destiny'),
    ],
    equipped: [ord('Raal Dromedary'), exc('Sword and Shield'), exc('Awakened Mummies')],
  },
  Persecutor: {
    avatarName: 'Persecutor',
    description: 'Persecutor adventure precon.',
    known: [
      ord('Squeakers', 3),
      ord('Torch and Pitchfork'),
      exc('Meat Hook'),
      exc('Bull Whip'),
      exc('Fatality'),
      elite('Sawbones'),
      elite('Mayor of Milborne'),
      unique('Crown of the Victor'),
    ],
    equipped: [exc('Rowdy Boys'), ord('Squeakers'), exc('Onslaught')],
  },
  Necromancer: {
    avatarName: 'Necromancer',
    description: 'Necromancer adventure precon.',
    known: [
      ord('Novice Necromancer'),
      ord('Noisome Twosome', 2),
      ord('Crawler'),
      exc('Bone Jumble'),
      exc('Pile of Skulls'),
      exc('Necropotence'),
      elite('Arcade of Bones'),
      elite('Recurring Specter'),
      unique('Boneyard'),
    ],
    equipped: [ord('Bone Spear'), ord('Noxious Corpse'), exc('Exhume')],
  },
  Savior: {
    avatarName: 'Savior',
    description: 'Savior adventure precon. Temporary shorter known-spell list until the remaining cards are added.',
    known: [
      ord('Reckless Squire'),
      ord('Weightless Squire'),
      ord('Shameless Squire'),
      ord('Thankless Squire'),
      exc('Iron Shackles'),
      exc('Battering Ram'),
      exc('Bailey'),
      elite('Drums of Doom'),
    ],
    equipped: [exc('Torshammar Trinket'), ord('Power of Flight'), exc('Torshammar Trinket')],
  },
  Sorcerer: {
    avatarName: 'Sorcerer',
    description: 'Sorcerer adventure precon. Temporary shorter known-spell list until the remaining cards are added.',
    known: [
      ord('Magic Missiles'),
      ord('Riptide'),
      ord('Teleport'),
      ord('Drown'),
      exc('Tide Naiads'),
      exc('Haast Eagle'),
      exc('Phantom Steed'),
    ],
    equipped: [ord('Ominous Owl'), ord('Miracle Workers'), ord('Magic Missiles')],
  },
} satisfies Record<string, AdventurePreconList>;

export type AdventurePreconName = keyof typeof ADVENTURE_PRECONS;
