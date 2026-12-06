// src/ai/cpu/ActionScorer.ts
import { Action, GameState, PlayerID } from '../types';
import { RulesAdapter } from '../rulesAdapter';
import { StateEvaluator, FeatureVector } from './StateEvaluator';
import { Profile } from '../profiles';
import {
  scoreBoardLocation,
  scoreCardDeployment,
  scoreCombatExchange,
  scoreThresholdSite,
} from './championStrategy';

type Point = { x: number; y: number };

export interface ScorerOptions {
  lookaheadPly?: number; // 0=greedy, 1=simulate single action
}

export class ActionScorer {
  constructor(
    private evaluator: StateEvaluator,
    private rules: RulesAdapter,
    private me: PlayerID,
    private profile: Profile,
    private opts: ScorerOptions = { lookaheadPly: 1 }
  ) {}

  // MANUAL GUIDE: Compare the AI's position before and after a simulated
  // action, then add bonuses for the specific play. These scores guide choices;
  // they don't change which moves the game actually allows.
  public scoreAction(state: GameState, action: Action): number {
    const { bonus, overrides } = this.estimateImmediate(state, action);

    const baseScore = this.evaluator.score(state, this.me);
    const lookahead = this.opts.lookaheadPly ?? 1;
    const needsNextState = lookahead > 0 || !!overrides;
    let nextState: GameState | null = null;

    if (needsNextState) {
      nextState = this.rules.simulate(state, action);
      const outcome = nextState.gameOver;
      if (outcome) {
        if (outcome.winner === this.me) return 1000 + bonus;
        if (outcome.winner && outcome.winner !== this.me) return -1000 + bonus;
        return bonus; // stalemate/draw
      }
    }

    if (lookahead > 0 && nextState) {
      const nextScore = this.evaluator.score(nextState, this.me, overrides);
      return (nextScore - baseScore) + bonus;
    }

    if (overrides) {
      const overrideScore = this.evaluator.score(state, this.me, overrides);
      return (overrideScore - baseScore) + bonus;
    }

    return bonus;
  }

  private estimateImmediate(state: GameState, action: Action): { bonus: number; overrides?: Partial<FeatureVector> } {
    let bonus = 0;
    const overrides: Partial<FeatureVector> = {};
    const meView = state.players[this.me];
    const directives = this.profile.directives;
    const oppId = Object.keys(state.players).find(p => p !== this.me)!;
    const oppView = state.players[oppId];
    const oppAvatar = state.players[oppId].avatar.location;
    const cardInfoLookup = state.cardIndex ?? {};
    const distToOppAvatar = (pt?: Point | null) => {
      if (!pt) return Infinity;
      return Math.abs((pt.x ?? 0) - oppAvatar.x) + Math.abs((pt.y ?? 0) - oppAvatar.y);
    };

    switch (action.type) {
      case 'Draw': {
        if (state.phase !== 'start') bonus -= 0.4;
        const openingSiteRequired =
          state.turnFlags?.[this.me]?.mustPlayOpeningSite ??
          (state.turn <= 2 && (meView.sites?.length ?? 0) === 0);
        if (directives?.mustPlayOpeningSite && openingSiteRequired) {
          if ((meView.hand.atlas?.length ?? 0) > 0) bonus -= 0.6;
        }
        break;
      }
      case 'CastSpell':
        bonus += 0.25; // bias to spend mana on aggression
        const info = cardInfoLookup[action.cardId];
        if (info) {
          bonus += scoreCardDeployment({
            card: info,
            handSize: meView.hand.spellbook.length + meView.hand.atlas.length,
            unitCount: meView.units.length,
            manaAvailable: meView.manaAvailable,
            enemyUnitCount: oppView.units.length,
            turn: state.turn,
          }) * 0.35;
        }
        if (info?.type === 'minion') {
          const boardIsThin = (meView.units?.length ?? 0) === 0;
          bonus += boardIsThin ? 0.9 : 0.5; // play bodies if we have none
          if (
            meView.units.length >= 3 &&
            meView.hand.spellbook.length + meView.hand.atlas.length <= 2 &&
            (info.power ?? 0) <= 3 &&
            !(info.tags ?? []).includes('resilient')
          ) {
            bonus -= 4.25;
          }
        }
        if (action.targets && action.targets.some(t => t.kind === 'avatar')) {
          bonus += 0.75; // direct face damage is prized in aggro
          overrides.killValue = 1;
        }
        if (action.targets && action.targets.some(t => t.kind === 'unit')) {
          overrides.removalValue = 1;
        }
        if (action.targets && action.targets.some(t => t.kind === 'site')) {
          overrides.siteDamageThisTurn = 1;
          bonus += 0.4; // hitting sites proxies avatar damage per codex
        }
        if (action.targets && action.targets.some(t => t.kind === 'location')) {
          const locTarget = action.targets.find(t => t.kind === 'location') as { location: Point } | undefined;
          const dist = distToOppAvatar(locTarget?.location);
          if (Number.isFinite(dist)) {
            bonus += Math.max(0, 2 - dist) * 0.2; // closer placement/strike lanes toward avatar
          }
          if (locTarget) {
            const avatarThreatened = oppView.units.some(unit =>
              Math.abs(unit.location.x - meView.avatar.location.x) +
                Math.abs(unit.location.y - meView.avatar.location.y) <= 2,
            );
            bonus += scoreBoardLocation({
              location: locTarget.location,
              grid: state.grid,
              enemyAvatar: oppAvatar,
              ownAvatar: meView.avatar.location,
              ownDomain: meView.sites.map(site => site.location),
              enemyUnits: oppView.units.map(unit => unit.location),
              avatarThreatened,
              role: 'summon',
            }) * 0.45;
          }
        }
        break;
      case 'MoveAndAttack': {
        bonus += 0.05;
        const attacker = meView.units.find(unit => unit.id === action.unitId);
        const destination = action.path?.[action.path.length - 1];
        if (destination) {
          const avatarThreatened = oppView.units.some(unit =>
            Math.abs(unit.location.x - meView.avatar.location.x) +
              Math.abs(unit.location.y - meView.avatar.location.y) <= 2,
          );
          bonus += scoreBoardLocation({
            location: destination,
            grid: state.grid,
            enemyAvatar: oppAvatar,
            ownAvatar: meView.avatar.location,
            ownDomain: meView.sites.map(site => site.location),
            enemyUnits: oppView.units.map(unit => unit.location),
            avatarThreatened,
            role: 'move',
          }) * 0.35;
        }
        if (action.attack?.kind === 'site') {
          // Siege is life loss, not a Death Blow. Don't award the profile's
          // siege bonus for tapping an attacker to take zero life.
          if (oppView.avatar.life > 0) overrides.siteDamageThisTurn = 1;
          else bonus -= 6;
        } else if (action.attack?.kind === 'unit' || action.attack?.kind === 'avatar') {
          overrides.killValue = 1;
        }
        if (attacker && action.attack?.kind === 'unit') {
          const targetUnitId = action.attack.unitId;
          const target = oppView.units.find(unit => unit.id === targetUnitId);
          if (target) {
            bonus += scoreCombatExchange({
              attackerPower: attacker.power ?? 0,
              attackerHp: attacker.power ?? 0,
              targetPower: target.power ?? 0,
              targetHp: target.power ?? 0,
              targetThreat: target.power ?? 0,
              attackerHasLethal: attacker.keywords?.includes('lethal'),
              targetHasLethal: target.keywords?.includes('lethal'),
            });
          }
        }
        break;
      }
      case 'AvatarPlayOrDrawSite':
        if (action.choice === 'play') {
          bonus += 0.4; // expanding domain is valuable (more mana/thresholds)
          const siteInfo = action.siteCardId ? cardInfoLookup[action.siteCardId] : undefined;
          const handCards = meView.hand.spellbook
            .map(cardId => meView.handInfo?.[cardId] ?? cardInfoLookup[cardId])
            .filter((card): card is NonNullable<typeof card> => !!card);
          bonus += scoreThresholdSite(siteInfo?.threshold, handCards, meView.thresholdsAvailable);
          const placement = action.location;
          if (placement) {
            bonus += scoreBoardLocation({
              location: placement,
              grid: state.grid,
              enemyAvatar: oppAvatar,
              ownAvatar: meView.avatar.location,
              ownDomain: meView.sites.map(site => site.location),
              enemyUnits: oppView.units.map(unit => unit.location),
              avatarThreatened: oppView.units.some(unit =>
                Math.abs(unit.location.x - meView.avatar.location.x) +
                  Math.abs(unit.location.y - meView.avatar.location.y) <= 2,
              ),
              role: 'site',
            });
          }
        } else {
          bonus -= 0.5; // drawing via avatar delays board presence
        }
        break;
      default:
        break;
    }

    return { bonus, overrides: Object.keys(overrides).length ? overrides : undefined };
  }
}
