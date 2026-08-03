import { describe, expect, it } from 'vitest';
import { AggroProfile } from '../profiles/AggroProfile';
import { ControlProfile } from '../profiles/ControlProfile';
import {
  chooseBestTacticalTargetIndex,
  scoreDamageOpportunityFromSnapshot,
  type TacticalTargetSnapshot,
} from './tacticalScoring';

describe('tacticalScoring', () => {
  it('prefers a lethal forced-fight hook target', () => {
    const targets: TacticalTargetSnapshot[] = [
      { player: 1, kind: 'Unit', threat: 5, remainingHp: 2 },
      { player: 1, kind: 'Unit', threat: 2, remainingHp: 5 },
    ];

    const picked = chooseBestTacticalTargetIndex(AggroProfile, 2, targets, () => ({
      amount: 3,
      forcedFight: true,
      sourceRemainingHp: 4,
      sourceStrike: 3,
      targetStrike: 2,
      targetHasLethal: false,
    }));

    expect(picked).toBe(0);
  });

  it('penalizes rolling-boulder lines that crush allies', () => {
    const enemyLineScore =
      scoreDamageOpportunityFromSnapshot(AggroProfile, 2, { player: 1, kind: 'Unit', threat: 4, remainingHp: 2 }, { amount: 4 }) +
      scoreDamageOpportunityFromSnapshot(AggroProfile, 2, { player: 1, kind: 'Unit', threat: 3, remainingHp: 2 }, { amount: 4 });

    const mixedLineScore =
      scoreDamageOpportunityFromSnapshot(AggroProfile, 2, { player: 1, kind: 'Unit', threat: 4, remainingHp: 2 }, { amount: 4 }) +
      scoreDamageOpportunityFromSnapshot(AggroProfile, 2, { player: 2, kind: 'Unit', threat: 4, remainingHp: 2 }, { amount: 4 });

    expect(enemyLineScore).toBeGreaterThan(mixedLineScore);
    expect(mixedLineScore).toBeLessThan(enemyLineScore);
  });

  it('prefers the best enemy on a stacked ranged tile and avoids friendly fire', () => {
    const targets: TacticalTargetSnapshot[] = [
      { player: 2, kind: 'Unit', threat: 3, remainingHp: 1 },
      { player: 1, kind: 'Unit', threat: 6, remainingHp: 1 },
      { player: 1, kind: 'Unit', threat: 2, remainingHp: 5 },
    ];

    const picked = chooseBestTacticalTargetIndex(ControlProfile, 2, targets, () => ({
      amount: 3,
    }));

    expect(picked).toBe(1);
  });

  it('lets aggro value avatar pressure far more than control', () => {
    const avatarTarget: TacticalTargetSnapshot = {
      player: 1,
      kind: 'Avatar',
      threat: 6,
      life: 8,
    };

    const aggroScore = scoreDamageOpportunityFromSnapshot(AggroProfile, 2, avatarTarget, {
      amount: 3,
    });
    const controlScore = scoreDamageOpportunityFromSnapshot(ControlProfile, 2, avatarTarget, {
      amount: 3,
    });

    expect(aggroScore).toBeGreaterThan(controlScore);
  });

  it('values a clear enemy Flamecaller lane and rejects a friendly-fire lane', () => {
    const enemyAvatar = scoreDamageOpportunityFromSnapshot(
      AggroProfile,
      2,
      { player: 1, kind: 'Avatar', threat: 7, life: 12 },
      { amount: 3 },
    );
    const alliedBlocker = scoreDamageOpportunityFromSnapshot(
      AggroProfile,
      2,
      { player: 2, kind: 'Unit', threat: 4, remainingHp: 3 },
      { amount: 3 },
    );

    expect(enemyAvatar).toBeGreaterThan(0);
    expect(alliedBlocker).toBeLessThan(0);
    expect(enemyAvatar).toBeGreaterThan(alliedBlocker);
  });
});
