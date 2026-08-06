// src/ai/cpu/StateEvaluator.ts
import { GameState, PlayerID } from '../types';
import { Profile } from '../profiles';
import { thresholdCoverageScore } from './championStrategy';

export interface FeatureVector {
  lifeLead: number;
  myBoardPower: number;
  myUnitCount: number;
  theirUnitCount: number;
  domainLead: number;
  siteDamageThisTurn: number; // convenience: set by ActionScorer when relevant
  killValue: number;          // idem
  removalValue: number;       // idem (non-fight spell-based removal)
  useAllManaBias: number;     // “spend your mana” heuristic
  thresholdProgress: number;  // better match between thresholds and hand needs
  protectAvatar: number;      // safety margin
  boardPowerLead: number;     // material parity, normalized by a typical large unit
  handAdvantage: number;      // conserve resources and refill after one-for-one trades
  positionalControl: number;  // central/forward presence on the realm grid
  overextensionRisk: number;  // too many bodies committed with too few cards remaining
  threatConversion: number;   // ready large threats close enough to pressure immediately
}

export class StateEvaluator {
  constructor(private profile: Profile) {}

  public features(state: GameState, me: PlayerID): FeatureVector {
    const meView = state.players[me];
    const opp = Object.keys(state.players).find(p => p !== me)!;
    const oppView = state.players[opp];

    const myBoardPower = (meView.units ?? []).reduce((s, u) => s + (u.power ?? 0), 0);
    const theirBoardPower = (oppView.units ?? []).reduce((s, u) => s + (u.power ?? 0), 0);
    const manaRemaining = Math.max(0, meView.manaAvailable ?? 0);
    const normalizedMana = Math.min(6, manaRemaining) / 6;

    const fv: FeatureVector = {
      lifeLead: (meView.avatar.life - oppView.avatar.life) / 20, // normalize
      myBoardPower,
      myUnitCount: meView.units.length,
      theirUnitCount: oppView.units.length,
      domainLead: meView.sites.length - oppView.sites.length,
      siteDamageThisTurn: 0,
      killValue: 0,
      removalValue: 0,
      useAllManaBias: -normalizedMana,
      thresholdProgress: this.thresholdNeedMatch(meView),
      protectAvatar: Math.max(0, 10 - dangerToAvatar(state, me)) / 10,
      boardPowerLead: (myBoardPower - theirBoardPower) / 6,
      handAdvantage:
        ((meView.hand.spellbook.length + meView.hand.atlas.length) -
          (oppView.hand.spellbook.length + oppView.hand.atlas.length)) / 6,
      positionalControl: this.positionalControl(state, me),
      overextensionRisk: Math.max(
        0,
        meView.units.length - (meView.hand.spellbook.length + meView.hand.atlas.length) - 1,
      ),
      threatConversion: meView.units.reduce((sum, unit) => {
        if (unit.tapped || (unit.power ?? 0) < 5) return sum;
        const distance = Math.abs(unit.location.x - oppView.avatar.location.x) +
          Math.abs(unit.location.y - oppView.avatar.location.y);
        return sum + Math.max(0, 4 - distance) / 3;
      }, 0),
    };

    function dangerToAvatar(s: GameState, pid: PlayerID): number {
      const us = s.players[pid];
      const them = s.players[Object.keys(s.players).find(p => p !== pid)!];
      // very rough: nearby enemy power in 1 step on surface
      const myLoc = us.avatar.location;
      const threat = them.units.filter(u => u.location.region === myLoc.region)
        .filter(u => Math.abs(u.location.x - myLoc.x) + Math.abs(u.location.y - myLoc.y) <= 1)
        .reduce((sum, u) => sum + (u.power ?? 0), 0);
      return threat;
    }

    return fv;
  }

  public score(state: GameState, me: PlayerID, overrides?: Partial<FeatureVector>): number {
    const f = { ...this.features(state, me), ...(overrides ?? {}) };
    const w = this.profile.weights;
    let s = 0;
    for (const [k, v] of Object.entries(f)) s += (w[k] ?? 0) * v;
    return s;
  }

  // crude estimate of how well our thresholds cover what’s in hand
  private thresholdNeedMatch(meView: GameState['players'][PlayerID]): number {
    const info = meView.handInfo ?? {};
    const cards = meView.hand.spellbook
      .map(cardId => info[cardId])
      .filter((card): card is NonNullable<typeof card> => !!card);
    return thresholdCoverageScore(cards, meView.thresholdsAvailable);
  }

  private positionalControl(state: GameState, me: PlayerID): number {
    const meView = state.players[me];
    const opp = Object.keys(state.players).find(p => p !== me)!;
    const oppView = state.players[opp];
    const center = { x: (state.grid.width - 1) / 2, y: (state.grid.height - 1) / 2 };
    const maxDistance = Math.max(1, center.x + center.y);
    const scoreUnits = (units: typeof meView.units) => units.reduce((sum, unit) => {
      const distance = Math.abs(unit.location.x - center.x) + Math.abs(unit.location.y - center.y);
      return sum + Math.max(0, 1 - distance / maxDistance);
    }, 0);
    return scoreUnits(meView.units) - scoreUnits(oppView.units);
  }
}
