import type { Profile } from '../profiles';

export type TacticalTargetSnapshot =
  | {
      player: number;
      kind: 'Avatar';
      threat: number;
      life: number;
    }
  | {
      player: number;
      kind: 'Unit';
      threat: number;
      remainingHp: number;
    };

export type TacticalDamageOptions = {
  amount: number;
  sourceLethal?: boolean;
  forcedFight?: boolean;
  sourceRemainingHp?: number;
  sourceStrike?: number;
  targetStrike?: number;
  targetHasLethal?: boolean;
};

export function tacticalWeights(profile: Profile): {
  kill: number;
  removal: number;
  pressure: number;
  protect: number;
} {
  return {
    kill: Math.max(0.5, profile.weights.killValue ?? 1),
    removal: Math.max(0.5, profile.weights.removalValue ?? 1),
    pressure: Math.max(0.25, profile.weights.siteDamageThisTurn ?? 0.5),
    protect: Math.max(0.25, profile.weights.protectAvatar ?? 0.5),
  };
}

// MANUAL GUIDE: Rank damage targets without actually dealing damage. The live
// game supplies target health and threat, and this function weighs a possible
// kill, friendly fire, and retaliation to help the AI choose.
export function scoreDamageOpportunityFromSnapshot(
  profile: Profile,
  actingPlayer: number,
  target: TacticalTargetSnapshot,
  opts: TacticalDamageOptions,
): number {
  const weights = tacticalWeights(profile);
  const friendly = target.player === actingPlayer;

  if (target.kind === 'Avatar') {
    const life = Math.max(0, target.life ?? 0);
    const lethal = opts.amount >= life && life > 0;
    let score = weights.pressure * (3 + opts.amount) + target.threat * 0.2;
    if (lethal) score += 100;
    if (friendly) score = -score * 3;
    return score;
  }

  const hp = Math.max(0, target.remainingHp ?? 0);
  const lethal = !!opts.sourceLethal || opts.amount >= hp;
  let score = lethal
    ? (4 + target.threat) * weights.kill
    : Math.min(1, hp > 0 ? opts.amount / hp : 1) * (1.5 + target.threat * 0.25) * weights.removal;

  if (friendly) {
    return -(score + target.threat * weights.protect);
  }

  if (opts.forcedFight) {
    const sourceHp = Math.max(0, opts.sourceRemainingHp ?? 0);
    const sourceStrike = Math.max(0, opts.sourceStrike ?? 0);
    const targetStrike = Math.max(0, opts.targetStrike ?? 0);
    const sourceKillsTarget = lethal || sourceStrike >= hp;
    const targetKillsSource = !!opts.targetHasLethal || targetStrike >= sourceHp;
    if (sourceKillsTarget) score += 2 * weights.kill;
    if (targetKillsSource && !sourceKillsTarget) score -= 8 * weights.protect;
    else if (targetKillsSource) score -= 2 * weights.protect;
  }

  return score;
}

export function chooseBestTacticalTargetIndex(
  profile: Profile,
  actingPlayer: number,
  targets: TacticalTargetSnapshot[],
  scoreFor: (target: TacticalTargetSnapshot, index: number) => TacticalDamageOptions,
): number {
  if (targets.length === 0) return -1;
  let bestIndex = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    const score = scoreDamageOpportunityFromSnapshot(profile, actingPlayer, target, scoreFor(target, index));
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }
  return bestIndex;
}
