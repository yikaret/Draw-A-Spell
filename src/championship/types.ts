import type { Card, Decks, PlayerId } from '../App';

export type ChampionshipSource = {
  label: string;
  url: string;
  publisher?: string;
  /** Include only a verified broadcast timestamp, never a guessed turn. */
  timestampSeconds?: number;
};

export type ChampionshipDeckEntry = { name: string; count: number };
export type ChampionshipDeckSpec = {
  avatar: string;
  atlas: readonly ChampionshipDeckEntry[];
  spellbook: readonly ChampionshipDeckEntry[];
  collection?: readonly ChampionshipDeckEntry[];
};

export type ChampionshipFinalist = {
  name: string;
  deckName?: string;
  deck: ChampionshipDeckSpec;
  deckSource: ChampionshipSource;
};

export type ChampionshipStudyMoment = {
  title: string;
  summary: string;
  question: string;
  source: ChampionshipSource;
};

export type ChampionshipMatchup = {
  id: string;
  title: string;
  eventName: string;
  eventDate?: string;
  finalists: readonly [ChampionshipFinalist, ChampionshipFinalist];
  sources?: readonly ChampionshipSource[];
  studyMoments?: readonly ChampionshipStudyMoment[];
  verifiedAt?: string;
  notes?: string;
};

export type ChampionshipStudyMode = 'play' | 'watch';
export type ChampionshipCpuProfile = 'aggro' | 'control' | 'ramp';

export type ChampionshipLaunchRequest = {
  matchupId: string;
  matchup: ChampionshipMatchup;
  mode: ChampionshipStudyMode;
  finalistsInSeatOrder: Record<PlayerId, ChampionshipFinalist>;
  verifiedDeckSpecs: Record<PlayerId, ChampionshipDeckSpec>;
  setup: {
    avatars: Record<PlayerId, { card: Extract<Card, { kind: 'Avatar' }> }>;
    decks: Record<PlayerId, Decks>;
  };
  playerTypes: Record<PlayerId, 'human' | 'cpu'>;
  cpuProfileId: ChampionshipCpuProfile;
  /** Only the initial pile order is seeded; later game randomness is not. */
  openingSeed: number;
};
