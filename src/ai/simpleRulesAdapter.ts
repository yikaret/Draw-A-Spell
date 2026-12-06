// src/ai/simpleRulesAdapter.ts
// MANUAL GUIDE: List candidate actions and predict their outcomes on a copied
// game view for the AI. This is not the live rules engine. Change shared rules
// in App.tsx and keep this model in step when they affect AI decisions.

import { RulesAdapter } from './rulesAdapter';
import { isUnknownCardSlot } from './observation';
import {
  Action,
  GameState,
  PlayerID,
  Target,
  Unit,
  Site,
  Avatar,
  Location,
  Threshold,
} from './types';

// -----------------------------
// Helpers
// -----------------------------
function clone<T>(x: T): T { return structuredClone ? structuredClone(x) : JSON.parse(JSON.stringify(x)); }

function otherPlayer(state: GameState, me: PlayerID): PlayerID {
  const ids = Object.keys(state.players);
  return ids.find(id => id !== me)!;
}

function locEq(a: Location, b: Location) { return a.x === b.x && a.y === b.y && a.region === b.region; }

function pushLog(next: GameState, line: string) {
  if (!next.log) next.log = [];
  next.log.push(line);
}

function setGameOver(next: GameState, winner: PlayerID | undefined, reason: string) {
  next.gameOver = { winner, reason };
  pushLog(next, `GAME OVER — ${reason}${winner ? ` | Winner: ${winner}` : ''}`);
}

function neighbors(state: GameState, loc: Location): Location[] {
  const n: Location[] = [
    { x: loc.x + 1, y: loc.y, region: loc.region },
    { x: loc.x - 1, y: loc.y, region: loc.region },
    { x: loc.x, y: loc.y + 1, region: loc.region },
    { x: loc.x, y: loc.y - 1, region: loc.region },
  ];
  return n.filter(p => p.x >= 0 && p.y >= 0 && p.x < state.grid.width && p.y < state.grid.height);
}

function locationHasSite(state: GameState, loc: Location): boolean {
  for (const p of Object.values(state.players)) {
    if (p.sites.some(s => locEq(s.location, loc) && s.controller)) return true;
  }
  return false;
}

function locationHasAnySite(state: GameState, loc: Location): boolean {
  return Object.values(state.players).some(player =>
    player.sites.some(site => site.location.x === loc.x && site.location.y === loc.y),
  );
}

function isUnitSlotFree(state: GameState, loc: Location): boolean {
  for (const p of Object.values(state.players)) {
    if (p.avatar && locEq(p.avatar.location, loc)) return false;
    if (p.units.some(u => locEq(u.location, loc))) return false;
  }
  return true;
}

function unitHasKeyword(u: Unit, keyword: string): boolean {
  return Array.isArray(u.keywords) && u.keywords.some(k => k.toLowerCase() === keyword);
}

function canUnitEnter(state: GameState, unit: Unit, loc: Location): boolean {
  const region = loc.region;
  if (region === unit.location.region) {
    if (region === 'surface') {
      return locationHasSite(state, loc);
    }
    if (region === 'underground') return unitHasKeyword(unit, 'burrowing');
    if (region === 'underwater') return unitHasKeyword(unit, 'submerge');
    if (region === 'void') return unitHasKeyword(unit, 'voidwalk');
  }
  return false;
}

function thresholdsMet(available: Threshold | undefined, required: Threshold | undefined): boolean {
  if (!required) return true;
  for (const key of ['air', 'earth', 'fire', 'water'] as (keyof Threshold)[]) {
    const need = required?.[key] ?? 0;
    if (need <= 0) continue;
    const have = available?.[key] ?? 0;
    if (have < need) return false;
  }
  return true;
}

// -----------------------------
// Minimal legality
// -----------------------------
function legalDraws(state: GameState, me: PlayerID): Action[] {
  if (state.phase !== 'start' || state.activePlayer !== me) return [];
  const f = state.turnFlags?.[me];
  if (f?.drewThisTurn) return []; // already drew this start phase

  // Only allow a draw if the corresponding library has cards
  const lib = state.players[me].library ?? { atlas: [], spellbook: [] };
  const acts: Action[] = [];
  if (lib.atlas.length > 0) acts.push({ type: 'Draw', deck: 'atlas' as const });
  if (lib.spellbook.length > 0) acts.push({ type: 'Draw', deck: 'spellbook' as const });
  return acts;
}

function legalSitePlays(state: GameState, me: PlayerID): Action[] {
  if (state.phase !== 'main' || state.activePlayer !== me) return [];
  const meView = state.players[me];
  const avatar = meView.avatar;
  if (!avatar || avatar.tapped) return [];
  const siteCardIds = meView.hand.atlas.filter(id => !isUnknownCardSlot(id));
  if (siteCardIds.length === 0) return [];

  const candidates: Location[] = [];
  const mustPlayOpeningSite = state.turnFlags?.[me]?.mustPlayOpeningSite === true;
  const hasSiteAtAvatar = meView.sites.some(s => locEq(s.location, avatar.location));
  if (mustPlayOpeningSite) {
    if (!hasSiteAtAvatar) candidates.push({ ...avatar.location });
  } else if (!hasSiteAtAvatar) {
    candidates.push({ ...avatar.location });
  }

  if (!mustPlayOpeningSite) {
    const anchors = [avatar.location, ...meView.sites.map(site => site.location)];
    for (const anchor of anchors) {
      for (const loc of neighbors(state, anchor)) {
        if (!locationHasAnySite(state, loc)) candidates.push(loc);
      }
    }
  }

  const uniqueCandidates = candidates.filter((candidate, index) =>
    candidates.findIndex(loc => locEq(loc, candidate)) === index,
  );
  return siteCardIds.flatMap(siteCardId => uniqueCandidates.map(loc => ({
      type: 'AvatarPlayOrDrawSite' as const,
      choice: 'play' as const,
      siteCardId,
      location: loc,
    })));
}

function legalCastMinions(state: GameState, me: PlayerID): Action[] {
  if (state.phase !== 'main' || state.activePlayer !== me) return [];
  const meView = state.players[me];
  if ((meView.sites ?? []).length === 0) return [];

  const handInfo = meView.handInfo ?? {};
  const infoLookup = state.cardIndex ?? {};
  const thresholds = meView.thresholdsAvailable;

  const actions: Action[] = [];
  for (const cardId of meView.hand.spellbook) {
    const info = handInfo[cardId] ?? infoLookup[cardId];
    if (!info || info.type !== 'minion') continue;
    const cost = info.cost ?? 0;
    if ((meView.manaAvailable ?? 0) < cost) continue;
    if (!thresholdsMet(thresholds, info.threshold)) continue;
    const keywords = new Set(info.keywords ?? []);
    const wantsUnderground = keywords.has('burrowing');
    const wantsUnderwater = keywords.has('submerge');
    const wantsVoid = keywords.has('voidwalk');

    const surfaceTargets: Location[] = [];
    for (const site of meView.sites) {
      const loc = site.location;
      if (!loc) continue;
      if (!isUnitSlotFree(state, loc)) continue;
      surfaceTargets.push({ ...loc });
    }

    const chosenTargets: Location[] = [];
    chosenTargets.push(...surfaceTargets);

    if (wantsUnderground) {
      // naive: allow same tile but marked underground
      for (const loc of surfaceTargets) {
        chosenTargets.push({ x: loc.x, y: loc.y, region: 'underground' });
      }
    }
    if (wantsUnderwater) {
      for (const loc of surfaceTargets) {
        chosenTargets.push({ x: loc.x, y: loc.y, region: 'underwater' });
      }
    }
    if (wantsVoid) {
      // simple heuristic: allow any empty tile (void region modeled as same grid)
      for (let y = 0; y < state.grid.height; y++) {
        for (let x = 0; x < state.grid.width; x++) {
          const loc = { x, y, region: 'void' as const };
          if (isUnitSlotFree(state, loc)) chosenTargets.push(loc);
        }
      }
    }

    if (chosenTargets.length === 0) continue;

    for (const target of chosenTargets) {
      actions.push({
        type: 'CastSpell' as const,
        casterId: meView.avatar.id,
        cardId,
        targets: [{ kind: 'location' as const, location: target }],
      });
    }
  }
  return actions;
}

// This fallback only knows ordinary one-step geometry; the live client
// replaces these roots with board-engine actions before searching. Never
// synthesize a melee attack on someone a second square beyond the destination.
function legalMovesAndAttacks(state: GameState, me: PlayerID): Action[] {
  if (state.phase !== 'main' || state.activePlayer !== me) return [];
  const p = state.players[me], foe = otherPlayer(state,me), enemies = state.players[foe];
  const av = p.avatar;
  const actors: Unit[] = [...p.units, {
    id:av.id,controller:me,cardId:av.id,tapped:av.tapped,canTapForAbilities:!av.tapped,
    power:av.baseAttack,location:av.location,
  }];
  const actions: Action[] = [];
  for (const u of actors) {
    if (u.tapped || !u.canTapForAbilities || (u.id===av.id && state.turnFlags?.[me]?.mustPlayOpeningSite)) continue;
    for (const to of [u.location,...neighbors(state,u.location)]) {
      const staying=locEq(to,u.location);
      if (!staying && !canUnitEnter(state,u,to)) continue;
      const move = {type:'MoveAndAttack' as const,unitId:u.id,path:[to]};
      if (!staying) actions.push(move);
      if (locEq(enemies.avatar.location,to)) actions.push({...move,attack:{kind:'avatar',playerId:foe}});
      for (const enemy of enemies.units) if (locEq(to,enemy.location) && !unitHasKeyword(enemy,'stealth') &&
        (!unitHasKeyword(enemy,'airborne') || unitHasKeyword(u,'airborne')))
        actions.push({...move,attack:{kind:'unit',unitId:enemy.id}});
      for(const site of enemies.sites) if(site.controller===foe && locEq(site.location,to))
        actions.push({...move,attack:{kind:'site',siteId:site.id}});
    }
  }
  return actions;
}

function legalEndTurn(state: GameState, me: PlayerID): Action[] {
  if (state.activePlayer !== me) return [];
  // Allow EndTurn during main (you can always pass)
  if (state.phase === 'main' || state.phase === 'start') {
    return [{ type: 'EndTurn' as const }];
  }
  return [];
}

// -----------------------------
// Minimal simulate
// -----------------------------
function drawOneCard(next: GameState, player: PlayerID, deck: 'atlas' | 'spellbook') {
  const p = next.players[player];
  if (!p.library) p.library = { atlas: [], spellbook: [] }; // safety
  const lib = p.library[deck];
  if (lib.length === 0) {
    // Decking: opponent wins (or draw if two-player both empty by rule—pick your rule)
    const opp = otherPlayer(next, player);
    setGameOver(next, opp, `Decked on ${deck} draw`);
    return;
  }
  const cardId = lib.shift()!;
  // Only an explicitly revealed top has a face. Its public type determines
  // the destination (a Magician can draw a Site from their Spellbook).
  const known = !isUnknownCardSlot(cardId) ? next.cardIndex?.[cardId] : undefined;
  p.hand[known ? (known.type === 'site' ? 'atlas' : 'spellbook') : deck].push(cardId);
  if (known) (p.handInfo ??= {})[cardId] = known;
  // mark draw for this turn
  if (!next.turnFlags) next.turnFlags = {};
  next.turnFlags[player] = { ...(next.turnFlags[player] ?? {}), drewThisTurn: true };
  pushLog(next, `${player} drew 1 from ${deck}`);
}

function tapAvatar(next: GameState, player: PlayerID) {
  next.players[player].avatar.tapped = true;
}

function placeSite(next: GameState, player: PlayerID, siteCardId: string, location: Location) {
  const p = next.players[player];
  // Remove from hand
  const idx = p.hand.atlas.indexOf(siteCardId);
  if (idx >= 0) p.hand.atlas.splice(idx, 1);
  if (p.handInfo) delete p.handInfo[siteCardId];
  const info = next.cardIndex?.[siteCardId];
  const thresholds = info?.threshold ?? {};
  // Create a simple site
  const newSite: Site = {
    id: `site-${siteCardId}`,
    controller: player,
    location,
    thresholds: { ...thresholds },
  };
  p.sites.push(newSite);
  if (
    next.turnFlags?.[player]?.mustPlayOpeningSite &&
    location.x === p.avatar.location.x && location.y === p.avatar.location.y
  ) {
    next.turnFlags[player] = {
      ...next.turnFlags[player],
      mustPlayOpeningSite: false,
    };
  }
  const manaNow = (p.manaAvailable ?? 0) + 1;
  p.manaAvailable = manaNow;
  if (thresholds) {
    const avail = { ...(p.thresholdsAvailable ?? {}) } as Threshold;
    for (const key of ['air', 'earth', 'fire', 'water'] as (keyof Threshold)[]) {
      const value = thresholds[key] ?? 0;
      if (value) {
        avail[key] = (avail[key] ?? 0) + value;
      }
    }
    p.thresholdsAvailable = avail;
  }
}

/** Forecast a single declared strike, never a terminal just because life hit
 * zero. The target is protected for the remainder of the turn it hits zero.
 * Siege is life loss, which cannot itself deliver a Death Blow. Defense,
 * replacements and interrupts are resolved only by the actual board engine. */
function projectCombat(next: GameState, me: PlayerID, action: Extract<Action,{type:'MoveAndAttack'}>) {
  const foe = otherPlayer(next,me), own = next.players[me], enemy = next.players[foe];
  const actor = own.avatar.id===action.unitId ? own.avatar : own.units.find(u=>u.id===action.unitId);
  if (!actor || actor.tapped) return;
  const to=action.path[action.path.length-1] ?? actor.location, attack=action.attack;
  const target = attack?.kind==='unit' ? enemy.units.find(u=>u.id===attack.unitId)
    : attack?.kind==='avatar' && attack.playerId===foe ? enemy.avatar : undefined;
  const site = attack?.kind==='site' ? enemy.sites.find(s=>s.id===attack.siteId && s.controller===foe) : undefined;
  // Explicit targets must still occupy the proposed battle location.
  if (attack && (!target && !site || !locEq((target ?? site)!.location,to))) return;
  actor.location = {...to}; actor.tapped=true;
  const power=(u:Unit|Avatar)=>Math.max(0,'life' in u ? u.baseAttack??0 : u.power??0);
  const deaths:PlayerID[]=[];
  const hit=(u:Unit|Avatar,n:number,lethal=false,lifeLoss=false)=>{
    if (n<=0) return;
    if ('life' in u) {
      if (u.deathsDoor || u.life===0) {
        if (!lifeLoss && !u.deathProofThisTurn) deaths.push(u.controller);
      } else {
        u.life=Math.max(0,u.life-n);
        if (!u.life) {u.deathsDoor=true;u.deathProofThisTurn=true;}
      }
    } else {
      u.remainingHealth = (u.remainingHealth ?? u.power ?? 0)-n;
      if (u.remainingHealth<=0 || lethal) {
        const owner=next.players[u.controller]; owner.units=owner.units.filter(token=>token.id!==u.id);
      }
    }
  };
  if (site) { hit(enemy.avatar,power(actor),false,true); return; }
  if (!target) return;
  const strike=power(actor),counter=power(target);
  hit(target,strike,!('life' in actor) && unitHasKeyword(actor,'lethal'));
  hit(actor,counter,!('life' in target) && unitHasKeyword(target,'lethal'));
  if (deaths.length) setGameOver(next,deaths.length===2 ? undefined : otherPlayer(next,deaths[0]),'Death Blow');
}

function passToNextPhaseOrPlayer(next: GameState) {
  if (next.phase === 'start') {
    // After drawing, go to main. If player never drew (no legal draws), they still can go main.
    next.phase = 'main';
    return;
  }
  if (next.phase === 'main') {
    // End turn: untap, rotate active player, reset flags
    for (const p of Object.values(next.players)) p.avatar.deathProofThisTurn=false;
    const ids = Object.keys(next.players);
    const idx = ids.indexOf(next.activePlayer);
    next.activePlayer = ids[(idx + 1) % ids.length]; next.turn++;
    const incoming=next.players[next.activePlayer]; incoming.avatar.tapped=false;
    for (const u of incoming.units) {u.tapped=false;u.summonedThisTurn=false;u.canTapForAbilities=true;}
    next.phase = 'start';
    if (!next.turnFlags) next.turnFlags = {};
    // clear drewThisTurn for the new active player
    next.turnFlags[next.activePlayer] = {
      ...(next.turnFlags[next.activePlayer] ?? {}),
      drewThisTurn: false,
    };
    pushLog(next, `Turn passed to ${next.activePlayer}`);
  }
}


// -----------------------------
// Adapter (public)
// -----------------------------
export function createSimpleRulesAdapter(): RulesAdapter {
  return {
    getLegalActions(state: GameState, playerId: PlayerID): Action[] {
  if (state.gameOver) return [];               // <— block all actions after game end
  if (state.activePlayer !== playerId) return [];
  const actions: Action[] = [];
  actions.push(...legalDraws(state, playerId));
  actions.push(...legalSitePlays(state, playerId));
  actions.push(...legalCastMinions(state, playerId));
  actions.push(...legalMovesAndAttacks(state, playerId));
  actions.push(...legalEndTurn(state, playerId));
  return actions;
},


    simulate(state: GameState, action: Action): GameState {
      const next = clone(state);
      const me = state.activePlayer;
      function summonMinion(next: GameState, player: PlayerID, cardId: string, at: Location) {
        const p = next.players[player];
        const info = (p.handInfo ?? {})[cardId] ?? next.cardIndex?.[cardId];
        const cost = info?.cost ?? 0;
        if (cost > (p.manaAvailable ?? 0)) return;
        const idx = p.hand.spellbook.indexOf(cardId);
        if (idx >= 0) p.hand.spellbook.splice(idx, 1);
        if (p.handInfo) delete p.handInfo[cardId];
        if (cost > 0) {
          p.manaAvailable = Math.max(0, (p.manaAvailable ?? 0) - cost);
        }

        const inferredPower = info?.power ?? 2;
        const keywords = info?.keywords ? [...info.keywords] : [];

        const newUnit: Unit = {
          id: `unit-${cardId}`,
          controller: player,
          cardId,
          location: at,
          tapped: true,
          canTapForAbilities: false,
          power: inferredPower,
          keywords,
          summonedThisTurn: true,
        };
        p.units.push(newUnit);
      }

      switch (action.type) {
        case 'Draw': {
            drawOneCard(next, me, action.deck);
            if (next.gameOver) return next;     // decked during draw
            if (state.phase === 'start') next.phase = 'main';
            return next;
            }
        case 'AvatarPlayOrDrawSite': {
            if (action.choice === 'play' && action.siteCardId && action.location) {
                if (isUnknownCardSlot(action.siteCardId)) return next;
                tapAvatar(next, me);
                placeSite(next, me, action.siteCardId, action.location);
                pushLog(next, `${me} played a site`);
            } else if (action.choice === 'draw' && !next.players[me].avatar.tapped && next.players[me].library?.atlas.length) {
                tapAvatar(next,me);
                drawOneCard(next,me,'atlas');
            }
            return next;
            }
        case 'CastSpell': {
            if (isUnknownCardSlot(action.cardId)) return next;
            const loc = action.targets && action.targets[0] && action.targets[0].kind === 'location'
                ? action.targets[0].location : undefined;
            if (loc) {
                summonMinion(next, me, action.cardId, loc);
                pushLog(next, `${me} cast a minion: ${action.cardId}`);
            }
            return next;
            }

        case 'MoveAndAttack': {
          projectCombat(next,me,action);
          return next;
        }

        case 'ActivateAbility': {
          // TODO: hook into your real engine’s ability resolver
          return next;
        }
        case 'EndTurn': {
          passToNextPhaseOrPlayer(next);
          return next;
        }
        default:
          return next;
      }
    },

    isTerminalAction(action: Action): boolean {
      return action.type === 'EndTurn';
    },

    isMyTurn(state: GameState, playerId: PlayerID): boolean {
      return state.activePlayer === playerId;
    },
  };
}
