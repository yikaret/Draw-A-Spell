import { describe, expect, it } from 'vitest';
import { toAiState, startGameForTest, type Card, type Game, type PlayerId, type Token } from './App';
import { isUnknownCardSlot } from './ai/observation';
import { createCPU } from './ai/aiRuntime';
import { createSimpleRulesAdapter } from './ai/simpleRulesAdapter';
import { AggroProfile, ControlProfile, RampProfile } from './ai/profiles';
import { planPublicCombat, type CombatQueries } from './ai/cpu/publicCombat';
import type { Action } from './ai/types';

const site = (id: string, text = ''): Extract<Card, {kind: 'Site'}> =>
  ({ id, name: id, kind: 'Site', text, elements: ['Earth'] });
const minion = (id: string): Extract<Card, {kind: 'Unit'}> =>
  ({ id, name: id, kind: 'Unit', element: 'Earth', cost: 1, power: 2, threshold: {}, spellcaster: undefined });
function setup(): Game {
  const avatar = (id: string): Extract<Card, {kind: 'Avatar'}> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER' });
  const g = startGameForTest({ avatars: {1: {card: avatar('a')}, 2: {card: avatar('b')}},
    decks: {1: {atlas: [], spellbook: []}, 2: {atlas: [], spellbook: []}} });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3;
  for (const pid of [1,2] as const) {
    g.handAtlas[pid] = [site(`s${pid}`)];
    g.handSpells[pid] = [minion(`m${pid}`)];
    g.decks[pid] = {
      atlas: [site(`atlas:${pid}:A`), site(`atlas:${pid}:B`)],
      spellbook: [minion(`book:${pid}:A`), minion(`book:${pid}:B`)],
    };
  }
  return g;
}
function installTrap(g: Game, pid: PlayerId, name: string) {
  g.board[1][0].site = {id: `catalog:${name}`, type:'Site', name:'Valley', controller:pid, elements:['Earth'], isWater:false,
    trap: { faceDown:true, draftName:'Valley', cost:2, card:site(name, 'Trap (2) → a secret') }};
}

describe('AI seat observation', () => {
  it.each([1, 2] as const)('P%s cannot distinguish changes to unseen cards, even from IDs or decisions', observer => {
    const enemy = observer === 1 ? 2 : 1;
    const a = setup(); a.turn = observer;
    installTrap(a, enemy, 'SecretTrapA');
    const b = structuredClone(a);
    installTrap(b, enemy, 'SecretTrapB');
    b.handAtlas[enemy] = [site('alt-secret-site')];
    b.handSpells[enemy] = [minion('alt-secret-minion')];
    for (const pid of [1,2] as const) {
      b.decks[pid].atlas.reverse(); b.decks[pid].spellbook.reverse();
    }
    const snapshot = structuredClone(a);
    const first = toAiState(a, observer), second = toAiState(b, observer);
    expect(a).toEqual(snapshot);
    expect(first).toEqual(second);
    expect(first.observer).toBe(String(observer));
    expect(first.players[observer].handInfo?.[`m${observer}`]?.name).toBe(`m${observer}`);
    expect(first.players[enemy].handInfo).toEqual({});
    expect(first.players[enemy].hand.atlas).toHaveLength(1);
    expect(first.players[enemy].hand.spellbook).toHaveLength(1);
    expect(first.players[enemy].sites[0]).toMatchObject({ name:'Valley', faceDownTrap:{} });
    expect(JSON.stringify(first)).not.toMatch(/SecretTrap|book:[12]:|atlas:[12]:/);
    for (const profile of [AggroProfile, ControlProfile, RampProfile]) {
      const cpu = createCPU(createSimpleRulesAdapter(), String(observer), profile);
      const action = cpu.takeOneAction(first).action;
      expect(action).toBeTruthy();
      expect(cpu.takeOneAction(second).action).toEqual(action);
    }
    expect(toAiState(a, enemy).players[enemy].sites[0].faceDownTrap?.name).toBe('SecretTrapA');
  });

  it('does not reveal the Magician’s Site/spell split through back counts', () => {
    const g = setup(); g.avatars[2].name = 'Magician'; g.avatars[2].avatarCode = 'MAGICIAN';
    const before = toAiState(g, 1);
    expect(before.players[2].hand.atlas).toHaveLength(0);
    expect(before.players[2].hand.spellbook).toHaveLength(2);
    g.handAtlas[2] = []; g.handSpells[2].push(minion('extra hidden spell'));
    expect(toAiState(g, 1)).toEqual(before);
  });

  it('reveals a hand to its Scout or its Courtesan controller, without revealing deck order', () => {
    const g = setup();
    Object.assign(g, { _swivenIntel:{ 2:[{ owner:1 }] } });
    expect(toAiState(g,1).players[2].hand.spellbook).toEqual(['m2']);
    Object.assign(g, { _swivenIntel:{}, _courtesanActive:{2:1} });
    g.turn=2;
    expect(toAiState(g,1).players[1].hand.atlas).toEqual(['s2']);
    expect(toAiState(g,1).players[1].library!.atlas.every(isUnknownCardSlot)).toBe(true);
    expect(JSON.stringify(toAiState(g,2))).not.toContain('"m1"');
    delete (g as Game & {_courtesanActive?: unknown})._courtesanActive;
    expect(toAiState(g,1).players[2].hand.spellbook.every(isUnknownCardSlot)).toBe(true);
  });

  it('exposes only the current top when a rule actually reveals it', () => {
    const g = setup();
    const cult: Token = {id:'cult',kind:'Token',name:'Doomsday Cult',element:'Earth',player:2,
      x:0,y:1,region:'surface',tapped:false,damage:0,power:1,carrying:[]};
    g.board[1][0].units.push(cult);
    Object.assign(g, { _pendingSiteMode:{pid:2,source:'pathfinder',cardId:'atlas:2:A'} });
    const seen = toAiState(g,1);
    expect(seen.players[2].library!.spellbook[0]).toBe('book:2:A');
    expect(seen.players[2].library!.atlas[0]).toBe('atlas:2:A');
    expect(seen.cardIndex?.['book:2:A']?.name).toBe('book:2:A');
    expect(isUnknownCardSlot(seen.players[2].library!.spellbook[1])).toBe(true);
    g.phase='Start';g.turn=2;g.avatars[2].name='Magician';g.avatars[2].avatarCode='MAGICIAN';
    g.decks[2].spellbook[0]=site('public-mixed-site');
    const draw=createSimpleRulesAdapter().simulate(toAiState(g,2),{type:'Draw',deck:'spellbook'});
    expect(draw.players[2].hand.atlas).toContain('public-mixed-site');
    expect(draw.players[2].handInfo?.['public-mixed-site']?.type).toBe('site');
    // A revealed Pathfinder Trap retains its private identity against other seats.
    g.decks[2].atlas[0] = site('atlas:2:A', 'Trap (2) → Defend this site.');
    expect(isUnknownCardSlot(toAiState(g,1).players[2].library!.atlas[0])).toBe(true);
    expect(toAiState(g,2).players[2].library!.atlas[0]).toBe('atlas:2:A');
    g.board[1][0].units = []; delete (g as Game & {_pendingSiteMode?:unknown})._pendingSiteMode;
    expect(toAiState(g,1).cardIndex?.['public-mixed-site']).toBeUndefined();
  });

  it.each(['atlas','spellbook'] as const)('speculative %s draws transfer a count, never an invented playable card', deck => {
    const g = setup(); g.phase='Start'; g.handAtlas[1]=[]; g.handSpells[1]=[];
    const state=toAiState(g,1), rules=createSimpleRulesAdapter();
    const next=rules.simulate(state,{type:'Draw',deck});
    const drawn=next.players[1].hand[deck][0];
    expect(isUnknownCardSlot(drawn)).toBe(true);
    expect(next.players[1].library![deck]).toHaveLength(1);
    expect(next.players[1].hand[deck]).toHaveLength(1);
    expect(rules.getLegalActions(next,'1').some(a =>
      a.type === 'CastSpell' && a.cardId === drawn || a.type === 'AvatarPlayOrDrawSite' && a.siteCardId === drawn)).toBe(false);
    const location = next.players[1].avatar.location;
    expect(rules.simulate(next,deck === 'atlas' ? {type:'AvatarPlayOrDrawSite',choice:'play',siteCardId:drawn,location}
      : {type:'CastSpell',casterId:next.players[1].avatar.id,cardId:drawn,targets:[{kind:'location',location}]})).toEqual(next);
    expect(state.players[1].library![deck]).toHaveLength(2);
    expect(g.decks[1][deck]).toHaveLength(2);
  });

  it('keeps secrets embedded in board objects out of every tactical query and its chosen line', () => {
    const g=setup();g.firstTurnSiteLock={1:false,2:false};g.avatars[2].life=0;g.avatars[2].deathsDoor=true;
    const archer:Token={id:'archer',kind:'Token',name:'Belmotte Longbowmen',player:1,element:'Air',
      x:0,y:0,region:'surface',tapped:false,power:3,damage:1,ranged:1,carrying:['gear']};
    const gear={id:'gear',kind:'Artifact' as const,name:'Peacemaker Arbalest',player:1 as const,
      owner:1 as const,carriedBy:'archer',x:0,y:0,region:'surface' as const};
    g.artifacts.push(gear);g.board[0][0].units.push(archer);
    g.board[0][0].site={id:'site',type:'Site',name:'Cornerstone',controller:1,elements:['Earth'],isWater:false};
    const hidden=(s:string)=>{
      Object.assign(g.avatars[1],{_judgeNote:s});
      Object.assign(g.avatars[2],{_boundHand:[minion(s)]});
      Object.assign(archer,{_morganaHand:[minion(s)],_srcCard:{text:'Ranged',subTypes:['Mortal'],privateNote:s}});
      Object.assign(gear,{_algorHand:[minion(s)]});
      Object.assign(g.board[0][0].site!,{_ownerCard:{name:s},avatarFloodSources:{[s]:2}});
      g.log=[s];g.decks[1].spellbook=[minion(s)];g.handSpells[2]=[minion(s)];
    };
    const ray:Action={type:'ActivateAbility',sourceId:'archer',abilityId:'tactical-ranged:E',targets:[{kind:'avatar',playerId:'2'}]};
    let queryCount=0;
    const queries:CombatQueries={
      moves:(b)=>{
        ++queryCount;
        expect(JSON.stringify(b)).not.toContain('secret:');
        const unit=b.board[0][0].units.find(u=>u.id==='archer');
        // The scratch view preserves wounds this turn, then heals them on
        // public handoff exactly as the normal game does.
        expect(unit).toMatchObject({ranged:1,carrying:['gear'],subTypes:['Mortal'],damage:b.turn===1?1:0});
        expect(b.artifacts[0]).toMatchObject({id:'gear',carriedBy:'archer'});
        expect(b.board[0][0].site).toMatchObject({name:'Cornerstone',elements:['Earth'],avatarFloodSources:{'flood/0':2}});
        expect(b.board.flat().flatMap(c=>c.units).find(u=>u.id===b.avatars[2].id)).toBe(b.avatars[2]);
        return [];
      },
      canShoot:(_b,u)=>u.id==='archer'&&!u.tapped,shot:(b,_pid,_u,d)=> d==='E'?b.avatars[2]:null,
      damage:()=>3,hp:()=>2,ward:()=>false,breakWard:()=>false,defended:()=>false,
    };
    const plan=()=>planPublicCombat(g,1,AggroProfile,[ray,{type:'EndTurn'}],queries);
    for(const secret of ['secret:first','secret:second']){
      hidden(secret);
      const before=structuredClone(g);
      expect(plan()).toEqual(ray);expect(g).toEqual(before);
    }
    expect(queryCount).toBeGreaterThan(0);
    // A public but unmodelled effect or newly added card is *not* vanilla.
    queryCount=0;Object.assign(g,{_witchCurses:[{kind:'power',targetId:archer.id}]});
    expect(plan()).toBeNull();expect(queryCount).toBe(0);
    Object.assign(g,{_witchCurses:[]});
    Object.assign(archer,{_srcCard:{text:'Deathrite → Draw a spell.'}});
    expect(plan()).toBeNull();expect(queryCount).toBe(0);
  });
});
