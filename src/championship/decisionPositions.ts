import { CHAMPIONSHIP_MATCHUPS } from './catalog';
import type { ChampionshipStudyMoment } from './types';

type Seat = 1 | 2;
type DecisionAvatar = {
  name: 'Sorcerer' | 'Waveshaper'; tile: number; life: number; protected?: boolean; ward?: number;
};

/** A public, authored puzzle, not a save file from the tournament. Tiles use
 * the game's displayed numbering: top left = 1, bottom right = 20. Hand and
 * mana belong to the decision maker. No opposing hand or draw order is recorded.
 * Start at main phase, on the surface; unlisted tiles are void. */
export type DecisionBoard = {
  active: Seat; turnNumber: number; avatars: Record<Seat, DecisionAvatar>;
  sites: readonly { tile: number; name: string; owner: Seat }[];
  units: readonly { id: string; name: string; owner: Seat; tile: number; tapped: boolean; power: number }[];
  hand: { atlas: readonly string[]; spellbook: readonly string[] }; mana: number;
};

/** Score the tactical outcome, not one historical player or one preferred
 * action ID: either safe retreat and either Ward-breaking order is valid. */
export type DecisionGoal =
  | { kind: 'unlock-threshold'; element: 'Air'; spell: string; compatibleSites: readonly string[] }
  | { kind: 'survive-reply'; safeTiles: readonly number[]; threatId: string }
  | { kind: 'finish-through-ward'; attackerIds: readonly string[] };

export type DecisionPosition = {
  id: string; title: string; tags: readonly string[]; board: DecisionBoard; goal: DecisionGoal;
  provenance: {
    kind: 'constructed-from-commentary'; matchupId: string; chapter: string;
    unknowns: string;
  };
};

/** Reuse the frozen finals study's exact caption note, broadcast, and time.
 * This avoids treating the choices invented below as observed match actions. */
export function championshipDecisionSource(position: DecisionPosition): ChampionshipStudyMoment {
  const match = CHAMPIONSHIP_MATCHUPS.find(entry => entry.id === position.provenance.matchupId);
  const moment = match?.studyMoments?.find(entry => entry.title === position.provenance.chapter);
  if (!moment || moment.source.timestampSeconds === undefined)
    throw new Error(`Missing timestamped championship source for ${position.id}`);
  return moment;
}

const matchupId = 'aotr-2026-final';
const emptyHand = { atlas: [], spellbook: [] } as const;
const village = (tile: number, owner: Seat) => ({ tile, owner, name: 'Humble Village' });

export const CHAMPIONSHIP_DECISION_POSITIONS: readonly DecisionPosition[] = [
  {
    id: 'aotr-air-threshold', title: 'Which site makes Lightning Bolt playable?', tags: ['threshold', 'site-sequencing'],
    provenance: {
      kind: 'constructed-from-commentary', matchupId, chapter: 'Threshold sequencing',
      unknowns: 'The finalist’s exact hand, life totals, site locations and next play at this timestamp are not established. The practice hand uses cards from the published Imposter list.',
    },
    board: {
      active: 1, turnNumber: 5, mana: 1,
      avatars: { 1: { name: 'Sorcerer', tile: 18, life: 15 }, 2: { name: 'Waveshaper', tile: 3, life: 14 } },
      sites: [{ tile: 18, name: 'Stream', owner: 1 }, { tile: 3, name: 'Stream', owner: 2 }], units: [],
      hand: { atlas: ['Floodplain', 'Windmill', 'Lone Tower'], spellbook: ['Lightning Bolt'] },
    },
    goal: { kind: 'unlock-threshold', element: 'Air', spell: 'Lightning Bolt', compatibleSites: ['Windmill', 'Lone Tower'] },
  },
  {
    id: 'aotr-escape', title: 'Leave a minion’s reach before it readies', tags: ['defense', 'opponent-reply', 'deaths-door'],
    provenance: {
      kind: 'constructed-from-commentary', matchupId, chapter: 'Survive Death’s Door',
      unknowns: 'This is a movement puzzle inspired by the discussion of survival, not the finalist’s mask decision. The pursuer and both escape sites are invented.',
    },
    board: {
      active: 1, turnNumber: 9, mana: 0,
      avatars: { 1: { name: 'Waveshaper', tile: 13, life: 0, protected: false }, 2: { name: 'Sorcerer', tile: 3, life: 11 } },
      sites: [village(3, 2), village(8, 2), village(12, 1), village(13, 1), village(14, 1)],
      units: [{ id: 'pursuer', name: 'Ogre Goons', owner: 2, tile: 8, tapped: true, power: 3 }], hand: emptyHand,
    },
    goal: { kind: 'survive-reply', threatId: 'pursuer', safeTiles: [12, 14] },
  },
  {
    id: 'aotr-ward', title: 'Use two separate hits against Ward', tags: ['ward', 'sequencing', 'death-blow'],
    provenance: {
      kind: 'constructed-from-commentary', matchupId, chapter: 'Ward sequencing',
      unknowns: 'The commentary establishes the need for separate hits, not an exact line by either finalist. Both attackers, their locations, and the absence of other responses are practice conditions.',
    },
    board: {
      active: 2, turnNumber: 10, mana: 0,
      avatars: { 1: { name: 'Waveshaper', tile: 18, life: 0, protected: false, ward: 1 }, 2: { name: 'Sorcerer', tile: 3, life: 9 } },
      sites: [village(3, 2), village(13, 2), village(18, 1), village(19, 2)],
      units: [
        { id: 'first', name: 'Autumn Unicorn', owner: 2, tile: 13, tapped: false, power: 4 },
        { id: 'second', name: 'Ogre Goons', owner: 2, tile: 19, tapped: false, power: 3 },
      ], hand: emptyHand,
    },
    goal: { kind: 'finish-through-ward', attackerIds: ['first', 'second'] },
  },
];
