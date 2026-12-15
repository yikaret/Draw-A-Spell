/**
 * Data-driven spell registry and runtime entrypoints.
 * - Registry keyed by `code` (e.g., 'LIGHTNING_BOLT').
 * - `getSpellAbility(code)` for runtime targeting gates in App.
 * - `runSpell(g, pid, card, params)` to execute.
 * - `provideSpellHostHelpers(...)` lets App inject its existing helpers
 *    (castLightningBolt, castEarthquake, castBrowse) without importing App here.
 */

import type { AbilityCtx } from './avatars';
import type { Unit } from '../App';

export type SpellTargeting = 'none' | 'click-tile' | 'click-unit';
export type DeclaredBuryTarget = { kind: 'unit' | 'artifact'; id: string };
export type SwapLocation = { x: number; y: number; region: 'surface' | 'underground' | 'underwater' | 'void' };
export type SwapDestination = SwapLocation & { rotations?: number; footprint?: SwapLocation[] };
export type DeclaredSwapExchange = {
  firstKey: string;
  secondKey: string;
  firstDestination: SwapDestination;
  secondDestination: SwapDestination;
};

export type SpellParams =
  | { kind: 'immediate'; casterId?: string; holyNovaWard?: {kind:'unit'|'site';id:string;location?:SwapLocation}|null; declaredKissTarget?: string; declaredX?: number; declaredDirection?: 'N' | 'S' | 'E' | 'W'; burningHandsDirections?: readonly ['N' | 'S' | 'E' | 'W', 'N' | 'S' | 'E' | 'W'] }
  | {
      kind: 'click';
      x: number;
      y: number;
      targetRegion?: 'surface' | 'underground' | 'underwater' | 'void';
      casterId?: string;
      declaredUnitTargets?: string[];
      meteorSites?: string[];
      declaredDisintegrateId?: string;
      declaredArtifactId?: string;
      declaredFreezeTargetId?: string;
      declaredDisplaceKey?: string;
      declaredBuryTarget?: DeclaredBuryTarget;
      declaredAlkahestSiteId?: string;
      declaredBoilSiteId?: string;
      declaredCaveInSiteId?: string;
      declaredCraterizeSiteId?: string;
      declaredDredgeSiteId?: string;
      declaredExhumeSiteId?: string;
      declaredExtinguishSiteId?: string;
      declaredDivineLanceSiteId?: string;
      swapExchange?: DeclaredSwapExchange;
    };

// Permission belongs to this storyline item, never a global flag that could
// leak into a nested cast with its own access decision.
type MagicAbilityCtx = AbilityCtx & { declaredCemeteryAccess?: boolean };
type SpellCastLifecycle = {
  cemeteryAccess?: () => boolean | undefined;
  declarationLegal?: () => boolean;
  beforeResolve: () => Promise<(() => void) | undefined>;
  /** An interruption can remove the source of a committed cast. */
  sourceRemains?: () => boolean;
  /** Do not undo a cast after its announced reactions have already resolved. */
  alreadyAnnounced?: () => boolean;
};

export type SpellAbility = {
  code: string; // e.g., 'LIGHTNING_BOLT'
  targeting: SpellTargeting;
  canCast?(ctx: AbilityCtx, card: unknown): boolean;
  resolve(ctx: MagicAbilityCtx, params: SpellParams): void | boolean | Promise<void | boolean>;
};

// ---------------- Registry ----------------

const REGISTRY = new Map<string, SpellAbility>();

export function registerSpell(ability: SpellAbility): void {
  REGISTRY.set(ability.code, ability);
}

export function registerSpells(abilities: readonly SpellAbility[]): void {
  for (const a of abilities) REGISTRY.set(a.code, a);
}

export function getSpellAbility(code: string): SpellAbility | undefined {
  // Compatibility with decks saved before accent-safe spell-code generation.
  return REGISTRY.get(code === 'SJAELSTR_M' ? 'SJAELSTROM' : code);
}

// -------------- Host helper injection --------------

// …existing imports & types…

export type SpellHostHelpers = {
  unitTargetLabels?: (g: AbilityCtx['state'], units: readonly Unit[]) => string[];
  observeVindictiveSites?: (g:any,pid:1|2)=>(()=>void)|undefined;
  updateUnitControlGrant?: (g:any,unit:any,pid:1|2|null,tag:string)=>boolean;
  freezeNearby?: (g:any, source:any, enemiesOnly:boolean, title:string)=>number;
  cannotModifyUnit?: (g:any, unit:any)=>boolean;
  shapeshiftCanChangeUnit?: (g:any, pid:1|2, unit:any)=>boolean;
  applyGeyserFlood?: (g:any,pid:any,site:any,x:number,y:number)=>void;
  razeScorchedSites?: (g:any,pid:any,sites:Array<{id:string;x:number;y:number}>)=>void;
  openMagicChoices?: (g: AbilityCtx['state'], pid: AbilityCtx['pid'], cardName: string, params: SpellParams) => AbilityCtx['chooseUnits'];
  castLightningBolt: (g: any, pid: any, x: number, y: number) => boolean | void | Promise<boolean | void>;
  castEarthquake:   (g: any, pid: any, x: number, y: number) => void | boolean | Promise<boolean>;
  castBrowse:       (g: any, pid: any, n?: number, keep?: number) => void;
  castCraterize?:   (g: any, pid: any, x: number, y: number, declaredSiteId?: string) => Promise<boolean>;
  handleSiteDestroyed?: (g: any, site: any, x: number, y: number) => void;
  chooseRandomOutcome?: (g: AbilityCtx['state'], opts: {
    count: number;
    context?: string;
    labels?: string[];
    controllerPid?: AbilityCtx['pid'];
  }) => number | Promise<number>;
  selectOne?: (opts: {
    title: string;
    message?: string;
    options: Array<{ label: string; value: number }>;
    allowCancel?: boolean;
    cancelLabel?: string;
  }) => Promise<number | null>;
  selectOneForPid?: (pid: AbilityCtx['pid'], opts: {
    title: string;
    message?: string;
    options: Array<{ label: string; value: number }>;
    allowCancel?: boolean;
    cancelLabel?: string;
  }) => Promise<number | null>;
  selectMany?: (opts: {
    title: string;
    message?: string;
    options: Array<{ label: string; value: number }>;
    initialSelected?: number[];
    allowEmpty?: boolean;
    confirmLabel?: string;
    cancelLabel?: string;
  }) => Promise<number[] | null>;
  promptText?: (opts: {
    title: string;
    message?: string;
    defaultValue?: string;
    placeholder?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    allowEmpty?: boolean;
  }) => Promise<string | null>;
  requestGameSync?: () => void;
  getCarriedArtifacts?: (g: any, unit: any) => any[];
  forceDropArtifacts?: (g: any, unit: any) => number;
  isSiteWater?: (g: any, site: any, x: number, y: number) => boolean;
  healAvatarLife?: (g: any, pid: AbilityCtx['pid'], amount: number) => number;
  modifiedHealing?: (g:any,amount:number)=>number;
  drawCards?: (g: any, pid: AbilityCtx['pid'], count: number, title: string) => Promise<number>;
  drawFromDeck?: (g: any, pid: AbilityCtx['pid'], deck: 'atlas' | 'spells', count: number) => number;
  canSeeStealth?: (g: any, unit: any) => boolean;
  adjacentCoords?: (g: any, x: number, y: number) => [number, number][];
  casterPosition?: (g: any, pid: AbilityCtx['pid']) => { x: number; y: number; region: string } | null;
  fightUnits?: (g: any, attacker: any, defender: any) => void;
  canTakeStep?: (g: any, unit: any, x: number, y: number, region: string) => boolean;
  prepareWhirlingBlades?: (g: any, pid: AbilityCtx['pid'], unit: any) => void;
  strikePower?: (g: any, unit: any) => number;
  destroyCarriedArtifact?: (g: any, unit: any, artifact: any) => boolean;

  // Optional engine helpers (already present in your file)
  unitArrayAtRegion?: (g: any, x: number, y: number, region: any) => any[];
  unitOccupiesRegionsSafely?: (g: any, unit: any) => boolean;
  enforceUnitRegionSurvival?: (g: any, unit: any, source: string) => void;
  tapUnitInRealm?: (g: any, unit: any) => void;
  forceSubmergeUnit?: (g: any, unit: any) => boolean;
  submergeArtifactsAt?: (g:any,x:number,y:number)=>number;
  cellOf?:             (g: any, x: number, y: number) => any;
  inside?:             (g: any, x: number, y: number) => boolean;
  damageUnit?:         (g: any, u: any, amount: number, opts?: { sourceElement?: string; sourceUnit?: any; isRangedStrike?: boolean; lethal?: boolean }) => void;
  withSimultaneousDamage?: (g: any, effect: () => void) => void;
  majorExplosionTargetAllowed?: (g: any, pid: any, x: number, y: number) => boolean;
  availableMana?:      (g: any, pid: AbilityCtx['pid']) => number;
  spendMana?:          (g: any, pid: AbilityCtx['pid'], amount: number) => void;
  gainMana?:           (g: any, pid: AbilityCtx['pid'], amount: number) => void;

  // NEW: expose Fireball projectile launcher to the registry
  fireballProjectile: (
    g: any,
    pid: any,
    from: { x: number; y: number; region: any },
    dir: 'N' | 'S' | 'E' | 'W',
    shooter?: any,
  ) => void;
  shootCustomProjectile?: (
    g: any,
    payload: {
      from: { x: number; y: number; region: any };
      dir: 'N' | 'S' | 'E' | 'W';
      amount: number;
      label?: string;
      opts?: {
        shooter?: any;
        sourceUnit?: any;
        sourceSite?: any;
        sourceElement?: string;
        projectileStyle?: 'hook' | 'arrow' | 'fire' | 'lightning';
      };
    }
  ) => Promise<void> | void;
  emitProjectileFx?: (
    g: any,
    payload: {
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      style: 'hook' | 'arrow' | 'fire' | 'lightning';
      returnToSource?: boolean;
      hit?: boolean;
      pid?: number;
      cardName?: string;
      source?: 'combat' | 'spell' | 'effect' | 'unknown';
    }
  ) => void;

  grantUnitStealth?: (g: any, unit: any) => boolean;
  clearUnitStealth?: (g: any, unit: any, opts?: { permanent?: boolean; preserveGrant?: boolean }) => boolean;
  avatarQuestBlocksDepth?: (g: any, unit: any, region: any) => boolean;

  moveUnitTo?: (
    g: any,
    unit: any,
    x: number,
    y: number,
    region: any,
    opts?: { teleport?: boolean; sourceUnit?: any; sourceSite?: any; sourceAura?: any; sourceArtifact?: any; sourceMagic?: boolean },
  ) => boolean;

  // Optional: let spells refresh artifact passives after forced drops
  refreshUnitArtifactPassives?: (g: any, unit: any) => void;
  transformIntoPhysicalForm?: (g:any,unit:any,card:any,owner:1|2)=>void;
  strikeEachUnitSimultaneously?:(g:any,unit:any,targets:any[])=>void;
  resolveSnowball?:(g:any,pid:1|2,unit:any,dir:'N'|'S'|'E'|'W')=>void;
  resolveSleep?:(g:any,caster:any,target:any)=>boolean;
  resolveAdventureTargetSite?: (g: any, pid: any, x: number, y: number, materialize?: boolean) => any;
  summonFrogToken?: (g: any, pid: any, x: number, y: number, region: any) => boolean;
  onOpponentSeesCards?: (g: any, viewerPid: any, ownerPid: any, cards: any[]) => Promise<void>;
  openCemeteryForSearch?: (g: any, actor: 1 | 2, owner: 1 | 2, effect: string, declaredAccess?: boolean) => boolean | Promise<boolean>;
  spellbookSearchLimit?: (g: any, actor: 1 | 2) => number;
};

// …rest of spells.ts unchanged (getSpellAbility, registerSpells, provideSpellHostHelpers, etc.)

let HOST_HELPERS: SpellHostHelpers | null = null;
let CURRENT_RANDOM_CTX: AbilityCtx | null = null;

/** App.tsx calls this once (after defining the helpers) to avoid circular imports. */
export function provideSpellHostHelpers(h: SpellHostHelpers): void {
  HOST_HELPERS = h;
}

/** Used by implementations to access the injected helpers. */
export function getSpellHostHelpers(): SpellHostHelpers | null {
  return HOST_HELPERS;
}

export function getCurrentRandomCtx(): AbilityCtx | null {
  return CURRENT_RANDOM_CTX;
}

// -------------- Runner ----------------

// MANUAL GUIDE: Find the spell by its code, then run its registered effect.
// The calling cast flow in App.tsx owns payment, threshold checks, and moving
// the card between zones. Only true casts pass a lifecycle; raw effect
// copies do not trigger a cast. Roll back a pre-resolution reaction when the
// resolver returns false (the calling flow returns the card to its source).
// X is zero outside a cast. Keep its declared value off the physical card
// (no X leaks into the Spellbook/cemetery or gets recomputed after responses).
export const declaredSpellX=new WeakMap<object,number>();
export async function runSpell(
  g: AbilityCtx['state'],
  pid: AbilityCtx['pid'],
  card: { name: string; spellCode?: string },
  params: SpellParams,
  lifecycle?: SpellCastLifecycle,
): Promise<boolean> {
  let code = card.spellCode;
  if (!code && card.name) {
    code = card.name
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (code) (card as any).spellCode = code;
  }
  if (!code) {
    if ((import.meta as any)?.env?.DEV) {
      // eslint-disable-next-line no-console
      console.warn(`[spells] Missing spellCode on "${card.name}". App should set it via toSpellCode(name).`);
    }
    return false;
  }
  const ability = getSpellAbility(code);
  if (!ability) {
    if ((import.meta as any)?.env?.DEV) {
      // eslint-disable-next-line no-console
      console.warn(`[spells] Unregistered spell code "${code}" for card "${card.name}".`);
    }
    return false;
  }

  const ctx: MagicAbilityCtx = { state: g, pid };
  if (ability.canCast && !ability.canCast(ctx, card)) {
    return false;
  }
  ctx.chooseUnits=getSpellHostHelpers()?.openMagicChoices?.(g,pid,card.name,params);
  // These choices are declared (and validated by the casting host) before
  // interruptions. Resolve their cast triggers before applying the Magic.
  if(lifecycle && params.kind==='click'){
    if(params.declaredUnitTargets) ctx.chooseUnits?.(params.declaredUnitTargets);
    else if(params.declaredBuryTarget?.kind==='unit') ctx.chooseUnits?.([params.declaredBuryTarget.id]);
    else if(params.declaredFreezeTargetId || params.declaredDisintegrateId) ctx.chooseUnits?.([(params.declaredFreezeTargetId??params.declaredDisintegrateId)!]);
    else if(params.declaredDisplaceKey?.startsWith('unit:')) {
      const key=params.declaredDisplaceKey.slice(5);
      const end=key.lastIndexOf(':'); if(end>=0)ctx.chooseUnits?.([key.slice(0,end)]);
    }
  } else if(lifecycle && params.kind==='immediate' && params.declaredKissTarget)ctx.chooseUnits?.([params.declaredKissTarget]);
  if(code==='TWIST_OF_FATE')declaredSpellX.set(card,Math.abs((g.avatars[1]?.life??0)-(g.avatars[2]?.life??0)));
  const rollback = lifecycle ? await lifecycle.beforeResolve() : undefined;
  if(lifecycle?.declarationLegal?.()===false)return false;
  ctx.declaredCemeteryAccess = lifecycle?.cemeteryAccess?.();
  if (lifecycle?.sourceRemains?.() === false) return true;
  const previousRandomContext = CURRENT_RANDOM_CTX;
  CURRENT_RANDOM_CTX = ctx;
  const stack: Array<{ name: string; pid: AbilityCtx['pid'] }> =
    ((g as any)._spellDamageStack ?? ((g as any)._spellDamageStack = []));
  stack.push({ name: card.name, pid });
  const prevForced = (g as any)._forceMoveSourcePid;
  (g as any)._forceMoveSourcePid = pid;
  let success = false;
  const finishSites=getSpellHostHelpers()?.observeVindictiveSites?.(g,pid);
  try {
    const result = await ability.resolve(ctx, params);
    success = result !== false || lifecycle?.alreadyAnnounced?.() === true;
  } finally {
    CURRENT_RANDOM_CTX = previousRandomContext;
    stack.pop();
    if (prevForced === undefined) delete (g as any)._forceMoveSourcePid;
    else (g as any)._forceMoveSourcePid = prevForced;
    if (!success) rollback?.();
    finishSites?.();
  }
  return success;
}
