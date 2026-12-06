import { describe, expect, it } from 'vitest';
import { startGameForTest, toAiState, cpuEngineRootActions, applyCpuActionToGame, type Card, type Game, type Token } from './App';
import { createCPU } from './ai/aiRuntime';
import { AggroProfile, ControlProfile, RampProfile, type Profile } from './ai/profiles';
import { createSimpleRulesAdapter } from './ai/simpleRulesAdapter';

// Constructed draw checkpoints, not claims about a historical game's hidden hand.
const minion=(name:string,cost:number,power:number,earth:number):Extract<Card,{kind:'Unit'}>=>({
  id:name,kind:'Unit',name,cost,power,element:'Earth',threshold:{Earth:earth},spellcaster:undefined,
});
const cheap=()=>minion('Bosk Troll',2,3,1);
const nextMana=()=>minion('Amazon Warriors',5,5,1);
const farAway=()=>minion('Dirium Fomorians',7,6,2);
const site=(id:string):Extract<Card,{kind:'Site'}>=>({id,name:'Valley',kind:'Site',elements:['Earth']});
function position(domain:number, cards:Card[]):Game {
  const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',code:'SORCERER',kind:'Avatar',life:20,power:1,element:'Earth'});
  const g=startGameForTest({avatars:{1:{card:avatar('a')},2:{card:avatar('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.turn=1;g.turnNumber=9;g.phase='Start';g.firstTurnSiteLock={1:false,2:false};
  for(const row of g.board)for(const cell of row)cell.site=null;
  const me=g.avatars[1], foe=g.avatars[2];
  for(const [i,x] of [me.x,me.x-1,me.x+1,0].slice(0,domain).entries()){
    g.board[me.y][x].site={id:'ground-'+i,type:'Site',name:'Valley',elements:['Earth'],isWater:false,controller:1};
  }
  g.board[foe.y][foe.x].site={id:'opposite',type:'Site',name:'Valley',elements:['Earth'],isWater:false,controller:2};
  g.handSpells[1]=cards;g.handAtlas[1]=[];
  g.decks[1]={atlas:[site('unseen-1'),site('unseen-2')],spellbook:[cheap(),farAway()].map(c=>({...c,id:'unseen-'+c.id}))};
  return g;
}
function underAttack(g:Game,region:'surface'|'underground'='surface'){
  const me=g.avatars[1];
  me.life=0;me.deathsDoor=true;g.protectedDD[1]=false;
  const u:Token={id:'ogres',kind:'Token',name:'Ogre Goons',element:'Earth',player:2,x:me.x-1,y:me.y,
    region,power:3,tapped:true,damage:0,carrying:[]};
  g.board[u.y][u.x].units.push(u);
}
function choose(g:Game,profile:Profile){
  const view=toAiState(g,1), rules=createSimpleRulesAdapter();
  const legal=cpuEngineRootActions(g,1,rules.getLegalActions(view,'1'));
  return createCPU(rules,'1',profile).takeOneAction(view,legal).action;
}
const profiles=[AggroProfile,ControlProfile,RampProfile];
const draw=(deck:'atlas'|'spellbook')=>({type:'Draw',deck});

describe('public board and known hand inform each profile’s start draw',()=>{
  it('distinguishes Ramp from Aggro and Control with a funded cheap play and a five-drop a site away',async()=>{
    const g=position(4,[cheap(),nextMana()]);
    expect(toAiState(g,1).players['1'].manaAvailable).toBe(4);
    const decision=choose(g,RampProfile);
    expect(profiles.map(p=>choose(g,p))).toEqual([draw('spellbook'),draw('spellbook'),draw('atlas')]);
    expect(await applyCpuActionToGame(g,decision!,1)).toBe(true);
    expect(g.handAtlas[1].map(c=>c.id)).toContain('unseen-1');
    expect(g.phase).toBe('Main');
  });
  it.each(profiles)('$id looks for an answer to exposed Death’s Door when another site cannot unlock a play',profile=>{
    const g=position(3,[farAway()]);underAttack(g);
    expect(choose(g,profile)).toEqual(draw('spellbook'));
    g.decks[1].atlas.reverse();g.decks[1].spellbook.reverse();
    g.handSpells[2]=[minion('Private card',9,5,4)];
    expect(choose(g,profile)).toEqual(draw('spellbook'));
  });
  it('does not abandon development for an enemy in a different region or on a distant site',()=>{
    const g=position(3,[farAway()]);underAttack(g,'underground');
    expect(choose(g,RampProfile)).toEqual(draw('atlas'));
    const u=g.board[g.avatars[1].y][g.avatars[1].x-1].units.pop()!;
    Object.assign(u,{x:g.avatars[2].x,y:g.avatars[2].y,region:'surface'});
    g.board[u.y][u.x].units.push(u);
    expect(choose(g,RampProfile)).toEqual(draw('atlas'));
  });
  it('does not seek a second Atlas when the needed site is already in hand',()=>{
    const g=position(4,[cheap(),nextMana()]);g.handAtlas[1].push(site('known-site'));
    expect(choose(g,RampProfile)).toEqual(draw('spellbook'));
  });
  it('still develops when the fourth mana could pay for a known answer instead of an unknown spell',()=>{
    const bolt:Card={id:'arc',name:'Arc Lightning',kind:'Spell',cost:4,threshold:{Air:2},element:'Air',
      text:'Deal 4 damage to target nearby unit.'};
    const g=position(3,[bolt]);underAttack(g);
    for(const row of g.board)for(const c of row)if(c.site?.controller===1){c.site.name='Spire';c.site.elements=['Air'];}
    expect(profiles.map(p=>choose(g,p))).toEqual(profiles.map(()=>draw('atlas')));
  });
  it('never asks for a pile the rules did not offer even in an emergency',()=>{
    const g=position(3,[farAway()]);underAttack(g);
    g.decks[1].spellbook=[];
    expect(choose(g,ControlProfile)).toEqual(draw('atlas'));
  });
});
