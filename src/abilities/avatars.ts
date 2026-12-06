// src/abilities/avatars.ts
// MANUAL GUIDE: Look up an Avatar's ability hooks by card name here. The
// implementations are in impl.generated.ts; App.tsx decides when to call
// each hook and provides the helpers that act on the live game.

export type AbilityCtx = {
  state: any;                 // your real Game object
  pid: any;                   // PlayerId
  // Pass the complete list of units the Magic actually chooses, not all units
  // it subsequently affects. The host ties this notification to this cast.
  chooseUnits?: (units: readonly ({id:string}|string)[], liveState?: any) => void;
  // Optional adapters to your engine (hook these to your own functions):
  drawSpell?: (pid: any, n?: number) => void;
  randomUnitAtLocation?: (siteId: any, exceptUnitId?: any) => any | null;
  spendMana?: (pid: any, n: number) => boolean;
  castCopyOfSpellFromGY?: (pid: any, originalCard: any) => void;
  castFireballFromSiteCard?: (pid: any, siteCard: any) => void;
  applyCostModifier?: (pred: (card: any) => boolean, delta: number, scope: 'turn'|'one') => void;
};

export type AvatarAbility = {
  name: string;
  // lifecycle / passives:
  onSetup?: (ctx: AbilityCtx) => void;
  onTurnStart?: (ctx: AbilityCtx) => void;
  onAttackKill?: (ctx: AbilityCtx, killer: any, victim: any) => void;
  onCardCast?: (ctx: AbilityCtx, card: any) => void;
  beforeCardResolve?: (ctx: AbilityCtx, card: any) => Promise<(() => void) | undefined>;
  onCosting?: (ctx: AbilityCtx, card: any, baseCost?: number) => number;
  powerBonus?: (ctx: AbilityCtx) => number;

  // taps / once-per-turn:
  tapPrimary?: (ctx: AbilityCtx) => void;   // “Tap → Play or draw a site.” (most Avatars)
  tapSecondary?: (ctx: AbilityCtx) => void; // Avatar-specific second tap (if any)
  activate?: (ctx: AbilityCtx) => boolean | Promise<boolean>; // Other activated ability costs
  oncePerTurn?: (ctx: AbilityCtx) => void;  // Air move, Dragonlord ability copy, etc.
};

const abilities: Record<string, AvatarAbility> = {};

// The implementation object is generated and kept separate:
import { allAvatarAbilities } from './impl.generated';

for (const [k, v] of Object.entries(allAvatarAbilities)) abilities[k] = v;

export function getAvatarAbility(name: string): AvatarAbility | undefined {
  return abilities[name];
}

export function registerAllAvatars(): void {
  // Intentionally a no-op; importing impl.generated registers everything in-memory.
  // Keep for potential future side effects.
}
