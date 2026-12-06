import {describe,it,expect} from 'vitest';
import {availableMana,beginCastFromHand,gainMana,getArtifactCurrentPosition,grantWard,resolvePendingPlayOnCell,spendMana,startGameForTest,wardCount,withModalQueueForTest,type Artifact,type Card,type Game,type PlayerId,type Token} from './App';
import {runSpell} from './abilities/spells';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({kind:'Avatar',name:'Sorcerer',id,code:'SORCERER',element:'Air',power:1,life:20});
function board(){
 const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.phase='Main';g.turn=1;g.turnNumber=3;return g;
}
function site(g:Game,x:number,y:number,pid:PlayerId|null,name='Site'):NonNullable<Game['board'][number][number]['site']>{return g.board[y][x].site={
 id:x+','+y,type:'Site',controller:pid,name,isWater:false,elements:[],rubble:name==='Rubble'};}
function unit(g:Game,id:string,x:number,y:number,opts:Partial<Token>={}){const u:Token={id,name:id,kind:'Token',player:1,x,y,element:'Earth',region:'surface',power:6,damage:0,tapped:false,carrying:[],...opts};g.board[y][x].units.push(u);return u;}
function artifact(g:Game,id:string,x:number,y:number,opts:Partial<Artifact>={}){const a:Artifact={id,name:id,kind:'Artifact',owner:1,player:1,x,y,region:'surface',...opts};g.artifacts.push(a);if(!a.carriedBy)g.board[y][x].artifacts.push(a);return a;}
function aura(g:Game,id:string,x:number,y:number,shape:'single'|'2x2'='single'){const a:Game['auras'][number]={id,name:id,kind:'Aura',cost:2,threshold:{},element:'Air',player:1,anchor:{x,y},shape};g.auras.push(a);g.board[y][x].auraIds.push(id);return a;}
function placeAvatar(g:Game,pid:PlayerId,x:number,y:number){
 const a=g.avatars[pid];for(const c of g.board.flat())c.units=c.units.filter(u=>u.id!==a.id);Object.assign(a,{x,y,region:'surface'});g.board[y][x].units.push(a);return a;
}
const locations=(g:Game,name:string)=>g.board.flatMap((row,y)=>row.flatMap((c,x)=>c.units.filter(u=>u.name===name).map(()=>x+','+y)));
const immediate=(g:Game,name:string)=>runSpell(g,1,{name},{kind:'immediate'});
describe('Board-wide Magic — physical destinations, simultaneous entry and forced movement',()=>{
 it('Border Militia places one Soldier per distinct allied border site, including a Globe seam, excluding diagonals and No Man’s Land',async()=>{
   const g=board();artifact(g,'Magellan Globe',2,3);
   site(g,0,1,1);site(g,4,1,2);site(g,0,2,2);site(g,1,3,1);site(g,3,1,1,"No Man's Land");
   expect(await immediate(g,'Border Militia')).toBe(true);expect(locations(g,'Foot Soldier')).toEqual(['0,1']);
 });
 it('Border Militia lets the player choose which of two simultaneous ordinary token summons the last mana funds',async()=>{
   const g=board();site(g,0,1,1);site(g,1,1,2);site(g,2,1,1);site(g,4,2,2,'Mock Court');spendMana(g,1,1);
   let prompts=0;await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(m.pid).toBe(1);prompts++;expect(availableMana(g,1)).toBe(1);expect(locations(g,'Foot Soldier')).toEqual([]);expect(m.options.map(o=>o.value)).toEqual(['0,1','2,1']);m.resolve('2,1');},async()=>expect(await immediate(g,'Border Militia')).toBe(true));
   expect(prompts).toBe(1);expect(availableMana(g,1)).toBe(0);expect(locations(g,'Foot Soldier')).toEqual(['2,1']);
 });
 it('Undead Ambush surrounds a chosen enemy Avatar across a connected edge, including Rubble but excluding the target and diagonals',async()=>{
   const g=board();artifact(g,'Magellan Globe',1,1);site(g,0,1,2);site(g,4,1,null,'Rubble');site(g,1,1,1);site(g,1,0,1);
   placeAvatar(g,1,1,1);const rival=placeAvatar(g,2,0,1);unit(g,'Enemy minion',0,1,{player:2});let prompts=0;
   await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);prompts++;expect(m.pid).toBe(1);expect(m.options.map(o=>o.value)).toContain(rival.id);m.resolve(rival.id);},async()=>expect(await runSpell(g,1,{name:'Undead Ambush'},{kind:'click',x:0,y:1,targetRegion:'surface'})).toBe(true));
   expect(prompts).toBe(1);expect(locations(g,'Skeleton')).toEqual(['1,1','4,1']);
 });
 it('Undead Ambush checks enemy Stealth, caster region and the chosen enemy’s Ward before summoning',async()=>{
   const g=board();site(g,1,1,1);site(g,2,1,2);placeAvatar(g,1,1,1);const foe=unit(g,'Hidden enemy',2,1,{player:2,stealth:true});
   const cast=()=>runSpell(g,1,{name:'Undead Ambush'},{kind:'click',x:2,y:1,targetRegion:foe.region});
   expect(await cast()).toBe(false);foe.stealth=false;foe.region='underground';expect(await cast()).toBe(false);
   foe.region='surface';grantWard(foe,1,g);expect(await cast()).toBe(true);expect(wardCount(foe)).toBe(0);expect(locations(g,'Skeleton')).toEqual([]);
 });
 it('Undead Ambush declares its exact target before spending mana or leaving hand',async()=>{
   const g=board();site(g,1,1,1).elements=['Air'];site(g,2,1,2);placeAvatar(g,1,1,1);const rival=placeAvatar(g,2,2,1);unit(g,'Alternative',2,1,{player:2});gainMana(g,1,4);
   const card:Extract<Card,{kind:'Spell'}>={id:'ambush',kind:'Spell',name:'Undead Ambush',element:'Air',cost:3,threshold:{Air:1}};g.handSpells[1]=[card];const mana=availableMana(g,1);let prompts=0;
   await withModalQueueForTest(m=>{
     if(m.kind==='confirm'){m.resolve(true);return;}if(m.kind!=='single')throw Error(m.title);
     if(m.title==='Undead Ambush'){prompts++;expect(g.handSpells[1]).toContain(card);expect(availableMana(g,1)).toBe(mana);m.resolve(rival.id);}else m.resolve(m.options[0].value);
   },async()=>{
     await beginCastFromHand(g,1,card.id);await resolvePendingPlayOnCell(g,1,1);expect(g.handSpells[1]).toContain(card);expect(availableMana(g,1)).toBe(mana);
     await beginCastFromHand(g,1,card.id);await resolvePendingPlayOnCell(g,2,1);
   });expect(prompts).toBe(1);expect(availableMana(g,1)).toBe(mana-3);expect(g.cemetery[1].map(c=>c.id)).toContain(card.id);expect(locations(g,'Skeleton')).toEqual(['1,1']);
 });
 it('Windblast translates each surface card once, retaining carried equipment, moving loose artifacts and letting non-minion Auras cross into void',async()=>{
   const g=board();for(const x of [0,1,2])site(g,x,1,1);const bearer=unit(g,'Bearer',0,1);const loose=artifact(g,'Loose',1,1);const held=artifact(g,'Held',0,1,{carriedBy:bearer.id});bearer.carrying.push(held.id);
   const blocked=unit(g,'Voidwalker',2,1,{voidwalk:true}),buried=unit(g,'Buried',1,1,{region:'underground',burrowing:true});const auraInWind=aura(g,'Windward Aura',2,1);const voidOnly=aura(g,'Outside',0,0);
   const immobile=artifact(g,'Iron Man Talus',1,1);const last=artifact(g,'Stops at void',2,1);
   await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(m.pid).toBe(1);m.resolve(m.options.find(o=>o.label==='East')!.value);},async()=>expect(await immediate(g,'Windblast')).toBe(true));
   expect(bearer.x).toBe(1);expect(bearer.carrying).toEqual([held.id]);expect(held.carriedBy).toBe(bearer.id);expect(getArtifactCurrentPosition(g,held)).toMatchObject({x:1,y:1});
   expect(loose.x).toBe(2);expect(g.board[1][2].artifacts).toContain(loose);expect([blocked.x,buried.x,immobile.x,last.x]).toEqual([2,1,1,2]);
   expect(auraInWind.anchor).toEqual({x:3,y:1});expect(g.board[1][3].auraIds).toContain(auraInWind.id);expect(g.board[1][2].auraIds).not.toContain(auraInWind.id);expect(voidOnly.anchor).toEqual({x:0,y:0});
 });
 it('Windblast resolves shared entries simultaneously at Troll Bridge and can push over a Globe-connected edge',async()=>{
   const g=board();site(g,4,1,1);site(g,0,1,2,'Troll Bridge');site(g,1,1,1);artifact(g,'Magellan Globe',3,3);
   const a=unit(g,'First',4,1),b=unit(g,'Second',4,1);const left=unit(g,'Leaving',0,1,{player:2});
   await withModalQueueForTest(m=>{throw Error('Two simultaneous entrants must not prompt a Troll Bridge toll: '+m.title);},async()=>expect(await runSpell(g,1,{name:'Windblast'},{kind:'immediate',declaredDirection:'E'})).toBe(true));
   expect([a.x,b.x,left.x,a.damage,b.damage]).toEqual([0,0,1,0,0]);
 });
});
