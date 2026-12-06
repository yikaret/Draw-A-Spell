import {describe,it,expect} from 'vitest';
import {applyKingOfRealmEffects,applyKingArthurControlLock,applyLandDeedControl,beginTurnForTest,endTurnForTest,killUnitDirect,
  settleTriggeredWork,startGameForTest,withLiveGameProviderForTest,withModalQueueForTest,type Game,type PlayerId,type Card,type Token,type Artifact} from './App';
import {runSpell} from './abilities/spells';
import {trackAuraSourceCard} from './aura.helpers';
type Aura=Game['auras'][number];
const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',element:'Earth',power:1,life:20,code:'SORCERER'});
function realm(){
 const g=startGameForTest({avatars:{1:{card:avatar('a')},2:{card:avatar('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turnNumber=5;g.phase='Main';g.turn=1;g.firstTurnSiteLock={1:false,2:false};g.viewRegion='surface';
 for(const [y,row]of g.board.entries())for(const [x,c]of row.entries())c.site={id:'tile'+x+y,type:'Site',name:'Site',controller:1,isWater:false,elements:['Earth']};
 return g;
}
function minion(g:Game,name:string,pid:PlayerId,x:number,y:number,mortal=true){
 const id=name+x+y,card:Extract<Card,{kind:'Unit'}>={id,kind:'Unit',name,element:'Earth',subTypes:mortal?['Mortal']:['Demon'],cost:0,threshold:{},power:3,spellcaster:false};
 const token:Token={id:'t'+id,name,kind:'Token',player:pid,x,y,region:'surface',tapped:false,power:3,element:'Earth',subTypes:card.subTypes,carrying:[]};
 Object.assign(token,{_srcCard:card,_ownerPid:pid});g.board[y][x].units.push(token);
 if(name==='King of the Realm')Object.assign(token,{_animationTimestamp:(g as any)._animationTimestamp=((g as any)._animationTimestamp??0)+1});
 return token;
}
function refresh(g:Game){applyKingOfRealmEffects(g);applyKingArthurControlLock(g);}
function mesmerize(g:Game,pid:PlayerId,t:Token){
 return runSpell(g,pid,{name:'Mesmerism'},{kind:'click',x:t.x,y:t.y});
}
function remove(g:Game,t:Token){g.board[t.y][t.x].units=g.board[t.y][t.x].units.filter(v=>v!==t);refresh(g);}
describe('Control layer: King Arthur, King of the Realm and intervening control grants',()=>{
 it('Codex dependency example: stealing the King steals his Mortals; Arthur masks both until he leaves, without changing card ownership',async()=>{
   const g=realm(),king=minion(g,'King of the Realm',1,2,1),ours=minion(g,'Our soldier',1,1,2),theirs=minion(g,'Their soldier',2,3,1);
   refresh(g);expect(theirs.player).toBe(1);await mesmerize(g,2,king);expect([king.player,ours.player,theirs.player]).toEqual([2,2,2]);
   const arthur=minion(g,'King Arthur',1,4,3);refresh(g);refresh(g);
   expect([king.player,ours.player,theirs.player]).toEqual([1,1,2]);
   remove(g,arthur);refresh(g);expect([king.player,ours.player,theirs.player]).toEqual([2,2,2]);
   remove(g,king);expect([ours.player,theirs.player]).toEqual([1,2]);
   expect(king).toHaveProperty('_ownerPid',1);
 });
 it('an independent Mesmerism on an ordinary Mortal uses timestamps, whether before or after the King',async()=>{
   const g=realm(),earlier=minion(g,'Early',1,2,1),later=minion(g,'Later',1,1,1);
   await mesmerize(g,2,earlier);const king=minion(g,'King of the Realm',1,3,2);refresh(g);
   expect(earlier.player).toBe(1);await mesmerize(g,2,later);refresh(g);expect(later.player).toBe(2);
   remove(g,king);expect([earlier.player,later.player]).toEqual([2,2]);
 });
 it('control expires while Arthur is masking it: a completed Betrayal does not reappear when he leaves',async()=>{
   const g=realm(),enemy=minion(g,'Enemy',2,2,2),arthur=minion(g,'King Arthur',1,4,3);
   await withLiveGameProviderForTest(g,()=>withModalQueueForTest(r=>{
     if(r.kind==='single')r.resolve(r.options[0].value);else if(r.kind==='confirm')r.resolve(true);else throw Error(r.title);
   },()=>runSpell(g,1,{name:'Betrayal'},{kind:'click',x:enemy.x,y:enemy.y})));
   expect(enemy).toHaveProperty('_betrayalCaster',1);expect(enemy.player).toBe(2);
   endTurnForTest(g);expect(enemy).not.toHaveProperty('_betrayalCaster');remove(g,arthur);expect(enemy.player).toBe(2);
 });
 it('a stolen animated Aura returns as an Aura still subject to Arthur; his departure unmasks Mesmerism',async()=>{
   const g=realm(),arthur=minion(g,'King Arthur',1,4,3),held=minion(g,'Animated Aura',1,2,1,false);
   const aura:Aura={id:'physical-aura',kind:'Aura',name:'Animated Aura',player:1,shape:'single',cost:2,element:'Air',threshold:{},anchor:{x:2,y:1}};
   trackAuraSourceCard(g,aura,1,{id:'source',name:'Animated Aura',kind:'AuraCard'});
   Object.assign(held,{_enchantressAura:{aura,owner:1,returnTurn:6,origin:{x:2,y:1}}});
   await mesmerize(g,2,held);expect(held.player).toBe(1);g.turn=1;g.turnNumber=7;
   beginTurnForTest(g);const back=g.auras.find(a=>a.id===aura.id)!;
   expect(back.player).toBe(1);remove(g,arthur);expect(back.player).toBe(2);
 });
 it('a later permanent grant outlives an older temporary grant expiring behind Arthur',async()=>{
   const g=realm(),victim=minion(g,'Soldier',2,2,2),arthur=minion(g,'King Arthur',2,4,1);
   await withLiveGameProviderForTest(g,()=>withModalQueueForTest(r=>{
     if(r.kind==='single')r.resolve(r.options[0].value);else if(r.kind==='confirm')r.resolve(true);else throw Error(r.title);
   },()=>runSpell(g,1,{name:'Betrayal'},{kind:'click',x:victim.x,y:victim.y})));
   await mesmerize(g,1,victim);expect(victim.player).toBe(2);endTurnForTest(g);remove(g,arthur);
   expect(victim.player).toBe(1);
 });
 it('Lilith summons an opponent-owned card under Arthur; removing Arthur restores Lilith’s underlying grant; death still uses the owner',async()=>{
   const g=realm(),arthur=minion(g,'King Arthur',1,4,3),lil=minion(g,'Lilith',1,1,1,false);
   const top:Extract<Card,{kind:'Unit'}>={id:'stolen',name:'Stolen minion',kind:'Unit',cost:0,element:'Fire',power:2,threshold:{},spellcaster:false};g.decks[2].spellbook.push(top);
   await withLiveGameProviderForTest(g,()=>settleTriggeredWork(g,()=>endTurnForTest(g)));
   const body=g.board[lil.y][lil.x].units.find(u=>u.name===top.name) as Token;expect(body.player).toBe(2);
   remove(g,arthur);expect(body.player).toBe(1);killUnitDirect(g,body);expect(g.cemetery[2].map(c=>c.id)).toContain(top.id);
 });
 it('a Deed ending behind Arthur restores native site control, and a stolen Monument follows its physical owner only while Arthur rules',()=>{
   const g=realm(),arthur=minion(g,'King Arthur',1,4,3),bearer=minion(g,'Bearer',2,2,2);
   const site=g.board[2][2].site!;Object.assign(site,{controller:1,_ownerPid:1});
   const deed:Artifact={id:'deed',name:'Land Deed',kind:'Artifact',owner:2,player:2,carriedBy:bearer.id,x:2,y:2,region:'surface'};
   bearer.carrying.push(deed.id);g.artifacts.push(deed);
   const monument:Artifact={id:'monument',name:'Monument',kind:'Artifact',isMonument:true,owner:1,player:2,x:1,y:0,region:'surface'};
   g.artifacts.push(monument);applyLandDeedControl(g);applyKingArthurControlLock(g);
   expect(site.controller).toBe(1);expect(monument.player).toBe(1);
   g.artifacts=g.artifacts.filter(a=>a.id!==deed.id);bearer.carrying=[];applyLandDeedControl(g);remove(g,arthur);
   expect(site.controller).toBe(1);expect(monument.player).toBe(2);
 });
});
