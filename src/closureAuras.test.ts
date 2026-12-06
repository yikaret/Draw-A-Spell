import {describe,it,expect} from 'vitest';
import {beginTurnForTest,canSummonHere,moveUnitTo,pendingMoveAttackPossible,startGameForTest,withModalQueueForTest,withLiveGameProviderForTest,settleTriggeredWork,type Card,type Game,type Token} from './App';
import {trackAuraSourceCard} from './aura.helpers';
function world(){
 const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',element:'Earth',power:1,life:20,code:'SORCERER'});
 const g=startGameForTest({avatars:{1:{card:av('p1')},2:{card:av('p2')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=5;g.phase='Main';
 g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={type:'Site',name:'Plain',isWater:false,elements:[],controller:2,id:'site-'+x+y};}));return g;
}
function aura(g:Game,name:string,p:1|2=1,dir?:'E'|'S'){
 const a:Game['auras'][number]={id:'aura-'+g.auras.length,name,kind:'Aura',player:p,anchor:{x:1,y:1},shape:dir?'border':'2x2',borderDir:dir,element:'Air',cost:3,threshold:{}};
 g.auras.push(a);g.board[1][1].auraIds=[...(g.board[1][1].auraIds??[]),a.id];
 trackAuraSourceCard(g,a,p,{id:'physical-'+a.id,kind:'AuraCard',name,cost:3,element:'Air',threshold:{}});return a;
}
function body(g:Game,x:number,y:number,p:1|2=1,extra:Partial<Token>={}){
 const u:Token={kind:'Token',element:'Earth',id:'u'+x+y+p+g.board[y][x].units.length,name:'Mortal',x,y,region:'surface',tapped:false,power:8,player:p,carrying:[],...extra};g.board[y][x].units.push(u);return u;
}
describe('border Auras: the actual edge, not either containing tile',()=>{
 it('Wall of Air blocks small or Airborne minions, not Avatars, side approaches, diagonals or teleportation',()=>{
  const g=world();aura(g,'Wall of Air',1,'E');const small=body(g,0,1,1,{power:2}),flying=body(g,2,0,1,{airborne:true});
  expect(moveUnitTo(g,small,1,1,'surface')).toBe(true);expect(moveUnitTo(g,small,2,1,'surface')).toBe(false);
  expect(moveUnitTo(g,flying,1,1,'surface')).toBe(true);expect(moveUnitTo(g,flying,2,1,'surface')).toBe(false);
  expect(moveUnitTo(g,small,2,1,'surface',{teleport:true})).toBe(true);const big=body(g,1,1);expect(moveUnitTo(g,big,2,1,'surface')).toBe(true);
  const av=g.avatars[1];moveUnitTo(g,av,1,1,'surface',{teleport:true});expect(moveUnitTo(g,av,2,1,'surface')).toBe(true);
 });
 it('Wall of Ice stops grounded units including Avatars but permits flight, subsurface movement and teleportation',()=>{
  const g=world();aura(g,'Wall of Ice',1,'E');const av=g.avatars[1],u=body(g,0,1),below=body(g,1,1,1,{region:'underground',burrowing:true});
  moveUnitTo(g,av,1,1,'surface',{teleport:true});expect(moveUnitTo(g,av,2,1,'surface')).toBe(false);
  expect(moveUnitTo(g,u,1,1,'surface')).toBe(true);expect(moveUnitTo(g,u,2,1,'surface')).toBe(false);expect(moveUnitTo(g,u,2,1,'surface',{forcedFlight:true})).toBe(true);
  expect(moveUnitTo(g,below,2,1,'underground')).toBe(true);expect(moveUnitTo(g,av,2,1,'surface',{teleport:true})).toBe(true);
 });
 it('Wall of Fire deals three per crossed wall even to flyers but never on teleportation or diagonal movement',()=>{
  const g=world();aura(g,'Wall of Fire',1,'E');aura(g,'Wall of Fire',2,'E');const u=body(g,0,0,1,{airborne:true,power:12});moveUnitTo(g,u,1,1,'surface');expect(u.damage??0).toBe(0);
  moveUnitTo(g,u,2,1,'surface',{sourcePlayer:2});expect(u.damage).toBe(6);moveUnitTo(g,u,1,1,'surface',{teleport:true});expect(u.damage).toBe(6);
 });
 it('Wall of Brambles deals two to a grounded enemy only on traversal',()=>{
  const g=world();aura(g,'Wall of Brambles',1,'E');const e=body(g,1,1,2),a=body(g,1,1);
  moveUnitTo(g,e,2,1,'surface');moveUnitTo(g,a,2,1,'surface');expect(e.damage).toBe(2);expect(a.damage??0).toBe(0);
  moveUnitTo(g,e,1,1,'surface',{forcedFlight:true});expect(e.damage).toBe(2);moveUnitTo(g,e,2,1,'surface',{teleport:true});expect(e.damage).toBe(2);
 });
 it('an animated Wall of Ice still has an internal border and can move by teleport or flying',()=>{
  const g=world(),a=aura(g,'Wall of Ice',1,'E');g.auras=[];const wall=body(g,1,1,1,{name:a.name});Object.assign(wall,{_enchantressAura:{aura:a,owner:1,origin:a.anchor}});
  expect(moveUnitTo(g,wall,1,2,'surface')).toBe(false);expect(moveUnitTo(g,wall,1,2,'surface',{teleport:true})).toBe(true);
  const walker=body(g,2,2);expect(moveUnitTo(g,walker,1,2,'surface')).toBe(false);
  wall.airborne=true;expect(moveUnitTo(g,wall,1,1,'surface')).toBe(true);expect(g.board[1][2].units).toContain(wall);expect(g.board[2][2].units).not.toContain(wall);
 });
});
describe('area Auras: site permissions, regional protection and physical expiry',()=>{
 it('Summoning Sphere grants affected sites to its controller, preserving native depth requirements',()=>{
  const g=world();aura(g,'Summoning Sphere');const c:Extract<Card,{kind:'Unit'}>={id:'s',kind:'Unit',name:'Minion',element:'Water',cost:2,threshold:{},power:2,spellcaster:false};
  expect(canSummonHere(g,1,1,1,'surface',c,{casting:true})).toBe(true);expect(canSummonHere(g,1,3,1,'surface',c,{casting:true})).toBe(false);
  expect(canSummonHere(g,1,1,1,'underground',c,{casting:true})).toBe(false);expect(canSummonHere(g,1,1,1,'underground',{...c,burrowing:true},{casting:true})).toBe(true);
  Object.assign(g.board[1][1].site!,{elements:['Water'],isWater:true});expect(canSummonHere(g,1,1,1,'underwater',c,{casting:true})).toBe(false);
  expect(canSummonHere(g,1,1,1,'underwater',{...c,submerge:true},{casting:true})).toBe(true);
  Object.assign(g.board[1][1].site!,{rubble:true,controller:null});expect(canSummonHere(g,1,1,1,'surface',c,{casting:true})).toBe(true);
 });
 it.each(['Blizzard','Sandstorm'])('%s protects affected surfaces but not underground and dispels to the owner’s cemetery at controller start',async name=>{
  const g=world(),a=aura(g,name),att=body(g,0,1,1,{burrowing:true}),t=body(g,1,1,2);
  expect(pendingMoveAttackPossible(g,1,att,{x:1,y:1,region:'surface'})).toBe(false);
  // Immunity belongs to the target, not the prospective attacker.
  (g as any)._hummingHummocksEffects=[{pid:1,x:1,y:1,appliedTurn:g.turnNumber}];
  expect(pendingMoveAttackPossible(g,1,att,{x:1,y:1,region:'surface'})).toBe(false);
  (g as any)._hummingHummocksEffects[0].pid=2;
  expect(pendingMoveAttackPossible(g,1,att,{x:1,y:1,region:'surface'})).toBe(true);delete (g as any)._hummingHummocksEffects;
  moveUnitTo(g,t,1,1,'underground');expect(pendingMoveAttackPossible(g,1,att,{x:1,y:1,region:'underground'})).toBe(true);
  for(const p of [2,1] as const){g.turn=p;g.turnNumber++;await withLiveGameProviderForTest(()=>g,()=>withModalQueueForTest(r=>{throw Error(r.title);},()=>settleTriggeredWork(g,()=>beginTurnForTest(g))));
    expect(g.auras.includes(a)).toBe(p===2);}
  expect(g.cemetery[1].map(c=>c.id)).toEqual(['physical-'+a.id]);expect(g.board[1][1].auraIds??[]).not.toContain(a.id);
  expect(pendingMoveAttackPossible(g,1,att,{x:1,y:1,region:'surface'})).toBe(true);
 });
});
