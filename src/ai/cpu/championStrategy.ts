import type { CardInfo, GameState, Location, PlayerID, PlayerView, Threshold } from '../types';
import type { Profile } from '../profiles';

// MANUAL GUIDE: Shared AI strategy scores for draw piles, threshold coverage,
// board locations, and combat. Both the simulator and live CPU helpers reuse
// these scores; change profile weights for a preference specific to one style.
const ELEMENTS = ['air', 'earth', 'fire', 'water'] as const;
type ElementKey = (typeof ELEMENTS)[number];

export type DrawDeckScores = {
  atlas: number;
  spellbook: number;
};

// A draw-step warning, not a projected Death Blow. Tapped enemies can ready
// before attacking next turn. Only count positive-power pieces in basic
// melee reach in the same region; don't infer a spell, projectile, or jump.
export function exposedToVisibleStrike(me:PlayerView, opponent?:PlayerView):boolean {
  if(!opponent)return false;
  const here=me.avatar.location;
  const distance=(p:Location)=>p.region===here.region?Math.abs(here.x-p.x)+Math.abs(here.y-p.y):Infinity;
  const attackers=[...opponent.units.map(u=>({at:u.location,power:u.power??0})),
    {at:opponent.avatar.location,power:opponent.avatar.baseAttack??0}];
  const threat=attackers.filter(a=>a.power>0&&distance(a.at)<=1);
  if(!threat.length)return false;
  // A ready ally already here can contest one attack. Do not assume an
  // unverified long-distance defender can rescue the Avatar.
  const guards=me.units.filter(u=>u.canTapForAbilities&&distance(u.location)===0).length;
  const exposed=threat.map(a=>a.power).sort((a,b)=>b-a).slice(guards);
  return exposed.length>0 && (me.avatar.deathsDoor===true || exposed.reduce((sum,p)=>sum+p,0)>=Math.max(1,me.avatar.life));
}

export type BoardLocationContext = {
  location: Pick<Location, 'x' | 'y'>;
  grid: { width: number; height: number };
  enemyAvatar?: Pick<Location, 'x' | 'y'> | null;
  ownAvatar?: Pick<Location, 'x' | 'y'> | null;
  ownDomain?: Array<Pick<Location, 'x' | 'y'>>;
  enemyUnits?: Array<Pick<Location, 'x' | 'y'>>;
  avatarThreatened?: boolean;
  role?: 'site' | 'summon' | 'move';
};

export type CardDeploymentContext = {
  card: CardInfo;
  handSize: number;
  unitCount: number;
  manaAvailable: number;
  enemyUnitCount: number;
  turn: number;
};

const valueAt = (threshold: Threshold | undefined, key: ElementKey): number =>
  Math.max(0, threshold?.[key] ?? 0);

export function thresholdDeficit(required: Threshold | undefined, available: Threshold | undefined): number {
  return ELEMENTS.reduce(
    (sum, key) => sum + Math.max(0, valueAt(required, key) - valueAt(available, key)),
    0,
  );
}

export function addThresholds(left: Threshold | undefined, right: Threshold | undefined): Threshold {
  const result: Threshold = {};
  for (const key of ELEMENTS) {
    const total = valueAt(left, key) + valueAt(right, key);
    if (total > 0) result[key] = total;
  }
  return result;
}

export function thresholdCoverageScore(
  hand: CardInfo[],
  available: Threshold | undefined,
): number {
  if (hand.length === 0) return 0;
  let score = 0;
  for (const card of hand) {
    const deficit = thresholdDeficit(card.threshold, available);
    if (deficit === 0) score += 1 + Math.min(3, card.cost ?? 0) * 0.1;
    else score -= Math.min(3, deficit) * 0.35;
  }
  return score / hand.length;
}

export function scoreThresholdSite(
  siteThreshold: Threshold | undefined,
  hand: CardInfo[],
  available: Threshold | undefined,
): number {
  const after = addThresholds(available, siteThreshold);
  let deficitReduction = 0;
  let newlyPlayable = 0;
  for (const card of hand) {
    const beforeDeficit = thresholdDeficit(card.threshold, available);
    const afterDeficit = thresholdDeficit(card.threshold, after);
    deficitReduction += Math.max(0, beforeDeficit - afterDeficit);
    if (beforeDeficit > 0 && afterDeficit === 0) {
      newlyPlayable += 1 + Math.min(6, card.cost ?? 0) * 0.15;
    }
  }
  const diversity = ELEMENTS.filter(key => valueAt(siteThreshold, key) > 0).length;
  return deficitReduction * 0.9 + newlyPlayable * 2.4 + diversity * 0.15;
}

/** Both the normal decision and the CPU recovery path must value a draw
 * from the same seat's observation. Use pile sizes, never unknown identities. */
export function scoreObservedDraw(state:GameState,seat:PlayerID,profile:Profile,
  fallback={atlas:0,spellbook:0}):DrawDeckScores {
  const me=state.players[seat];
  return scoreDrawDeckChoice({
    turn:state.turn, sitesInPlay:me.sites.length, atlasInHand:me.hand.atlas.length,
    spellbookInHand:me.hand.spellbook.map(id=>me.handInfo?.[id]??state.cardIndex?.[id])
      .filter((c):c is CardInfo=>!!c),
    thresholds:me.thresholdsAvailable,manaAvailable:me.manaAvailable,
    atlasRemaining:me.library?.atlas.length??fallback.atlas,spellbookRemaining:me.library?.spellbook.length??fallback.spellbook,
    outlook:{profile,canTapForSite:!me.avatar.tapped,exposed:exposedToVisibleStrike(me,
      Object.values(state.players).find(p=>p.id!==seat))},
  });
}

export function scoreDrawDeckChoice(input: {
  turn: number;
  sitesInPlay: number;
  atlasInHand: number;
  spellbookInHand: CardInfo[];
  thresholds: Threshold | undefined;
  manaAvailable?: number;
  atlasRemaining?: number;
  spellbookRemaining?: number;
  outlook?:{profile:Profile;canTapForSite:boolean;exposed:boolean};
}): DrawDeckScores {
  const {
    turn,
    sitesInPlay,
    atlasInHand,
    spellbookInHand,
    thresholds,
    manaAvailable = 0,
    atlasRemaining = 1,
    spellbookRemaining = 1,
  } = input;
  let atlas = atlasRemaining > 0 ? 1 : Number.NEGATIVE_INFINITY;
  let spellbook = spellbookRemaining > 0 ? 1 : Number.NEGATIVE_INFINITY;

  const expectedDomain = Math.min(4, Math.max(1, Math.ceil(turn / 2)));
  if (sitesInPlay < expectedDomain) atlas += (expectedDomain - sitesInPlay) * 1.1;
  if (atlasInHand === 0) atlas += 1.1;
  else spellbook += Math.min(1.4, atlasInHand * 0.45);

  const totalDeficit = spellbookInHand.reduce(
    (sum, card) => sum + Math.min(3, thresholdDeficit(card.threshold, thresholds)),
    0,
  );
  const playable = spellbookInHand.filter(card =>
    thresholdDeficit(card.threshold, thresholds) === 0 && (card.cost ?? 0) <= manaAvailable,
  ).length;

  if (spellbookInHand.length === 0) spellbook += 2.2;
  else if (spellbookInHand.length <= 2) spellbook += 1;
  if (totalDeficit > 0) atlas += Math.min(2.4, totalDeficit * 0.45);
  if (playable > 0) spellbook += Math.min(1.2, playable * 0.35);
  if (sitesInPlay >= 4 && atlasInHand >= 1) spellbook += 1.25;

  // Look for the *next* mana breakpoint in cards already held. An Atlas is
  // valuable to Ramp when a site would fund a play, less so to a profile
  // with a playable tempo card or a preference for hand advantage. Don't
  // assume an unknown site provides a particular threshold or bonus mana.
  const outlook=input.outlook;
  if(outlook){
    const siteDrawCouldAddMana=outlook.canTapForSite && atlasInHand===0;
    const unlocks=siteDrawCouldAddMana && spellbookInHand.some(card=>
      card.cost===manaAvailable+1 && thresholdDeficit(card.threshold,thresholds)===0);
    if(unlocks){
      atlas+=outlook.profile.weights.thresholdProgress??0;
      if(playable>0)spellbook+=(outlook.profile.weights.handAdvantage??0)*0.5;
    }

    if(outlook.exposed && manaAvailable>0){
      // A minion without Charge isn't an automatic rescue. Only give a
      // potential site draw credit for unlocking a *known* interaction:
      // e.g. removal or an immediate attacker. Never inspect either deck.
      const reactive=(card:CardInfo)=>{
        const tags=new Set(deriveStrategicTags(card.text,card.tags));
        // Unit text like "Movement +1" also carries the broad reposition
        // tag; that does not turn a summoning-sick body into an answer.
        return (card.type==='magic' && (tags.has('removal')||tags.has('disruption')||tags.has('reposition')))||
          (card.type==='minion' && card.keywords?.some(word=>/^charge$/i.test(word)));
      };
      const answerInHand=spellbookInHand.filter(reactive);
      const readyAnswer=answerInHand.some(card=>(card.cost??0)<=manaAvailable && thresholdDeficit(card.threshold,thresholds)===0);
      const siteMayEnableAnswer=siteDrawCouldAddMana && answerInHand.some(card=>
        (card.cost??0)<=manaAvailable+1 && thresholdDeficit(card.threshold,thresholds)<=1);
      if(!readyAnswer && !siteMayEnableAnswer)spellbook+=3+(outlook.profile.weights.protectAvatar??0);
    }
  }

  return { atlas, spellbook };
}

const manhattan = (a: Pick<Location, 'x' | 'y'>, b: Pick<Location, 'x' | 'y'>): number =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function scoreBoardLocation(context: BoardLocationContext): number {
  const {
    location,
    grid,
    enemyAvatar,
    ownAvatar,
    ownDomain = [],
    enemyUnits = [],
    avatarThreatened = false,
    role = 'move',
  } = context;
  const center = { x: (grid.width - 1) / 2, y: (grid.height - 1) / 2 };
  const maxCenterDistance = Math.max(1, center.x + center.y);
  let score = (1 - manhattan(location, center) / maxCenterDistance) * 1.25;

  if (enemyAvatar) {
    const maxDistance = Math.max(1, grid.width + grid.height - 2);
    score += (1 - manhattan(location, enemyAvatar) / maxDistance) * (role === 'site' ? 0.75 : 1.25);
  }

  const adjacentDomain = ownDomain.filter(site => manhattan(site, location) === 1).length;
  if (role === 'site') score += Math.min(1.5, adjacentDomain * 0.75);
  else if (adjacentDomain > 0) score += 0.35;

  if (avatarThreatened && ownAvatar) {
    score += Math.max(0, 3 - manhattan(location, ownAvatar)) * 0.9;
  }
  const adjacentEnemies = enemyUnits.filter(unit => manhattan(unit, location) <= 1).length;
  if (avatarThreatened && role === 'summon') score += adjacentEnemies * 0.45;

  return score;
}

export function deriveStrategicTags(text: string | undefined, existing: string[] = []): string[] {
  const source = `${text ?? ''}`.toLowerCase();
  const tags = new Set(existing.map(tag => tag.toLowerCase()));
  const match = (tag: string, pattern: RegExp) => {
    if (pattern.test(source)) tags.add(tag);
  };
  match('draw', /\bdraw\b|return .* to (?:your|its owner'?s) hand/);
  match('removal', /destroy|banish|bury|kill|deal[s]? \d+ damage|damage to (?:each|all)/);
  match('disruption', /silence|disable|discard|loses? all abilities|cannot/);
  match('aura-answer', /destroy target aura|dispel|target aura/);
  match('reposition', /move|pull|push|teleport|swap|grapple/);
  match('area-effect', /each (?:unit|minion)|all (?:units|minions)|row|column|nearby/);
  match('resilient', /cannot be destroyed|immune|armor|returns? to|may not be/);
  match('card-advantage', /draw (?:two|2|three|3)|return .* from .*cemetery|summon .*cemetery/);
  match('finisher', /double strike|lethal|attack .* avatar|damage to .* avatar/);
  return [...tags];
}

export function scoreCardDeployment(context: CardDeploymentContext): number {
  const { card, handSize, unitCount, manaAvailable, enemyUnitCount, turn } = context;
  const cost = Math.max(0, card.cost ?? 0);
  const power = Math.max(0, card.power ?? 0);
  const tags = new Set(deriveStrategicTags(undefined, card.tags));
  let score = 0;

  if (card.type === 'minion') {
    score += power * 0.55 + (cost > 0 ? power / cost : power) * 0.7;
    if (unitCount === 0) score += 1.5;
    if (power >= 5) score += 1.2;
    if ((card.keywords ?? []).some(keyword => /airborne|stealth|voidwalk|ranged/i.test(keyword))) score += 0.7;
    if ((card.keywords ?? []).some(keyword => /lethal/i.test(keyword))) score += enemyUnitCount > 0 ? 0.9 : 0.2;
  } else if (card.type === 'aura' || card.type === 'artifact') {
    score += 1.2 + Math.min(1.5, unitCount * 0.3);
  } else {
    score += 0.8;
  }

  if (tags.has('removal')) score += enemyUnitCount > 0 ? 2.2 : -0.8;
  if (tags.has('area-effect')) score += Math.max(-0.5, (enemyUnitCount - unitCount) * 0.8);
  if (tags.has('draw')) score += handSize <= 3 ? 1.8 : 0.5;
  if (tags.has('card-advantage')) score += 1.5;
  if (tags.has('disruption')) score += enemyUnitCount > 0 ? 0.9 : 0;
  if (tags.has('aura-answer')) score += 0.9;
  if (tags.has('reposition')) score += enemyUnitCount > 0 ? 0.7 : 0.1;
  if (tags.has('resilient')) score += 0.8;
  if (tags.has('finisher') && turn >= 5) score += 1;

  const committingLastCard = handSize <= 1;
  const alreadyDeveloped = unitCount >= 3;
  const lowImpactBody = card.type === 'minion' && power <= 3;
  if (committingLastCard && alreadyDeveloped && lowImpactBody && !tags.has('resilient')) score -= 2.4;
  if (cost > manaAvailable) score -= 100;
  else score += Math.min(cost, manaAvailable) * 0.12;
  return score;
}

export function scoreCombatExchange(input: {
  attackerPower: number;
  attackerHp: number;
  targetPower: number;
  targetHp: number;
  targetThreat: number;
  attackerHasLethal?: boolean;
  targetHasLethal?: boolean;
}): number {
  const attackerKills = !!input.attackerHasLethal || input.attackerPower >= input.targetHp;
  const targetKills = !!input.targetHasLethal || input.targetPower >= input.attackerHp;
  let score = input.targetThreat * (attackerKills ? 1 : 0.2);
  if (attackerKills) score += 3;
  if (targetKills) score -= attackerKills ? 2 : 7;
  if (!attackerKills && !targetKills) score -= 0.4;
  return score;
}
