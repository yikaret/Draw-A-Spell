import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  activateFarEastAssassin, addBearerArtifactActions, availableMana, beginCastFromHand, buildPlayablePoolRows, disableUnitUntilNextTurn,
  endTurnForTest, grantUnitStealth, grantWard, mapRowToCard, moveUnitTo, normalizePoolRows,
  pushRollingBoulder, refreshUnitArtifactPassives, resolvePendingPlayOnCell, startGameForTest,
  strikeDamagePlus, syncInfusionFactoryAutomata, syncMismanagedMortuaryCemetery, unitAbilityValueNow, unitCannotBeModified, unitIsSilenced, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token, type Unit,
} from './App';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8'))));
const card = (name: string): Card => {
  const row = rows.find(candidate => candidate.name === name);
  const result = row && mapRowToCard(row);
  if (!result) throw new Error(`${name} missing from catalog`);
  return result;
};

function setup(): Game {
  const sorcerer = card('Sorcerer') as Extract<Card, { kind: 'Avatar' }>;
  const g = startGameForTest({ avatars: { 1: { card: sorcerer }, 2: { card: sorcerer } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    g.board[y][x].site = { id: `site-${x}-${y}`, name: 'Steppe', type: 'Site', controller: y >= 2 ? 1 : 2, elements: ['Earth'], isWater: false };
  }
  return g;
}

function minion(g: Game, name: string, x: number, y: number, player: 1 | 2 = 1): Token {
  const u: Token = { id: name, kind: 'Token', name, player, x, y, region: 'surface', element: 'Fire',
    power: 9, tapped: false, carrying: [], damage: 0 };
  g.board[y][x].units.push(u);
  return u;
}

function artifact(g: Game, name: string, x: number, y: number, options: { bearer?: Unit; owner?: 1 | 2 } = {}): Artifact {
  const c = card(name) as Extract<Card, { kind: 'ArtifactCard' }>;
  const { bearer, owner = 1 } = options;
  const a: Artifact = { id: c.id, kind: 'Artifact', name, owner, player: bearer?.player ?? null,
    x, y, region: 'surface', carriedBy: bearer?.id ?? null, cost: c.cost, subTypes: c.subTypes };
  Object.assign(a, { _srcCard: c });
  g.artifacts.push(a);
  if (bearer) (bearer.carrying ??= []).push(a.id);
  else g.board[y][x].artifacts.push(a);
  return a;
}

describe('Magician deck battlefield artifact interactions', () => {
  it('throws a carried artifact at a co-located unit without targeting diagonals or enemy Stealth', async () => {
    const g = setup();
    const assassin = minion(g, 'Far East Assassin', 2, 2);
    assassin.stealth = true;
    const target = minion(g, 'Co-located minion', 2, 2, 2);
    const diagonal = minion(g, 'Diagonal minion', 3, 1, 2);
    const hidden = minion(g, 'Hidden minion', 3, 2, 2);
    hidden.stealth = true;
    const carried = artifact(g, 'Blade of Thorns', 2, 2, { bearer: assassin });
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the Assassin target choice');
      expect(request.options.map(option => option.value)).toEqual(expect.arrayContaining([target.id]));
      expect(request.options.map(option => option.value)).not.toContain(diagonal.id);
      expect(request.options.map(option => option.value)).not.toContain(hidden.id);
      request.resolve(target.id);
    }, async () => expect(await activateFarEastAssassin(g, 1, assassin.id)).toBe(true));
    expect(assassin).toMatchObject({ tapped: true, stealth: false, carrying: [] });
    expect(carried).toMatchObject({ carriedBy: null, player: null, x: target.x, y: target.y });
    expect(g.board[2][2].artifacts).toContain(carried);
    expect(g.cemetery[1]).toHaveLength(0);
    expect(target.damage).toBe(carried.cost);
  });

  it('casts a carryable Boulder and hits the other units on its origin and wrapped path once', async () => {
    const g = setup();
    const pusher = minion(g, 'Boulder pusher', 0, 2);
    const near = minion(g, 'Starting square victim', 0, 2, 2);
    const far = minion(g, 'Across the seam', g.width - 1, 2, 2);
    const spell = card('Rolling Boulder');
    g.handSpells[1].push(spell);
    Object.assign(g, { _cpuPlayerIds: [1] });
    await beginCastFromHand(g, 1, spell.id);
    await resolvePendingPlayOnCell(g, pusher.x, pusher.y);
    const boulder = g.artifacts.find(entry => entry.name === spell.name);
    expect(boulder?.carriedBy).toBe(pusher.id);
    artifact(g, 'Magellan Globe', 0, 1);
    expect(pushRollingBoulder(g, 1, pusher.id, boulder!.id, 'W')).toBe(true);
    expect(boulder).toMatchObject({ x: 1, y: 2, carriedBy: null });
    expect([pusher.damage, near.damage, far.damage]).toEqual([0, 4, 4]);
  });

  it('does not fire or rotate a silenced Sentinel Trap', () => {
    const g = setup();
    const trap = artifact(g, 'Sentinel Trap', 1, 1);
    Object.assign(trap, { _facing: 'E' });
    const victim = minion(g, 'Trap victim', 2, 1, 2);
    g.auras.push({ id: 'acid-rain', name: 'Acid Rain', kind: 'Aura', player: 2, cost: 3, threshold: {},
      shape: '2x2', anchor: { x: 1, y: 1 }, element: 'Water', effect: { silenceSitesArtifacts: true } });
    endTurnForTest(g);
    expect(victim.damage).toBe(0);
    expect(trap).toHaveProperty('_facing', 'E');
  });

  it('keeps an animated Sentinel Trap facing while moving and lets a teleport set it', async () => {
    const g = setup();
    g.board[2][1].site!.name = 'Infusion Factory';
    const trap = artifact(g, 'Sentinel Trap', 1, 2);
    Object.assign(trap, { _facing: 'N' });
    syncInfusionFactoryAutomata(g);
    const unit = g.board[2][1].units.find(u => u.name === 'Sentinel Trap Automaton')!;
    expect(moveUnitTo(g, unit, 0, 2, 'surface')).toBe(true);
    expect(trap).toHaveProperty('_facing', 'N');
    await withModalQueueForTest(request => {
      expect(request.kind).toBe('single');
      request.resolve('S');
    }, async () => {
      expect(moveUnitTo(g, unit, 2, 2, 'surface', { teleport: true, sourcePlayer: 1 })).toBe(true);
      await vi.waitFor(() => expect(trap).toHaveProperty('_facing', 'S'));
    });
    const victim = minion(g, 'After teleport', 2, 3, 2);
    victim.power=4;
    endTurnForTest(g);
    expect(g.board.flat().some(c=>c.units.includes(victim))).toBe(false);
    expect(trap).toHaveProperty('_facing', 'W');
  });

  it('pulls an Avatar alongside gear and takes the gear out of their hands when the Avatar cannot move', () => {
    const moved = setup();
    Object.assign(moved, { _cpuPlayerIds: [1] });
    const avatar = moved.avatars[1];
    const blade = artifact(moved, 'Blade of Thorns', avatar.x, avatar.y, { bearer: avatar });
    artifact(moved, 'Red Rock of Ravannis', avatar.x, avatar.y - 2);
    endTurnForTest(moved);
    expect(avatar.y).toBe(2);
    expect(blade).toMatchObject({ y: 2, carriedBy: avatar.id });

    const blocked = setup();
    Object.assign(blocked, { _cpuPlayerIds: [1] });
    const stationary = blocked.avatars[1];
    const locked = artifact(blocked, 'Blade of Thorns', stationary.x, stationary.y, { bearer: stationary });
    artifact(blocked, 'Red Rock of Ravannis', stationary.x, stationary.y - 2);
    artifact(blocked, 'Bailey', stationary.x, stationary.y - 1, { owner: 2 });
    endTurnForTest(blocked);
    expect(stationary.y).toBe(3);
    expect(locked).toMatchObject({ x: stationary.x, y: 2, carriedBy: null });
    expect(stationary.carrying).toEqual([]);
  });

  it('lets the Rock’s controller choose an equally close step and resumes the End phase once', async () => {
    const g = setup();
    artifact(g, 'Red Rock of Ravannis', 2, 2, { owner: 2 });
    const boulder = artifact(g, 'Rolling Boulder', 1, 1);
    let prompts = 0;
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected a Red Rock direction choice');
      prompts++;
      expect(request.title).toBe('Red Rock of Ravannis');
      expect(request.pid).toBe(2);
      expect(request.allowCancel).toBe(false);
      expect(request.options.map(option => option.value).sort()).toEqual(['1,2', '2,1']);
      expect(g.turn).toBe(1);
      expect(boulder).toMatchObject({ x: 1, y: 1 });
      endTurnForTest(g);
      request.resolve('2,1');
    }, async () => {
      endTurnForTest(g);
      await vi.waitFor(() => expect(g.turn).toBe(2));
    });
    expect(prompts).toBe(1);
    expect(boulder).toMatchObject({ x: 2, y: 1 });
    expect(g.queue.filter(entry => entry.type === 'TURN_END')).toHaveLength(1);
  });

  it('resolves the non-active Sentinel Trap before the active Red Rock moves it', () => {
    const g = setup();
    artifact(g, 'Red Rock of Ravannis', 2, 2);
    const trap = artifact(g, 'Sentinel Trap', 0, 2, { owner: 2 });
    Object.assign(trap, { _facing: 'E' });
    const victim = minion(g, 'Trap target before the pull', 1, 2);
    victim.power=4;
    endTurnForTest(g);
    expect(g.board.flat().some(c=>c.units.includes(victim))).toBe(false);
    expect(trap).toMatchObject({ x: 1, y: 2, _facing: 'S' });
  });

  it('uses the shared controller’s selected order for simultaneous Red Rock and Trap effects', async () => {
    const g = setup();
    const rock = artifact(g, 'Red Rock of Ravannis', 2, 2);
    const trap = artifact(g, 'Sentinel Trap', 0, 2);
    Object.assign(trap, { _facing: 'E' });
    const victim = minion(g, 'Trap target before ordered pull', 1, 2);
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected an End phase trigger order choice');
      expect(request.pid).toBe(1);
      expect(request.options.map(option => option.value)).toEqual([rock.id, trap.id]);
      expect(request.title).toBe('End phase artifact effects');
      request.resolve(trap.id);
    }, async () => {
      endTurnForTest(g);
      await vi.waitFor(() => expect(g.turn).toBe(2));
    });
    // End triggers resolve before surviving minions heal, not on the next turn.
    expect(g.log).toContain('Sentinel Trap fires E, blasting 1 unit(s) at (2, 3) for 4.');
    expect(victim.damage).toBe(0);
    expect(trap).toMatchObject({ x: 1, y: 2, _facing: 'S' });
  });

  it('charges the Blade bearer’s controller and counts carried Nadir Seed on that player’s Site', () => {
    const g = setup();
    Object.assign(g, { _cpuPlayerIds: [1] });
    const avatar = g.avatars[1];
    artifact(g, 'Blade of Thorns', avatar.x, avatar.y, { bearer: avatar, owner: 2 });
    artifact(g, 'Nadir Seed', avatar.x, avatar.y, { bearer: avatar, owner: 2 });
    endTurnForTest(g);
    expect(g.avatars[1].life).toBe(8);
    expect(g.avatars[2].life).toBe(20);
  });

  it('Tabula Rasa protects its bearer against modification and stops silencing when it animates away', async () => {
    const g = setup();
    const target = minion(g, 'Tabula target', 2, 2, 2);
    artifact(g, 'Blade of Thorns', target.x, target.y, { bearer: target });
    expect(strikeDamagePlus(g, target)).toBe(target.power! + 3);
    const spell = card('Tabula Rasa');
    g.handSpells[1].push(spell);
    Object.assign(g, { _cpuPlayerIds: [1] });
    await beginCastFromHand(g, 1, spell.id);
    await resolvePendingPlayOnCell(g, target.x, target.y);
    expect(unitIsSilenced(g, target)).toBe(true);
    expect(unitCannotBeModified(g, target)).toBe(true);
    expect(grantUnitStealth(g, target)).toBe(false);
    expect(grantWard(target, 1, g)).toBe(0);
    expect(disableUnitUntilNextTurn(g, target, 1, 'Test disable')).toBe(false);
    expect(strikeDamagePlus(g, target)).toBe(target.power);
    g.board[2][1].site!.name = 'Infusion Factory';
    syncInfusionFactoryAutomata(g);
    expect(target.carrying).toHaveLength(0);
    expect(unitIsSilenced(g, target)).toBe(false);
    expect(unitCannotBeModified(g, target)).toBe(false);
  });

  it('requires a Muzzle attachment choice and preserves the chosen minion’s existing marks', async () => {
    const g = setup();
    const muzzle = artifact(g, 'Magnetic Muzzle', 1, 1);
    minion(g, 'First choice', 1, 1);
    const chosen = minion(g, 'Silenced choice', 2, 2);
    chosen.ranged = 3;
    chosen.stealth = true;
    grantWard(chosen);
    refreshUnitArtifactPassives(g, chosen);
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected a Muzzle choice');
      expect(request.allowCancel).toBe(false);
      request.resolve(chosen.id);
    }, async () => {
      endTurnForTest(g);
      await vi.waitFor(() => expect(g.turn).toBe(2));
    });
    expect(muzzle.carriedBy).toBe(chosen.id);
    expect(unitIsSilenced(g, chosen)).toBe(true);
    expect(chosen).toMatchObject({ stealth: true, _ward: 1, ranged: 0 });
  });

  it('grants Wings of Invention to a minion bearer alone', () => {
    const g = setup();
    const avatar = g.avatars[1];
    const bearer = minion(g, 'Winged minion', 2, 2);
    artifact(g, 'Wings of Invention', avatar.x, avatar.y, { bearer: avatar });
    artifact(g, 'Wings of Invention', bearer.x, bearer.y, { bearer });
    for (const unit of [avatar, bearer]) refreshUnitArtifactPassives(g, unit);
    expect(unitAbilityValueNow(g, avatar, 'airborne')).toBe(0);
    expect(unitAbilityValueNow(g, avatar, 'movementPlus')).toBe(0);
    expect(unitAbilityValueNow(g, bearer, 'airborne')).toBe(1);
    expect(unitAbilityValueNow(g, bearer, 'movementPlus')).toBe(1);
  });

  it('banishes the original Ferryman’s Coin to its owner while the bearer’s controller gains mana', async () => {
    // The passive and its controller need not own the artifact.
    const g = setup();
    const avatar = g.avatars[1];
    const coin = artifact(g, "Ferryman's Coin", avatar.x, avatar.y, { bearer: avatar, owner: 2 });
    const mana = availableMana(g, 1);
    const actions: Parameters<typeof addBearerArtifactActions>[3] = [];
    await withModalQueueForTest(request => {
      expect(request.kind).toBe('single');
      request.resolve('mana');
    }, async () => {
      addBearerArtifactActions(g, avatar, 1, actions, () => {});
      actions.find(action => action.label === "Use Ferryman's Coin")!.onClick();
      await vi.waitFor(() => expect(g.banished[2]).toContainEqual(expect.objectContaining({ id: coin.id, name: coin.name })));
    });
    expect(g.artifacts).not.toContain(coin);
    expect(g.cemetery[2]).toHaveLength(0);
    expect(availableMana(g, 1)).toBe(mana + 1);
  });
  it.each(['cancel cemetery','cancel cards','zero','decline','pay','stale pay'] as const)(
    'Ferryman’s Coin with Bureau and a swapped cemetery: %s',async decision=>{
      const g=setup(),bearer=g.avatars[1],coin=artifact(g,"Ferryman's Coin",bearer.x,bearer.y,{bearer,owner:1});
      const corpse=card('Apprentice Wizard'),dead={...corpse,id:'ordinary-owned'},marked={...corpse,id:'explicitly-owned',_ownerPid:1 as const},untouched={...corpse,id:'other'};
      g.cemetery[1]=[untouched];g.cemetery[2]=[dead,marked];g.board[0][0].site!.name='Mismanaged Mortuary';syncMismanagedMortuaryCemetery(g);
      g.board[0][1].site!.name='Bureau of Occult Control';
      expect(g.cemetery[1]).toEqual([dead,marked]);
      const mana=availableMana(g,1);let offers=0;
      await withModalQueueForTest(req=>{
        if(req.kind==='single'&&req.message==='Choose an effect.')req.resolve('banish');
        else if(req.kind==='single')req.resolve(decision==='cancel cemetery'?null:1);
        else if(req.kind==='multi')req.resolve(decision==='cancel cards'?null:decision==='zero'?[]:[dead.id,marked.id]);
        else if(req.kind==='confirm'){
          expect(req.title).toBe('Bureau of Occult Control');offers++;
          if(decision==='stale pay')g.cemetery[1]=[marked];
          req.resolve(decision!=='decline');
        }
      },async()=>{await new Promise<void>(done=>{
        const actions:Parameters<typeof addBearerArtifactActions>[3]=[];
        addBearerArtifactActions(g,bearer,1,actions,()=>done());
        actions.find(a=>a.label==="Use Ferryman's Coin")!.onClick();
      });});
      const paid=decision==='pay',retains=decision.startsWith('cancel')||decision==='stale pay';
      expect(offers).toBe(['decline','pay','stale pay'].includes(decision)?1:0);
      expect(availableMana(g,1)).toBe(mana-(paid?2:0));
      expect(g.artifacts.some(a=>a.id===coin.id)).toBe(retains);
      expect(g.banished[1].some(c=>c.id===coin.id)).toBe(!retains);
      expect(g.banished[1].some(c=>c.id===marked.id)).toBe(paid);
      expect(g.banished[2].some(c=>c.id===dead.id)).toBe(paid);
      expect(g.cemetery[1].map(c=>c.id)).toEqual(paid?[]:decision==='stale pay'?[marked.id]:[dead.id,marked.id]);
      expect(g.cemetery[2]).toEqual([untouched]);
    });
});
