// MANUAL GUIDE: This file defines the Quest ladder, precons, and printed-power
// ranking. Keep names identical to the game catalog. The encounter decks are
// fixed; campaign progress and owned rewards are stored separately.
export interface QuestDeck {
  avatar: string;
  atlas: readonly string[];
  spellbook: readonly string[];
}

export interface QuestEncounter extends QuestDeck {
  id: string;
  title: string;
  description: string;
  rankLabel: string;
  profileId: 'aggro' | 'control' | 'ramp';
  reward: string;
  openingLife?: number;
  boss?: boolean;
}

function copies(counts: Record<string, number>): string[] {
  return Object.entries(counts).flatMap(([name, count]) => Array<string>(count).fill(name));
}

// Air/Earth, with interchangeable one-threshold opening threats and few
// elaborate card interactions. Sorcerer's extra draw supports longer games.
export const QUEST_STARTER: QuestDeck = {
  avatar: 'Sorcerer',
  atlas: copies({
    Spire: 4, Valley: 4, 'Vantage Hills': 3, Quagmire: 3,
    'Simple Village': 4, Windmill: 3, 'Mountain Peaks': 3, 'Updraft Ridge': 3, 'Lone Tower': 3,
  }),
  spellbook: copies({
    'Snow Leopard': 4, 'Wild Boars': 4, 'Land Surveyor': 4, 'Belmotte Longbowmen': 4,
    'Apprentice Wizard': 4, 'Cave Trolls': 4, 'Amazon Warriors': 4, 'Cloud Spirit': 3,
    'Kite Archer': 3, 'Skirmishers of Mu': 2, Wyvern: 2,
    Overpower: 4, 'Zap!': 4, 'Lightning Bolt': 4, Blink: 3, Dispel: 3, Bury: 2, 'Siege Ballista': 2,
  }),
};

export const QUEST_ENCOUNTERS: readonly QuestEncounter[] = [
  {
    id: 'cinder-road',
    title: 'The Cinder Road',
    rankLabel: 'I · Initiate',
    avatar: 'Flamecaller',
    description: 'Your name has faded from the Atlas. The Flamecaller guards its first torn page and tests whether you can hold your ground against a rush.',
    profileId: 'aggro',
    openingLife: 14,
    reward: 'Torshammar Trinket',
    atlas: copies({
      Wasteland: 4, 'Red Desert': 4, 'Remote Desert': 4, 'Arid Desert': 4, 'Accursed Desert': 4,
      Forge: 4, 'Shifting Sands': 3, 'Active Volcano': 3,
    }),
    spellbook: copies({
      'Raal Dromedary': 4, 'Pit Vipers': 4, 'Rimland Nomads': 4, 'Sand Worm': 4,
      'Ogre Goons': 4, 'Petrosian Cavalry': 4, 'Vile Imp': 4, 'Sacred Scarabs': 4,
      'Clamor of Harpies': 3, 'Lava Salamander': 3, 'Colicky Dragonettes': 3, 'Askelon Phoenix': 2,
      Firebolts: 4, 'Heat Ray': 4, 'Mad Dash': 4, 'Minor Explosion': 3, Blaze: 2,
    }),
  },
  {
    id: 'valley-of-roots',
    title: 'The Valley of Roots',
    rankLabel: 'II · Wayfarer',
    avatar: 'Geomancer',
    description: 'The next page is buried in a shifting valley. Contest the Geomancer’s new footholds before their larger minions take over the realm.',
    profileId: 'ramp',
    openingLife: 17,
    reward: 'Pudge Butcher',
    atlas: copies({
      Valley: 4, 'Simple Village': 4, 'Rustic Village': 4, 'Vantage Hills': 3,
      Windmill: 3, Steppe: 3, Quagmire: 3, 'Holy Ground': 3, 'Humble Village': 3,
    }),
    spellbook: copies({
      'Wild Boars': 4, 'Land Surveyor': 4, 'Belmotte Longbowmen': 4, 'Cave Trolls': 4,
      'Amazon Warriors': 4, 'Frontier Settlers': 3, 'Pudge Butcher': 3, Wyvern: 3, Crawler: 3,
      'Wraetannis Titan': 2, 'Crawling Congregation': 2,
      Overpower: 4, Bury: 4, 'Border Militia': 4, Duel: 4, 'Stone Rain': 3, 'Cave-In': 3, 'Holy Nova': 2,
    }),
  },
  {
    id: 'hollow-procession',
    title: 'The Hollow Procession',
    rankLabel: 'III · Adept',
    avatar: 'Necromancer',
    description: 'The dead remember your old name, but the Necromancer wants to know what you would choose to become. Survive an army that keeps coming back.',
    profileId: 'control',
    reward: 'Skeleton Mage',
    atlas: copies({
      'Open Grave': 4, 'Open Mausoleum': 4, Valley: 4, Spire: 4,
      'Lone Tower': 4, 'Dark Tower': 4, Windmill: 3, 'Vantage Hills': 3,
    }),
    spellbook: copies({
      'Bone Rabble': 4, 'Scourge Zombies': 4, 'Barrow Wight': 4, 'Noisome Twosome': 4,
      Ghoul: 4, 'Zombie Horde': 4, 'Death Knight': 3, 'Stygian Archers': 3,
      'Skeleton Mage': 3, 'Spire Lich': 3, 'Renatus Trueblood': 2, 'Book of the Dead': 1,
      Necropotence: 3, 'Raise Dead': 3, Exhume: 3, 'Lightning Bolt': 4, Overpower: 4, Bury: 4,
    }),
  },
  {
    id: 'fourfold-throne',
    title: 'The Fourfold Throne',
    rankLabel: 'IV · Final Boss',
    avatar: 'Elementalist',
    description: 'At the heart of the Atlas, four elements answer to one voice. Defeat the Elementalist and decide which path will carry your new name.',
    profileId: 'control',
    reward: 'Hounds of Ondaros',
    boss: true,
    atlas: copies({
      Aqueduct: 3, Lighthouse: 3, Oasis: 3, Ruins: 3, Steppe: 3, Windmill: 3,
      Spire: 3, Valley: 3, Wasteland: 3, Stream: 3,
    }),
    spellbook: copies({
      'Zap!': 4, 'Lightning Bolt': 4, Overpower: 4, Drown: 4, Firebolts: 4, Blink: 4,
      'Chain Lightning': 3, 'Frost Nova': 3, 'Minor Explosion': 3, 'Shield Wall': 3,
      'Snow Leopard': 4, 'Land Surveyor': 4, 'Raal Dromedary': 4, 'Muddy Pigs': 4,
      'Hounds of Ondaros': 2, 'Wraetannis Titan': 2, 'Askelon Phoenix': 2,
      'Great Old One': 1, 'Gilded Aegis': 1,
    }),
  },
];

export interface QuestAvatarRank {
  name: string;
  tier: 'S' | 'A' | 'B' | 'C';
  score: number;
  rationale: string;
  breakdown: {
    /** How little the Avatar relies on a particular draw, matchup, or build. */
    access: number;
    /** Net early board, combat, card, or resource impact after activation costs. */
    tempo: number;
    /** How often the benefit can repeat or remain available in a long match. */
    persistence: number;
    /** Breadth of useful play patterns. */
    versatility: number;
  };
}

type PrintedPowerAssessment = readonly [
  name: string, access: number, tempo: number, persistence: number, versatility: number, rationale: string,
];

// Four 0–5 axes weighted to 100. Emphasize the reliable floor, not the
// strongest combo or tournament decks. These are design judgments, not odds.
const printedPower: readonly PrintedPowerAssessment[] = [
  ['Elementalist', 5, 5, 5, 4, 'Adds one threshold of every element from setup with no tap, mana, or deckbuilding cost.'],
  ['Ironclad', 5, 4, 5, 3, 'Passive damage reduction shuts out small hits and makes every trade harder, but does not stop life loss.'],
  ['Necromancer', 5, 4, 4, 4, 'A repeatable body without a card or tap is reliable pressure and protection; each Skeleton still costs mana.'],
  ['Seer', 5, 3, 5, 4, 'Free, repeated draw filtering improves ordinary hands but does not add cards or affect the board directly.'],
  ['Harbinger', 4, 4, 5, 4, 'Repeatable off-curve deployment and a discount cost no tap; the three starting locations are random.'],
  ['Witch', 5, 3, 4, 5, 'Always has several meaningful curse choices, but the tap competes with site development and life loss is not a Death Blow.'],
  ['Druid', 5, 5, 2, 3, 'Immediate Tawny and a later Bruin establish pressure without drawing a minion; the summons are finite.'],
  ['Sorcerer', 5, 3, 4, 4, 'Unrestricted extra spell draws prevent a stalled hand; they use the same tap as site development.'],
  ['Geomancer', 4, 4, 4, 4, 'Earth sites establish future expansion points and Rubble can convert into an Atlas site; each conversion still taps.'],
  ['Avatar of Earth', 4, 4, 4, 3, 'An Earth foothold turns the Avatar into a formidable fighter, but the bonus depends on where it fights.'],
  ['Battlemage', 4, 4, 3, 4, 'Printed combat power threatens early trades and kills draw cards, but opponents can deny safe fights.'],
  ['Spellslinger', 5, 4, 2, 3, 'A larger initial Spellbook hand improves the opening without a tap; the benefit does not repeat.'],
  ['Animist', 4, 3, 4, 4, 'Turns otherwise situational magics into bodies without changing the deck, but pays their cost and gives up the spell.'],
  ['Avatar of Air', 3, 4, 4, 4, 'Can redeploy a unit without a tap from a friendly Air foothold, but needs the right site and unit.'],
  ['Waveshaper', 3, 4, 4, 4, 'Flooding and delayed untaps swing contested tiles, but need a body of water, targets, and an available tap.'],
  ['Bladedancer', 4, 3, 3, 4, 'A post-attack step can create a second fight, but only when it has useful combat targets in sequence.'],
  ['Templar', 3, 4, 4, 3, 'Sturdy base power and a recurring discount reward Knight-heavy draws; the discount does not help other cards.'],
  ['Persecutor', 3, 4, 3, 4, 'High base power plus a free step or Evil marking is strong when eligible targets are available.'],
  ['Savior', 4, 2, 4, 3, 'Paid Ward protects newly summoned threats, but requires both a fresh minion and spare mana.'],
  ['Frost Mage', 3, 3, 4, 4, 'Repeatable ice can disable a threat or shelter an ally; it needs a nearby target, mana, and Air/Water threshold.'],
  ['Avatar of Fire', 3, 4, 3, 3, 'Fire sites can become flexible ammunition; a tap and those sites in hand are needed.'],
  ['Deathspeaker', 2, 4, 4, 4, 'Repeatable Genesis access can swing the game, but it needs cemetery material and its free rate is conditional.'],
  ['Enchantress', 2, 4, 4, 4, 'Converts existing auras into temporary pressure when casting, so the engine needs both setup and spells.'],
  ['Magician', 2, 4, 4, 4, 'A seven-card start creates unusual lines, but merging land and spells into one deck adds draw risk and a construction constraint.'],
  ['Pathfinder', 2, 4, 4, 4, 'One action can place a site and relocate the Avatar, but needs a singleton Atlas and trades away placement control.'],
  ['Archimago', 2, 4, 3, 5, 'Copying a powerful magic is flexible and does not require a tap, but three used magics are a significant prerequisite.'],
  ['Interrogator', 3, 3, 4, 3, 'Turns allied Avatar hits into a spell or life pressure; it must first establish successful attackers.'],
  ['Avatar of Water', 3, 3, 3, 4, 'Flood and optional teleport change terrain and angles, but require connected water and a tap.'],
  ['Lavamancer', 2, 4, 3, 4, 'Reshapes partial rows or columns, but two Earth, two Fire, mana, and suitable geometry limit its floor.'],
  ['Realm-Eater', 2, 4, 3, 2, 'Successful site attacks can break an economy, but access is situational and the Avatar must recover mobility.'],
  ['Dragonlord', 1, 4, 3, 4, 'Borrowed Dragon abilities offer a high ceiling after meeting the chosen Dragon threshold and paying mana.'],
  ['Imposter', 2, 3, 2, 5, 'Can imitate many Avatars, but needs collection support and mana, starts at zero power, and loses its mask to damage.'],
  ['Flamecaller', 2, 3, 3, 3, 'A projectile can finish a fight, but needs dead Fire minions, a tap, and a clear line.'],
  ['Corruptor', 2, 2, 4, 3, 'Always-on subtype conversion enables build-arounds but does little without cards that reward the new subtypes.'],
  ['Sparkmage', 2, 3, 3, 2, 'Can turn repeated Air casts into damage but needs spells, a tap, and a favorable random target.'],
  ['Duplicator', 1, 3, 3, 2, 'Duplicate Uniques create powerful pairs at the cost of a rigid build and a small opening hand.'],
];

export const QUEST_AVATAR_RANKING: readonly QuestAvatarRank[] = printedPower
  .map(([name, access, tempo, persistence, versatility, rationale]): QuestAvatarRank => {
    const score = 7 * access + 6 * tempo + 4 * persistence + 3 * versatility;
    return {
      name,
      score,
      tier: score >= 88 ? 'S' : score >= 73 ? 'A' : score >= 58 ? 'B' : 'C',
      rationale,
      breakdown: { access, tempo, persistence, versatility },
    };
  })
  .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
