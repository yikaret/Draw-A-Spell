export type LandingMontageAccent = 'air' | 'earth' | 'fire' | 'water' | 'void' | 'arcane'

export type LandingMontageCard = {
  name: string
  src: string
  accent: LandingMontageAccent
  featured?: boolean
}

export const FEATURED_LANDING_CARDS: readonly LandingMontageCard[] = [
  { name: 'Firebolts', src: '/assets/Images/bet-firebolts-b-s.png', accent: 'fire', featured: true },
  { name: 'Vile Imp · Alpha', src: '/assets/Images/alp-vile_imp-b-s.png', accent: 'void', featured: true },
  { name: 'King Arthur', src: '/assets/Images/art-king_arthur-b-s.png', accent: 'earth', featured: true },
  { name: 'Frozen Horror', src: '/assets/Images/got-frozen_horror-b-s.png', accent: 'water', featured: true },
  { name: 'Shoggoth', src: '/assets/Images/got-shoggoth-b-s.png', accent: 'void', featured: true },
  { name: 'Guards!', src: '/assets/Images/art-guards-b-s.png', accent: 'earth', featured: true },
  { name: 'Avatar of Air', src: '/assets/Images/alp-avatar_of_air-pd-s.png', accent: 'air', featured: true },
  { name: 'Elementalist', src: '/assets/Images/bet-elementalist-b-s.png', accent: 'arcane', featured: true },
  { name: 'Battlemage', src: '/assets/Images/bet-battlemage-b-s.png', accent: 'fire', featured: true },
  { name: 'Archimago', src: '/assets/Images/art-archimago-b-s.png', accent: 'arcane', featured: true },
] as const

// Seeded from the bundled card archive so the supporting montage is varied but
// remains stable between loads. Stable ordering lets the browser reuse every
// decoded image when the same cards move into the landing-page backdrop.
export const SUPPORTING_LANDING_CARDS: readonly LandingMontageCard[] = [
  { name: 'Avatar of Water', src: '/assets/Images/alp-avatar_of_water-pd-s.png', accent: 'water' },
  { name: "Koschei's Egg", src: '/assets/Images/got-koscheis_egg-b-s.png', accent: 'void' },
  { name: 'Knighthood', src: '/assets/Images/art-knighthood-b-s.png', accent: 'earth' },
  { name: 'Searing Truth', src: '/assets/Images/got-searing_truth-b-s.png', accent: 'fire' },
  { name: 'Fire Harpoons', src: '/assets/Images/alp-fire_harpoons-b-s.png', accent: 'fire' },
  { name: 'City of Plenty', src: '/assets/Images/got-city_of_plenty-b-s.png', accent: 'earth' },
  { name: 'Town', src: '/assets/Images/art-town-b-s.png', accent: 'earth' },
  { name: 'Leyline Henge', src: '/assets/Images/art-leyline_henge-b-s.png', accent: 'arcane' },
  { name: 'Wild Boars', src: '/assets/Images/alp-wild_boars-b-s.png', accent: 'earth' },
  { name: 'Mix Aqua', src: '/assets/Images/alp-mix_aqua-b-s.png', accent: 'water' },
  { name: 'Guile Sirens', src: '/assets/Images/bet-guile_sirens-b-s.png', accent: 'water' },
  { name: 'Ravenous Werewolf', src: '/assets/Images/got-ravenous_werewolf-b-s.png', accent: 'void' },
  { name: 'Highland Princess', src: '/assets/Images/alp-highland_princess-b-s.png', accent: 'air' },
  { name: 'Scavenging Fiend', src: '/assets/Images/alp-scavenging_fiend-b-s.png', accent: 'void' },
  { name: 'Khamaseen Mummy', src: '/assets/Images/got-khamaseen_mummy-b-s.png', accent: 'air' },
  { name: 'Vast Desert', src: '/assets/Images/got-vast_desert-b-s.png', accent: 'earth' },
  { name: 'Angel Ascendant', src: '/assets/Images/got-angel_ascendant-b-s.png', accent: 'air' },
  { name: 'Maddening Bells', src: '/assets/Images/alp-maddening_bells-b-s.png', accent: 'void' },
  { name: 'Atlantean Fate', src: '/assets/Images/bet-atlantean_fate-b-s.png', accent: 'water' },
  { name: 'Poison Nova', src: '/assets/Images/alp-poison_nova-b-s.png', accent: 'void' },
  { name: 'Simple Village', src: '/assets/Images/bet-simple_village-b-s.png', accent: 'earth' },
  { name: 'Joust', src: '/assets/Images/art-joust-b-s.png', accent: 'earth' },
  { name: 'Pookas', src: '/assets/Images/art-pookas-b-s.png', accent: 'air' },
  { name: 'Summoning Sphere', src: '/assets/Images/alp-summoning_sphere-b-s.png', accent: 'arcane' },
  { name: 'Observatory', src: '/assets/Images/bet-observatory-b-s.png', accent: 'air' },
  { name: 'Bitten', src: '/assets/Images/got-bitten-b-s.png', accent: 'void' },
  { name: 'Ball Lightning', src: '/assets/Images/art-ball_lightning-b-s.png', accent: 'air' },
  { name: 'Remote Desert', src: '/assets/Images/alp-remote_desert-b-s.png', accent: 'earth' },
  { name: 'The Geistwood', src: '/assets/Images/alp-the_geistwood-b-s.png', accent: 'void' },
  { name: 'Midland Army', src: '/assets/Images/bet-midland_army-b-s.png', accent: 'earth' },
] as const

export const LANDING_MONTAGE_CARDS: readonly LandingMontageCard[] = [
  ...FEATURED_LANDING_CARDS,
  ...SUPPORTING_LANDING_CARDS,
]
